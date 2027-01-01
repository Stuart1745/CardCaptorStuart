#!/usr/bin/env python3
"""Build per-set limited stats from 17Lands' PUBLIC datasets (CC BY 4.0).

17Lands permits outside use only of https://www.17lands.com/public_datasets, so the app
reads these precomputed files instead of calling 17Lands' site APIs.

For each draftable set (from Scryfall) whose PremierDraft game data file exists, this
streams game_data_public.{SET}.PremierDraft.csv.gz and writes data/limited-stats/{SET}.json:
  - colorPairs: win rate + games by main deck colors ("WU", "WBG", ...)
  - cards: GIH WR, GP WR, OH WR, GNS WR, IWD and game counts per card
  - ata: average pick taken at, from draft_data (with --with-draft)
  - sealed: games, win rate and GIH WR per card in sealed games, from the Sealed file (a pool's
    deck suggestions use it)
Files are only re-processed when 17Lands' Last-Modified changes (tracked in manifest.json),
so the weekly job is cheap and picks up new sets on its own once 17Lands publishes them.

Usage:
  python scripts/build_limited_stats.py                 # all sets, incremental
  python scripts/build_limited_stats.py --sets FRA,HOB  # just these
  python scripts/build_limited_stats.py --with-draft    # also compute ATA (big files)
  python scripts/build_limited_stats.py --force         # ignore manifest
  python scripts/build_limited_stats.py --jobs 4        # sets built in parallel (default 4)
Standard library only.
"""
from __future__ import annotations

import argparse
import csv
import gzip
import io
import tarfile
import json
import sys
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

# Where the links on 17lands.com/public_datasets go. They moved here from S3 in November 2026.
BASE = "https://data.17landscapes.com/analysis_data"
GAME_URL = BASE + "/game_data/game_data_public.{set}.{event}.csv.gz"
DRAFT_URL = BASE + "/draft_data/draft_data_public.{set}.{event}.csv.gz"
# Names of one kind of event, the first that exists is used (sets from FRA on have only the combined files)
DRAFTS = ("PremierDraft", "PremierDraftCombined")
SEALED = ("Sealed", "SealedCombined")
SCRYFALL_SETS = "https://api.scryfall.com/sets"
UA = {"User-Agent": "ccs-limited-stats/1.0", "Accept": "*/*"}
DRAFTABLE_TYPES = {"expansion", "core", "masters", "draft_innovation", "funny"}
FIRST_17LANDS_DATE = "2019-01-01"  # 17Lands' public data starts around WAR/M20

OUT_DIR = Path(__file__).resolve().parent.parent / "data" / "limited-stats"
MANIFEST = OUT_DIR / "manifest.json"
NL = chr(10)  # LF line endings on every OS (the files are committed)

csv.field_size_limit(min(sys.maxsize, 2**31 - 1))


def log(msg: str) -> None:
    print(msg, flush=True)


def http_json(url: str):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return json.load(r)


def head_last_modified(url: str) -> str | None:
    """Last-Modified of a public file, or None if it isn't published (403/404)."""
    req = urllib.request.Request(url, headers=UA, method="HEAD")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.headers.get("Last-Modified")
    except urllib.error.HTTPError as e:
        if e.code in (403, 404):
            return None
        raise


def published(code: str, events: tuple[str, ...]) -> tuple[str, str] | None:
    """(event name, Last-Modified) of a set's game data, or None if there is none."""
    for event in events:
        modified = head_last_modified(GAME_URL.format(set=code, event=event))
        time.sleep(0.1)
        if modified:
            return event, modified
    return None


def download(url: str, dest: Path) -> None:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=600) as r, open(dest, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)


def candidate_sets() -> list[str]:
    data = http_json(SCRYFALL_SETS)["data"]
    today = datetime.now(timezone.utc).date().isoformat()
    codes = [
        s["code"].upper()
        for s in data
        if s["set_type"] in DRAFTABLE_TYPES
        and not s.get("digital")
        and not s.get("parent_set_code")
        and FIRST_17LANDS_DATE <= (s.get("released_at") or "") <= today
    ]
    return sorted(set(codes))


