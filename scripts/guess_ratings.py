#!/usr/bin/env python3
"""Rough strength of cards nobody has played yet, from what they say. For prereleases.

17Lands has no numbers for a set until about three weeks after it comes out, so for the sets it
doesn't have, this writes data/limited-guess/{SET}.json: points of win rate above or below an
average card, from a linear model of cost, size, rarity, keywords and common phrases, fitted to
how the cards of earlier sets did in sealed games (data/limited-stats, "sealed").

It is a guess: on sets it wasn't fitted to, it correlates about 0.45 with what the cards turned
out to do (rarity alone: 0.34). A card printed before in one of those sets gets half its guess
from how it did there.

Usage:
  python scripts/guess_ratings.py              # guesses for sets without numbers (weekly job)
  python scripts/guess_ratings.py --sets TRK   # just these, even with numbers
  python scripts/guess_ratings.py --fit        # fit the weights again and say how well they do (needs numpy)
Standard library only, except --fit.
"""
from __future__ import annotations

import argparse
import gzip
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATS, OUT = ROOT / "data" / "limited-stats", ROOT / "data" / "limited-guess"
WEIGHTS = Path(__file__).resolve().parent / "guess-weights.json"
UA = {"User-Agent": "ccs-limited-stats/1.0", "Accept": "*/*"}
DRAFTABLE = {"expansion", "core", "masters", "draft_innovation", "funny"}
SHRINK = 400  # games of an average card mixed into every card's own

KEYWORDS = ("flying|deathtouch|lifelink|trample|haste|vigilance|menace|first strike|double strike|ward|reach|flash|defender|"
            "hexproof|indestructible|prowess|convoke|kicker|cycling|flashback").split("|")
TYPES = ["Creature", "Instant", "Sorcery", "Enchantment", "Artifact", "Planeswalker", "Aura", "Equipment", "Vehicle", "Saga", "Legendary"]
PHRASES = {
    "kill": r"(destroy|exile) (up to one |another )?(other )?target (attacking |blocking |tapped |nonblack |nonland )*(creature|permanent|creature or [a-z]+)\b",
    "sweep": r"(destroy|exile) all|damage to each (other )?creature|(all|each) (other )?creatures? gets? -",
    "burn": r"deals? (\d+|x) damage to (any|up to one|another|target)",
    "shrink": r"target creature[^.]* gets -\d",
    "bite": r"deals damage equal to its power to|fights",
    "bounce": r"return (up to one )?(other )?target [^.]*to (its|their) owner'?s?'? hand",
    "pacify": r"enchanted creature (can't|doesn't|loses)",
    "stun": r"doesn't untap|stun counter",
    "counter": r"counter target",
    "draw1": r"draw a card", "draw2": r"draw (two|three|four|x|that many) cards?",
    "loot": r"draw [^.]*discard|discard [^.]*draw",
    "impulse": r"exile the top [^.]*(may|cast|play)",
    "discard": r"opponent[^.]*discards?", "recur": r"return [^.]*from your graveyard", "mill": r"\bmills?\b",
    "scry": r"\b(scry|surveil)\b", "tutor": r"search your library",
    "token": r"create (a|an|one|two|three|x|that many) [^.]*token", "tokens": r"create (two|three|four|x|that many)[^.]*tokens",
    "treasure": r"treasure token", "enters": r"when(ever)? [^.]*enters", "dies": r"when [^.]*dies", "attacks": r"whenever [^.]*attacks",
    "upkeep": r"at the beginning of", "activated": r"\{[^}]*\}[^.\n]*:", "counters": r"\+1/\+1 counter",
    "team": r"(other )?creatures you control (get|have|gain)", "pump": r"target creature[^.]* gets \+",
    "drain": r"opponent loses", "life": r"you gain", "ramp": r"add (\{|one mana|two mana)",
    "sacrifice": r"as an additional cost|sacrifice (a|another|this)", "cant": r"can't (attack|block)", "unblockable": r"can't be blocked",
    "free": r"cast [^.]*without paying", "double": r"\bdouble\b|twice", "modal": r"choose (one|two|up to)", "symmetrical": r"each player",
}
FEATURES = (["base", "mythic", "rare", "uncommon"] + [f"cost{n}" for n in range(7)]
            + ["symbols", "colors", "gold", "hybrid", "power", "toughness", "body", "star", "small", "length", "length2", "x", "split", "damage", "fat"]
            + [f"k {k}" for k in KEYWORDS] + [f"t {t}" for t in TYPES] + [f"p {p}" for p in PHRASES]
            + ["kill cost", "burn cost", "flying power", "walker cost", "cheap kill", "rare creature", "creature aura"])


