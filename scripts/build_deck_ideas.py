#!/usr/bin/env python3
"""Build public/build/: what "What can I build?" (/decks/build) needs to know about every card.

  cards.json    every card legal in Commander, a line each: name|colors|kind|mana value|how much it's
                played (0-33)|what it does|creature types. `commanders` has a line for each card that
                can lead a deck, with what it wants. The rules for "does" and "wants" are KINDS below.
  precons.json  every Commander precon, from MTGJSON.
  staples.json  the 500 most-played Commander cards (EDHREC's rank, from Scryfall), a line each:
                name|colors|L for a land|the jobs it does (JOBS, T finds a card, S protects)|Scryfall oracle ID|a printing's ID.

Usage:
  python scripts/build_deck_ideas.py            # new precons only, all cards
  python scripts/build_deck_ideas.py --force    # fetch every precon again
Standard library only. Runs weekly in .github/workflows/limited-stats.yml.
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

STAPLES = 500
OUT = Path(__file__).resolve().parent.parent / "public" / "build"
UA = {"User-Agent": "ccs-deck-ideas/1.0", "Accept": "*/*"}

# letter: (label, a commander wants it when its text matches, a card has it when its text matches, or its type line does)
KINDS: dict[str, tuple[str, str, str, str]] = {
    "t": ("Tokens", r"\btokens?\b", r"creates? .*\btokens?\b|populate|tokens you control", ""),
    "c": ("+1/+1 counters", r"\+1/\+1 counter|proliferate", r"\+1/\+1 counter|proliferate", ""),
    "a": ("Artifacts", r"\bartifacts? (you control|enters?|spells?|cards?|creatures?|or)\b|another artifact|affinity for artifacts|sacrifice an artifact|noncreature artifact", r"artifacts? (you control|enters?|spells?|cards?)", r"Artifact"),
    "e": ("Enchantments", r"\benchantments? (you control|enters?|spells?|cards?|or)\b|constellation|\baura", r"\benchantments? (you control|enters?|spells?|cards?)|constellation", r"Enchantment"),
    "q": ("Equipment and Auras", r"\bequip|\bequipment|\baura\b|\bauras\b|attached|modified", r"\bequipment|\bauras\b|\bequipped creatures", r"Equipment|Aura"),
    "i": ("Instants and sorceries", r"instant (or|and|and/or) sorcery|instants and sorceries|noncreature spell|magecraft|prowess|(second|third) spell|spells? during (each|an) opponent's turn", r"instant (or|and|and/or) sorcery|noncreature spell|magecraft|prowess", r"Instant|Sorcery"),
    "g": ("Graveyard", r"(from|in|into|leaves?) your graveyard|\bmills?\b|\bsurveil", r"(from|in|into) your graveyard|\bmills?\b|\bsurveil|flashback|escape\b", ""),
    "s": ("Sacrifice and death", r"\bdies\b|\bsacrifices? (a|an|another|two|three|one|x|any)\b", r"\bdies\b|\bsacrifices? (a|an|another|two|three|one|x|any)\b", ""),
    "l": ("Life gain", r"\byou gain\b.{0,20}\blife\b|lifelink|your life total", r"\byou gain\b.{0,20}\blife\b|lifelink", ""),
    "f": ("Lands", r"landfall|\blands? (you control )?enters?\b|additional land|\bland cards?\b", r"landfall|\blands? (you control )?enters?\b|additional land|\bland cards?\b.{0,40}battlefield|search your library for .{0,60}\b(plains|island|swamp|mountain|forest)\b.{0,80}battlefield", ""),
    "w": ("Drawing cards", r"whenever (you|a player|an opponent) draws?|cards? in your hand|second card", r"draws? (two|three|four|x|seven|that many) cards|whenever .{0,60}draw a card|each player draws", ""),
    "x": ("Discarding", r"\bdiscards?\b|\bmadness", r"\bdiscards?\b|\bmadness", ""),
    "b": ("Entering the battlefield", r"exile .{0,80}return .{0,60}battlefield|creatures? (you control )?entering|whenever (a|another) (nontoken )?creature (you control )?enters", r"when(ever)? ~ enters|exile .{0,80}return .{0,60}battlefield", ""),
    "h": ("Legends", r"\blegendary (creature|permanent|spell|card)|\bhistoric\b|\blegends\b", r"\blegendary (creature|permanent|spell|card)|\bhistoric\b", r"Legendary"),
    "m": ("-1/-1 counters", r"-1/-1 counter|\bblights?\b", r"-1/-1 counter|\bblights?\b|proliferate", ""),
    "k": ("Attacking", r"whenever .{0,60}attacks?\b|combat damage to (a|one or more) (player|opponent)|additional combat", r"whenever .{0,60}attacks?\b|can't be blocked|additional combat|double strike|combat damage to a player", ""),
}
# Jobs every deck needs: what a card does, not what a commander wants
JOBS = {
    "R": r"\badd (\{|one mana|two mana|x mana|an amount)|search your library for .{0,60}\bland\b.{0,80}battlefield|\btreasure token",
    "D": r"draws? (a|two|three|four|x|that many) (additional )?cards?",
    "K": r"(destroy|exile) (target|another target|up to one target) (?!land)|deals? \w+ damage to (any target|target creature)|target (creature|permanent|nonland permanent) .{0,40}owner's (hand|library)|counter target",
    "W": r"(destroy|exile) all|all creatures get -|deals? \w+ damage to each creature|each creature .{0,30}owner's hand",
}
# What raises a deck's Commander bracket, apart from Game Changers and combos: people tag these at Scryfall. The rules are in src/lib/aim.ts.
TAGGED = {"X": "extra-turn", "N": "mass-land-denial"}
IRREGULAR = {"Elf": "Elves", "Dwarf": "Dwarves", "Wolf": "Wolves", "Werewolf": "Werewolves", "Mouse": "Mice", "Ally": "Allies", "Faerie": "Faeries", "Fox": "Foxes", "Octopus": "Octopuses",
             "Sphinx": "Sphinxes", "Phoenix": "Phoenixes", "Mercenary": "Mercenaries", "Harpy": "Harpies", "Fungus": "Funguses", "Hero": "Heroes", "Leech": "Leeches", "Lynx": "Lynxes", "Ox": "Oxen"}


def fetch(url: str) -> bytes:
    for wait in (3, 15, 60, None):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if wait is None or e.code not in (429, 500, 502, 503, 504):
                raise
        except (urllib.error.URLError, TimeoutError):
            if wait is None:
                raise
        time.sleep(wait)
    raise AssertionError("unreachable")


def oracle_cards() -> list[dict]:
    bulk = json.loads(fetch("https://api.scryfall.com/bulk-data/oracle-cards"))
    return [json.loads(line) for line in gzip.decompress(fetch(bulk["jsonl_download_uri"])).splitlines() if line.strip()]


def tagged() -> dict[str, set[str]]:
    """The oracle IDs of the cards with each of those tags"""
    out = {}
    for letter, tag in TAGGED.items():
        ids, url = set(), "https://api.scryfall.com/cards/search?unique=cards&q=" + urllib.parse.quote(f"otag:{tag} legal:commander")
        while url:
            page = json.loads(fetch(url))
            ids |= {c["oracle_id"] for c in page["data"] if c.get("oracle_id")}
            url = page.get("next_page")
            time.sleep(0.5)
        if len(ids) < 25:
            raise SystemExit(f"Scryfall tags only {len(ids)} cards {tag}; keeping what is here")
        out[letter] = ids
    return out


def text_of(c: dict) -> str:
    """The rules text of every face, without reminder text, with the card's own name as ~"""
    faces = c.get("card_faces") or [c]
    out = []
    for f in faces:
        t = re.sub(r"\([^)]*\)", "", f.get("oracle_text") or "")
        name = f.get("name") or c["name"]
        for n in {name, name.split(",")[0]}:
            t = t.replace(n, "~")
        out.append(re.sub(r"\bthis (creature|artifact|enchantment|land|vehicle|permanent)\b", "~", t))
    return "\n".join(out)