def open_csv(path: Path):
    """Text stream of the CSV inside a 17Lands file.

    Newer files are plain gzipped CSV; older ones (e.g. KHM, STX, AFR, MID, VOW) are a
    gzipped TAR holding the CSV, so detect the tar header ("ustar" at offset 257).
    """
    with gzip.open(path, "rb") as g:
        head = g.read(512)
    if head[257:262] == b"ustar":
        tf = tarfile.open(path, "r:gz")
        member = next(m for m in tf.getmembers() if m.isfile() and m.name.endswith(".csv"))
        return io.TextIOWrapper(tf.extractfile(member), encoding="utf-8", newline="")
    return gzip.open(path, "rt", newline="", encoding="utf-8")


def rate(wins: int, games: int) -> float | None:
    return round(wins / games, 4) if games else None


def build_game_stats(path: Path) -> dict:
    with open_csv(path) as f:
        reader = csv.reader(f)
        header = next(reader)
        width = len(header)
        idx = {name: i for i, name in enumerate(header)}
        won_i = idx["won"]
        colors_i = idx.get("main_colors")  # missing in the oldest files (KHM): no color tiers
        cards = sorted(c[5:] for c in header if c.startswith("deck_"))
        cols = [
            (name, idx[f"deck_{name}"], idx.get(f"opening_hand_{name}"), idx.get(f"drawn_{name}"))
            for name in cards
        ]
        # per card: [gp_g, gp_w, oh_g, oh_w, gih_g, gih_w, gns_g, gns_w]
        acc = {name: [0] * 8 for name in cards}
        pairs: dict[str, list[int]] = {}
        games = wins = 0

        for row in reader:
            if len(row) != width:  # truncated/malformed line
                continue
            won = row[won_i] == "True"
            games += 1
            wins += won
            key = row[colors_i] if colors_i is not None else ""
            if key:
                p = pairs.setdefault(key, [0, 0])
                p[0] += 1
                p[1] += won
            for name, d_i, oh_i, dr_i in cols:
                if row[d_i] in ("0", ""):
                    continue
                a = acc[name]
                a[0] += 1
                a[1] += won
                in_oh = oh_i is not None and row[oh_i] not in ("0", "")
                drawn = dr_i is not None and row[dr_i] not in ("0", "")
                if in_oh:
                    a[2] += 1
                    a[3] += won
                if in_oh or drawn:
                    a[4] += 1
                    a[5] += won
                else:
                    a[6] += 1
                    a[7] += won

    card_out = {}
    for name, a in acc.items():
        if not a[0]:
            continue
        gih, gns = rate(a[5], a[4]), rate(a[7], a[6])
        card_out[name] = {
            "gpWr": rate(a[1], a[0]), "gpGames": a[0],
            "ohWr": rate(a[3], a[2]), "ohGames": a[2],
            "gihWr": gih, "gihGames": a[4],
            "gnsWr": gns, "gnsGames": a[6],
            "iwd": round(gih - gns, 4) if gih is not None and gns is not None else None,
        }
    color_out = {
        k: {"winRate": rate(w, g), "games": g}
        for k, (g, w) in sorted(pairs.items(), key=lambda kv: -kv[1][0])
    }
    return {"games": games, "winRate": rate(wins, games), "colorPairs": color_out, "cards": card_out}


def build_ata(path: Path) -> dict[str, float]:
    """Average pick a card is taken at (1-based within a pack), 17Lands' ATA."""
    totals: dict[str, list[int]] = {}
    with open_csv(path) as f:
        reader = csv.reader(f)
        header = next(reader)
        pick_i, num_i = header.index("pick"), header.index("pick_number")
        for row in reader:
            if len(row) <= max(pick_i, num_i) or not row[num_i].isdigit():
                continue
            t = totals.setdefault(row[pick_i], [0, 0])
            t[0] += 1
            t[1] += int(row[num_i]) + 1
    return {name: round(s / n, 2) for name, (n, s) in totals.items() if n}