def front(name: str) -> str:
    return name.split(" // ")[0]


def features(c: dict) -> list[float]:
    """A Scryfall card as numbers, in the order of FEATURES."""
    face = (c.get("card_faces") or [c])[0]
    kind = face.get("type_line") or c.get("type_line") or ""
    cost = c.get("mana_cost") or face.get("mana_cost") or ""
    full = c.get("oracle_text") or " // ".join(f.get("oracle_text", "") for f in c.get("card_faces", []))
    text = re.sub(r"\([^)]*\)", "", full).lower()
    cmc, rarity = c.get("cmc") or 0, c.get("rarity")
    symbols = [set(re.findall("[WUBRG]", s)) for s in re.findall(r"\{[^}]+\}", cost) if re.search("[WUBRG]", s)]
    colors = set().union(*[s for s in symbols if len(s) == 1]) if symbols else set()
    creature = "Creature" in kind

    def number(s: str | None) -> float:
        return float(s) if s and re.fullmatch(r"-?\d+", s) else 0.0

    power, toughness = number(face.get("power")), number(face.get("toughness"))
    f: dict[str, float] = {
        "base": 1, "mythic": rarity == "mythic", "rare": rarity == "rare", "uncommon": rarity == "uncommon",
        **{f"cost{n}": cmc == n if n < 6 else cmc >= 6 for n in range(7)},
        "symbols": len(symbols), "colors": len(colors), "gold": len(colors) > 1, "hybrid": any(len(s) > 1 for s in symbols),
        "power": power if creature else 0, "toughness": toughness if creature else 0,
        "body": power + toughness - 2 * cmc if creature else 0,
        "star": creature and not re.fullmatch(r"\d+", face.get("power") or ""), "small": creature and toughness <= 1,
        "length": min(len(text), 500) / 100, "length2": (min(len(text), 500) / 100) ** 2, "x": "{X}" in cost, "split": " // " in full,
        "fat": creature and cmc >= 5 and power >= 5,
    }
    hit = re.search(r"deals? (\d+) damage to (any|up to one|another|target)", text)
    f["damage"] = min(int(hit[1]), 6) if hit else 0
    for k in KEYWORDS:
        f[f"k {k}"] = bool(re.search(rf"(^|\n|, ){k}\b", text))
    for t in TYPES:
        f[f"t {t}"] = t in kind
    for p, pattern in PHRASES.items():
        f[f"p {p}"] = bool(re.search(pattern, text))
    kills = f["p kill"] or f["p burn"] or f["p bite"] or f["p shrink"]
    f.update({
        "kill cost": f["p kill"] * cmc, "burn cost": f["p burn"] * cmc, "flying power": f["k flying"] * f["power"],
        "walker cost": f["t Planeswalker"] * cmc, "cheap kill": bool(kills) and cmc <= 2,
        "rare creature": creature and rarity in ("rare", "mythic"), "creature aura": f["t Aura"] and "creature" in text,
    })
    return [float(f[k]) for k in FEATURES]


def is_land(c: dict) -> bool:
    return "Land" in ((c.get("card_faces") or [c])[0].get("type_line") or c.get("type_line") or "")


def played() -> dict[str, dict[str, tuple[float, int]]]:
    """Per set, how its cards did in sealed: points against the average card, and games seen in."""
    out = {}
    for path in sorted(STATS.glob("*.json")):
        sealed = json.loads(path.read_text("utf-8")).get("sealed") if path.stem != "manifest" else None
        if not sealed:
            continue
        seen = sum(g for _, g in sealed["cards"].values())
        mean = sum(w * g for w, g in sealed["cards"].values()) / seen
        out[path.stem] = {front(n): (100 * (w - mean) * g / (g + SHRINK), g) for n, (w, g) in sealed["cards"].items()}
    return out