# What a card gives the player it was used on isn't something it does for its owner: Pongify makes no tokens, Path to Exile is no ramp
THEIRS = re.compile(r"(?<![^.\n])\s*(its|their|that (creature|permanent|spell|land|artifact)'s) (controller|owner) (may )?(creates?|search|draws?|gains?)\b[^.\n]*\.?", re.I)
# Goes with any creature type: Coat of Arms, Kindred Discovery
ANY_TYPE = re.compile(r"chosen type|choose a creature type|creature type of your choice|shares? (a|at least one) creature type", re.I)


def can_lead(line: str, text: str, c: dict) -> bool:
    """As canLead in src/lib/deckCheck.ts, but for leading alone, which a Background can't"""
    front = line.split(" // ")[0]
    power = c.get("power") or (c.get("card_faces") or [{}])[0].get("power")
    return ("Legendary" in front and ("Creature" in front or (re.search(r"Vehicle|Spacecraft", front) is not None and power is not None))) or "can be your commander" in text


def build_cards(cards: list[dict], tags: dict[str, set[str]]) -> dict:
    legal = [c for c in cards if c.get("legalities", {}).get("commander") == "legal" and c.get("layout") not in ("token", "emblem", "art_series")]
    lines = {c["name"]: c.get("type_line") or " // ".join(f.get("type_line", "") for f in c["card_faces"]) for c in legal}
    subtypes = sorted({t for l in lines.values() for face in l.split(" // ") if re.search(r"Creature|Kindred", face) and "—" in face
                       for t in face.split("—")[1].replace("Time Lord", "Time-Lord").split()} - {"Equipment", "Aura", "Vehicle", "Saga", "Spacecraft", "Shrine", "Food", "Treasure", "Clue"})
    subtypes = [t.replace("-", " ") if t == "Time-Lord" else t for t in subtypes]
    at = {t: i for i, t in enumerate(subtypes)}
    spelled = {w: t for t in subtypes for w in (t, IRREGULAR.get(t, t + "s"))}
    any_type = re.compile(r"\b(" + "|".join(sorted(map(re.escape, spelled), key=len, reverse=True)) + r")\b")
    mentions = lambda t: {spelled[w] for w in any_type.findall(t)}
    kinds = {k: (re.compile(w, re.I), re.compile(g, re.I), re.compile(l) if l else None) for k, (_, w, g, l) in KINDS.items()}
    jobs = {k: re.compile(r, re.I) for k, r in JOBS.items()}
    last = math.log(max(c.get("edhrec_rank") or 1 for c in legal) + 1)
    rows, leaders = [], []
    for c in sorted({c["name"]: c for c in legal}.values(), key=lambda c: c["name"]):
        line, whole, front = lines[c["name"]], text_of(c), lines[c["name"]].split(" // ")[0]
        text = THEIRS.sub("", whole)
        own = {t for t in line.split() if t in at} | ({"Time Lord"} if "Time Lord" in line else set()) if re.search("Creature|Kindred", line) else set()
        does = "".join(k for k, (_, g, l) in kinds.items() if g.search(text) or (l and l.search(front)))
        does += "".join(k for k, r in jobs.items() if r.search(text) and not (k == "R" and "Land" in front))
        if "Land" in front and (len(set(c.get("produced_mana") or []) & set("WUBRG")) > 1 or re.search(r"search your library for .{0,40}\b(basic|plains|island|swamp|mountain|forest)\b", text, re.I)):
            does += "P"  # helps with colors
        does += "".join(k for k, ids in tags.items() if c.get("oracle_id") in ids)
        said = mentions(text)
        changeling = "Changeling" in c.get("keywords", [])
        types = "*" if changeling or ANY_TYPE.search(text) else ",".join(str(at[t]) for t in sorted(own | said))
        kind = "B" if "Basic" in front else "L" if "Land" in front else "C" if "Creature" in front else ""
        rank = c.get("edhrec_rank")
        played = 0 if not rank else round(33 * (1 - math.log(rank + 1) / last))
        rows.append("|".join([c["name"], "".join(c["color_identity"]), kind, str(int(c.get("cmc") or 0)), str(played), does, types]))
        if can_lead(line, whole, c):
            # A type it only makes tokens of isn't one it asks for
            wanted = re.sub(r"\b(treasure|clue|food|map|gold|lander|blood) tokens?\b", "", text, flags=re.I)
            asks = re.sub(r"creates? [^.\n]*\btokens?\b[^.\n]*", "", text)
            want = mentions(asks)
            if re.search(r"chosen type|shares? (a|at least one) creature type", text):
                want |= own
            leaders.append("|".join([c["name"], "".join(k for k, (w, _, _) in kinds.items() if w.search(wanted)), ",".join(str(at[t]) for t in sorted(want))]))
    return {"kinds": {k: v[0] for k, v in KINDS.items()}, "types": subtypes, "cards": rows, "commanders": leaders}


