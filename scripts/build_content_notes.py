#!/usr/bin/env python3
"""Build data/content-notes.json: which cards carry a content warning, and for what.

The topics, and the art checked by eye and ruled out, are in data/content-topics.json. Matches
come from Scryfall searches, mostly on its volunteer-made art tags, so the art that matters is the
printing's own. Output:
  cards  every matching paper printing: Scryfall ID -> [name, [topic numbers]]   (for decks)
  sets   for each set in data/pack-contents, what its packs can hold: topic number -> [names]
  products  the same for each fixed product in public/data/jumpstart, from its exact cards
         A set's packs are its booster cards in any version, its bonus sheet (a masterpiece
         set under it) and the Special Guests released with it.

Usage:
  python scripts/build_content_notes.py
  python scripts/build_content_notes.py --raw FILE   # also write every match with its art, for checking
Standard library only.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
UA = {"User-Agent": "ccs-content-notes/1.0", "Accept": "application/json"}
API = "https://api.scryfall.com"


def get(url: str) -> dict:
    """One Scryfall answer, two searches a second at most, as it asks. A search with no matches is an empty list."""
    for wait in (2, 10, 30, 60, None):
        time.sleep(0.5)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return {"data": []}
            if wait is None or e.code not in (429, 500, 502, 503, 504):
                raise
        except (urllib.error.URLError, TimeoutError):
            if wait is None:
                raise
        time.sleep(wait)
    raise AssertionError("unreachable")


def search(query: str, unique: str = "prints") -> list[dict]:
    url, out = f"{API}/cards/search?" + urllib.parse.urlencode({"q": query, "unique": unique}), []
    while url:
        page = get(url)
        out += page["data"]
        url = page.get("next_page")
    return out


def art_id(c: dict) -> str:
    return c.get("illustration_id") or "+".join(f.get("illustration_id", "") for f in c.get("card_faces", []))


def products(cards: dict[str, list]) -> dict[str, dict[str, list[str]]]:
    """Each fixed product's warnings, from the matches among its exact printings.

    Worked out here so the site never reads public/ from the server: a traced public/ file made
    App Hosting skip copying the rest of public/ (every image went missing, 2026-12-15)."""
    out = {}
    for f in sorted((DATA.parent / "public" / "data" / "jumpstart").glob("*.json")):
        found: dict[int, set[str]] = defaultdict(set)
        for card_id in json.loads(f.read_text(encoding="utf8"))["cards"]:
            name, ids = cards.get(card_id, ("", []))
            for i in ids:
                found[i].add(name)
        out[f.stem] = {str(i): sorted(n) for i, n in sorted(found.items())}
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw")
    args = ap.parse_args()
    config = json.loads((DATA / "content-topics.json").read_text(encoding="utf8"))
    topics, hide = config["topics"], config["hide"]

    packs = {p.stem for p in (DATA / "pack-contents").glob("*.json")}
    info = {s["code"].upper(): s for s in get(f"{API}/sets")["data"]}
    by_date = {info[s]["released_at"]: s for s in packs if s in info}
    bonus = {code: s["parent_set_code"].upper() for code, s in info.items()
             if s.get("set_type") == "masterpiece" and (s.get("parent_set_code") or "").upper() in packs}

    matches: dict[str, tuple[dict, list[int]]] = {}
    for i, t in enumerate(topics):
        found = search(f"({t['query']}) game:paper")
        ruled_out = hide.get(t["id"], {})
        kept = [c for c in found if art_id(c) not in ruled_out]
        for c in kept:
            matches.setdefault(c["id"], (c, []))[1].append(i)
        print(f"{t['label']}: {len(kept)} printings, {len(found) - len(kept)} ruled out", flush=True)
    if len(matches) < 1000:
        print("Far too few matches: something is wrong at Scryfall. Nothing written.", file=sys.stderr)
        return 1

    # Every set is listed, even with nothing found: a missing one hasn't been checked
    sets: dict[str, dict[int, set[str]]] = {s: defaultdict(set) for s in packs}
    # Scryfall marks booster cards some time after a release; until then, count the whole set
    in_boosters = {s: {c["name"] for c in search(f"e:{s} is:booster game:paper", "cards")} for s in sorted(packs)}
    for c, ids in matches.values():
        code = c["set"].upper()
        if code in packs and (not in_boosters[code] or c["name"] in in_boosters[code]) and not c.get("promo"):
            home = code
        elif code == "SPG":
            home = by_date.get(c["released_at"])
        else:
            home = bonus.get(code)
        if home:
            for i in ids:
                sets[home][i].add(c["name"])

    out = {
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "topics": [{"id": t["id"], "label": t["label"]} for t in topics],
        "sets": {s: {str(i): sorted(names) for i, names in sorted(v.items())} for s, v in sorted(sets.items())},
        "cards": {k: [c["name"], ids] for k, (c, ids) in sorted(matches.items())},
    }
    out["products"] = products(out["cards"])
    path = DATA / "content-notes.json"
    old = json.loads(path.read_text(encoding="utf8")) if path.exists() else {}
    if {**old, "generatedAt": None} == {**out, "generatedAt": None}:
        print("No changes")
    else:
        path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + chr(10), encoding="utf8", newline=chr(10))
        print(f"Wrote {len(matches)} printings and {len(sets)} sets, {path.stat().st_size // 1024} KB")

    if args.raw:
        image = lambda c: (c.get("image_uris") or (c.get("card_faces") or [{}])[0].get("image_uris") or {}).get("art_crop")
        Path(args.raw).write_text(json.dumps([{"id": c["id"], "name": c["name"], "set": c["set"].upper(), "art": art_id(c), "img": image(c), "topics": [topics[i]["id"] for i in ids]}
                                              for c, ids in matches.values()]), encoding="utf8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