BASICS = {"Plains", "Island", "Swamp", "Mountain", "Forest", "Wastes"}


def build_pairs(path: Path, cards: dict[str, list]) -> dict[str, list]:
    """How much better or worse each pair of colors did than its players' skill and its cards say, in points
    of win rate, drawn to the middle when seldom played. Over 19 sets one half of the drafts told the other
    half's with a correlation of 0.58, so it is real: cards that work together, or don't. Held to three points,
    as in sets made for five pairs a lot of it is who plays the pair."""
    seen = sum(n for _, n in cards.values()) or 1
    mean = sum(w * n for w, n in cards.values()) / seen
    worth = {c: 13 * (w - mean) * n / (n + 400) for c, (w, n) in cards.items() if c not in BASICS}
    acc: dict[str, list[float]] = {}
    with open_csv(path) as f:
        reader = csv.reader(f)
        header = next(reader)
        idx = {name: i for i, name in enumerate(header)}
        if "main_colors" not in idx or "user_game_win_rate_bucket" not in idx:
            return {}
        won_i, col_i, skill_i = idx["won"], idx["main_colors"], idx["user_game_win_rate_bucket"]
        cols = [(idx[f"deck_{c}"], v) for c, v in worth.items() if f"deck_{c}" in idx]
        for row in reader:
            if len(row) != len(header) or len(row[col_i]) != 2 or not row[skill_i]:
                continue
            a = acc.setdefault(row[col_i], [0, 0.0])
            a[0] += 1
            a[1] += 100 * (row[won_i] == "True") - 96 * float(row[skill_i]) - sum(v * float(row[i]) for i, v in cols if row[i] not in ("0", ""))
    games = sum(n for n, _ in acc.values())
    middle = sum(t for _, t in acc.values()) / games if games else 0
    return {k: [max(-3, min(3, round((t / n - middle) * n / (n + 1700), 2))), int(n)] for k, (n, t) in sorted(acc.items(), key=lambda kv: -kv[1][0])}


def sealed_from(gz: Path, event: str, modified: str) -> dict:
    stats = build_game_stats(gz)
    cards = {n: [c["gihWr"], c["gihGames"]] for n, c in stats["cards"].items() if c["gihGames"]}
    return {"event": event, "modified": modified, "games": stats["games"], "winRate": stats["winRate"], "pairs": build_pairs(gz, cards), "cards": cards}


def build_sealed(code: str, event: str, modified: str) -> dict:
    """What a set's cards did in sealed games."""
    with tempfile.TemporaryDirectory() as tmp:
        gz = Path(tmp) / "sealed.csv.gz"
        download(GAME_URL.format(set=code, event=event), gz)
        return sealed_from(gz, event, modified)


def build_drafts(code: str, event: str, modified: str, with_draft: bool) -> dict:
    with tempfile.TemporaryDirectory() as tmp:
        gz = Path(tmp) / "game.csv.gz"
        download(GAME_URL.format(set=code, event=event), gz)
        stats = build_game_stats(gz)
        gz.unlink()
        ata_modified = None
        if with_draft:
            draft_url = DRAFT_URL.format(set=code, event=event)
            ata_modified = head_last_modified(draft_url)
            if ata_modified:
                dgz = Path(tmp) / "draft.csv.gz"
                download(draft_url, dgz)
                for name, ata in build_ata(dgz).items():
                    if name in stats["cards"]:
                        stats["cards"][name]["ata"] = ata
    return {
        "set": code,
        "format": event,
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": {
            "name": "17Lands public datasets",
            "url": "https://www.17lands.com/public_datasets",
            "license": "CC BY 4.0",
            "gameDataModified": modified,
            "draftDataModified": ata_modified,
        },
        **stats,
    }