def build_staples(cards: list[dict]) -> dict:
    """The most-played cards, most played first. Basic lands are left out: everyone has them."""
    # A few jobs more than a draft of a deck counts, and some cards JOBS doesn't know by their wording
    more = {"R": r"search your library for .{0,80}\b(land|plains|island|swamp|mountain|forest)\b.{0,120}battlefield|enchanted land .{0,60}adds?", "K": r"owner of target permanent|gain control of target",
            "T": r"search your library for (a|an|up to \w+) (?!.{0,30}\b(land|plains|island|swamp|mountain|forest)\b).{0,60}cards?", "S": r"\b(hexproof|shroud|indestructible|protection from|phases? out)\b"}
    jobs = {k: re.compile("|".join(r for r in (JOBS.get(k), more.get(k)) if r), re.I) for k in {**JOBS, **more}}
    legal = {c["name"]: c for c in cards if c.get("legalities", {}).get("commander") == "legal" and c.get("edhrec_rank") and c.get("oracle_id") and "Basic" not in (c.get("type_line") or "")}
    rows = []
    for c in sorted(legal.values(), key=lambda c: (c["edhrec_rank"], c["name"]))[:STAPLES]:
        text = text_of(c)
        rows.append("|".join([c["name"], "".join(c["color_identity"]), "L" if "Land" in c["type_line"].split(" // ")[0] else "", "".join(k for k, r in jobs.items() if r.search(text)), c["oracle_id"], c["id"]]))
    return {"on": date.today().isoformat(), "cards": rows}