def get(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
        return r.read()


def cards_of(code: str) -> list[dict]:
    """A set's cards, its bonus sheet with them."""
    url = "https://api.scryfall.com/cards/search?" + urllib.parse.urlencode({"q": f"e:{code} -t:basic", "unique": "cards"})
    out: list[dict] = []
    while url:
        try:
            page = json.loads(get(url))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return out
            raise
        out += page["data"]
        url = page.get("next_page")
        time.sleep(0.6)
    return out


def guess(wanted: list[str] | None) -> None:
    weights = json.loads(WEIGHTS.read_text("utf-8"))["weights"]
    sets, today = json.loads(get("https://api.scryfall.com/sets"))["data"], date.today()
    have = {p.stem for p in STATS.glob("*.json")}
    before = played()
    OUT.mkdir(parents=True, exist_ok=True)
    for s in sets:
        code = s["code"].upper()
        if s["set_type"] not in DRAFTABLE or s.get("digital") or s.get("parent_set_code"):
            continue
        path, out_on = OUT / f"{code}.json", date.fromisoformat(s["released_at"])
        if wanted is not None:
            if code not in wanted:
                continue
        elif code in have:
            # It has real numbers by now
            path.unlink(missing_ok=True)
            continue
        elif out_on < date(2020, 1, 1) or out_on > today + timedelta(days=45) or (path.exists() and out_on < today - timedelta(days=30)):
            continue
        cards = cards_of(code) + [c for b in sets if b.get("parent_set_code") == s["code"] and b["set_type"] == "masterpiece" for c in cards_of(b["code"])]
        if not 100 <= len(cards) <= 1000:
            continue  # not all of it is known yet, or it's a list nobody opens as a set (The List)
        points = {}
        for c in cards:
            p = 0.0 if is_land(c) else sum(w * x for w, x in zip(weights, features(c)))
            real = [v[front(c["name"])][0] for v in before.values() if front(c["name"]) in v]
            points[front(c["name"])] = round((p + sum(real) / len(real)) / 2 if real else p, 1)
        text = json.dumps({"set": code, "name": s["name"], "cards": dict(sorted(points.items()))}, separators=(",", ":"), ensure_ascii=False) + "\n"
        if not path.exists() or path.read_text("utf-8") != text:
            path.write_text(text, "utf-8", newline="\n")
            print(f"{code}: guesses for {len(points)} cards", flush=True)
        else:
            print(f"{code}: no change", flush=True)


def fit() -> None:
    import numpy as np  # only here

    bulk = json.loads(get("https://api.scryfall.com/bulk-data/oracle-cards"))
    known: dict[str, dict] = {}
    for line in gzip.decompress(get(bulk["jsonl_download_uri"])).splitlines():
        c = json.loads(line) if line.strip() else {}
        if c and c.get("layout") not in ("token", "art_series", "double_faced_token", "emblem", "planar", "scheme", "vanguard"):
            known.setdefault(front(c["name"]), c)
    rows = []
    for code, cards in played().items():
        for name, (points, seen) in cards.items():
            c = known.get(name)
            if c and seen >= 150 and not is_land(c):
                rows.append((code, name, features(c), points * (seen + SHRINK) / seen, seen / (seen + 1500)))
    sets, x, y, w = np.array([r[0] for r in rows]), np.array([r[2] for r in rows]), np.array([r[3] for r in rows]), np.array([r[4] for r in rows])

    def solve(m) -> "np.ndarray":
        sd = x[m].std(0) + 1e-9
        sd[0] = 1
        z, pull = x[m] / sd, np.eye(x.shape[1]) * 60
        pull[0, 0] = 0
        return np.linalg.solve((z * w[m, None]).T @ z + pull, (z * w[m, None]).T @ y[m]) / sd

    tested = np.zeros(len(y))
    for code in set(sets):  # each set guessed by weights that never saw it
        tested[sets == code] = x[sets == code] @ solve(sets != code)
    c = np.cov(np.stack([tested, y]), aweights=w)
    r = c[0, 1] / (c[0, 0] * c[1, 1]) ** 0.5
    names = [r_[1] for r_ in rows]
    again = [(i, [y[j] for j in range(len(y)) if names[j] == n and sets[j] != sets[i]]) for i, n in enumerate(names) if names.count(n) > 1]
    again = [(i, sum(v) / len(v)) for i, v in again if v]
    if again:
        i = [a[0] for a in again]
        old = np.array([a[1] for a in again])
        print(f"{len(i)} reprints: guess {np.corrcoef(tested[i], y[i])[0, 1]:.2f}, earlier set {np.corrcoef(old, y[i])[0, 1]:.2f}, both {np.corrcoef(tested[i] + old, y[i])[0, 1]:.2f}")
    best = solve(np.ones(len(y), bool))
    WEIGHTS.write_text(json.dumps({"correlation": round(float(r), 2), "cards": len(y), "sets": len(set(sets)), "features": FEATURES, "weights": [round(float(b), 4) for b in best]}, indent=1) + "\n", "utf-8", newline="\n")
    print(f"{len(y)} cards of {len(set(sets))} sets; correlation on sets not seen: {r:.2f}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sets", help="comma-separated set codes")
    ap.add_argument("--fit", action="store_true", help="fit the weights again")
    args = ap.parse_args()
    fit() if args.fit else guess([s.strip().upper() for s in args.sets.split(",")] if args.sets else None)