def build_set(code: str, draft: tuple[str, str] | None, sealed: tuple[str, str] | None, with_draft: bool) -> tuple[str, dict]:
    """Download and summarize what changed of one set (runs in a worker process)."""
    path = OUT_DIR / f"{code}.json"
    old = json.loads(path.read_text("utf-8")) if path.exists() else {}
    out = build_drafts(code, *draft, with_draft) if draft else {k: v for k, v in old.items() if k != "sealed"}
    had = build_sealed(code, *sealed) if sealed else old.get("sealed")
    if had:
        out["sealed"] = had
    return code, out


def save_manifest(manifest: dict) -> None:
    manifest["updatedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    manifest["sets"] = dict(sorted(manifest["sets"].items()))
    MANIFEST.write_text(json.dumps(manifest, indent=2) + NL, "utf-8", newline=NL)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sets", help="comma-separated set codes (default: all draftable sets)")
    ap.add_argument("--with-draft", action="store_true", help="also compute ATA from draft data")
    ap.add_argument("--force", action="store_true", help="rebuild even if unchanged")
    ap.add_argument("--jobs", type=int, default=4, help="sets built in parallel (default 4)")
    args = ap.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(MANIFEST.read_text("utf-8")) if MANIFEST.exists() else {"sets": {}}
    sets = [s.strip().upper() for s in args.sets.split(",")] if args.sets else candidate_sets()
    log(f"Checking {len(sets)} set(s)")

    # Cheap, polite, serial HEAD checks decide what needs rebuilding.
    todo: list[tuple[str, tuple[str, str] | None, tuple[str, str] | None]] = []
    known = answered = 0
    for code in sets:
        prev = manifest["sets"].get(code, {})
        draft, sealed = published(code, DRAFTS), published(code, SEALED)
        known += bool(prev)
        answered += bool(prev and draft)
        # A sealed file alone isn't enough: the rest of the site needs the draft numbers
        if draft is None:
            continue
        # draftChecked: ATA was attempted (17Lands may not publish draft data, e.g. KHM)
        new_draft = args.force or prev.get("gameDataModified") != draft[1] or not (
            prev.get("hasAta") or prev.get("draftChecked") or not args.with_draft)
        new_sealed = sealed is not None and (args.force or prev.get("sealedModified") != sealed[1])
        if new_draft or new_sealed:
            todo.append((code, draft if new_draft else None, sealed if new_sealed else None))
    if known and not answered:
        log("None of the files the site already has data from can be found. 17Lands has moved them: see the links on https://www.17lands.com/public_datasets")
        return 1
    log(f"Rebuilding {len(todo)} set(s) with {max(1, args.jobs)} worker(s): {', '.join(t[0] for t in todo) or '-'}")

    changed = failed = 0
    with ProcessPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        futures = {pool.submit(build_set, *t, args.with_draft): t[0] for t in todo}
        for fut in as_completed(futures):
            code = futures[fut]
            try:
                _, out = fut.result()
            except Exception as e:  # one bad file shouldn't sink the whole run
                failed += 1
                log(f"{code}: FAILED: {e}")
                continue
            (OUT_DIR / f"{code}.json").write_text(
                json.dumps(out, separators=(",", ":"), ensure_ascii=False) + NL, "utf-8", newline=NL)
            sealed = out.get("sealed")
            manifest["sets"][code] = {
                **({"sealedModified": sealed["modified"], "sealedGames": sealed["games"]} if sealed else {}),
                "gameDataModified": out["source"]["gameDataModified"],
                "games": out["games"],
                "cards": len(out["cards"]),
                "hasAta": bool(out["source"]["draftDataModified"]),
                "draftChecked": args.with_draft or manifest["sets"].get(code, {}).get("draftChecked", False),
                "generatedAt": out["generatedAt"],
            }
            save_manifest(manifest)  # after every set, so an interrupted run keeps its progress
            changed += 1
            log(f"{code}: {out['games']:,} games, {len(out['cards'])} cards")

    log(f"Done: {changed} set(s) rebuilt, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