def build_precons(force: bool) -> dict:
    path = OUT / "precons.json"
    old = {} if force or not path.exists() else json.loads(path.read_text(encoding="utf8"))
    names: list[str] = old.get("names", [])
    # Lists of new decks are sometimes corrected in their first weeks
    recent = (date.today() - timedelta(days=60)).isoformat()
    have = {d["f"]: d for d in old.get("decks", []) if d["d"] < recent}
    wanted = [d for d in json.loads(fetch("https://mtgjson.com/api/v5/DeckList.json"))["data"] if d["type"] == "Commander Deck" and "Collector's Edition" not in d["name"]]
    if len(wanted) < 100:
        raise SystemExit(f"MTGJSON lists only {len(wanted)} Commander decks; keeping what is here")
    missing = [d for d in wanted if d["fileName"] not in have]
    with ThreadPoolExecutor(4) as pool:
        got = pool.map(lambda d: json.loads(fetch(f"https://mtgjson.com/api/v5/decks/{d['fileName']}.json"))["data"], missing)
        index = {n: i for i, n in enumerate(names)}
        for d, full in zip(missing, got):
            number = lambda n: index.setdefault(n, len(index))
            count: dict[int, int] = {}
            for c in full["mainBoard"]:
                count[number(c["name"])] = count.get(number(c["name"]), 0) + c["count"]
            lead = full["commander"] or full.get("displayCommander") or []
            if not lead or not count:
                print("skipped, no commander or cards:", d["fileName"])
                continue
            have[d["fileName"]] = {"f": d["fileName"], "n": d["name"], "s": d["code"].lower(), "d": d["releaseDate"], "c": [number(c["name"]) for c in lead],
                                   "i": lead[0]["identifiers"].get("scryfallId"), "l": " ".join(f"{i}" if q == 1 else f"{i}x{q}" for i, q in sorted(count.items()))}
    print(f"{len(have)} precons, {len(missing)} fetched")
    return {"names": list(index) if missing else names, "decks": sorted(have.values(), key=lambda d: (d["d"], d["f"]), reverse=True)}


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--force", action="store_true")
    a = p.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    save = lambda name, data: (OUT / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf8", newline="\n")
    save("precons.json", build_precons(a.force))
    cards = oracle_cards()
    if len(cards) < 25000:
        raise SystemExit(f"Only {len(cards)} cards from Scryfall; keeping what is here")
    data = build_cards(cards, tagged())
    print(f"{len(data['cards'])} cards, {len(data['commanders'])} commanders, {len(data['types'])} creature types")
    save("cards.json", data)
    staples = build_staples(cards)
    if len(staples["cards"]) < STAPLES:
        raise SystemExit(f"Only {len(staples['cards'])} ranked cards from Scryfall; keeping the staples that are here")
    save("staples.json", staples)


if __name__ == "__main__":
    main()
