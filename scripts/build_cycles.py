#!/usr/bin/env python3
"""Build public/build/cycles.json: the land and mana rock cycles a Commander deck is built from.

Each cycle is a Scryfall search, so a card printed later joins its cycle by itself. A line a card:
name|colors it is for|Scryfall oracle ID|a printing's ID. The page is /collection/staples.

Usage: python scripts/build_cycles.py
Standard library only. Runs weekly in .github/workflows/limited-stats.yml.
"""
from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "build" / "cycles.json"
UA = {"User-Agent": "ccs-deck-ideas/1.0", "Accept": "application/json"}
named = lambda *names: "(" + " or ".join(f'!"{n}"' for n in names) + ")"

# key, name, what they do, how many there are at least, search
LANDS = [
    ("any", "Lands for every deck", "Any color, a search for a basic, or a useful ability", 12, named(
        "Command Tower", "Exotic Orchard", "Reflecting Pool", "Mana Confluence", "City of Brass", "Forbidden Orchard", "Path of Ancestry", "Fabled Passage", "Prismatic Vista",
        "Evolving Wilds", "Terramorphic Expanse", "Myriad Landscape", "Ash Barrens", "Command Beacon", "Reliquary Tower", "Rogue's Passage", "Bojuka Bog", "Ancient Tomb")),
    ("fetch", "Fetch lands", "Pay 1 life to search for either of two land types", 10, "is:fetchland"),
    ("shock", "Shock lands", "Two basic land types; pay 2 life to enter untapped", 10, "is:shockland"),
    ("dual", "Original dual lands", "Two basic land types, always untapped", 10, "is:dual"),
    ("triome", "Triomes", "Three basic land types, tapped, cycling for 3", 10, "is:triome"),
    ("surveil", "Surveil lands", "Two basic land types, tapped, surveil 1", 10, "is:surveilland"),
    ("bond", "Bond lands", "Untapped with two or more opponents", 10, "is:bondland"),
    ("verge", "Verge lands", "Untapped; the second color needs a matching land type", 10, "t:land id=2 name:/ Verge$/ -!\"Krosan Verge\""),
    ("check", "Check lands", "Untapped with a matching land type", 10, "is:checkland"),
    ("slow", "Slow lands", "Untapped with two or more other lands", 10, "is:slowland"),
    ("fast", "Fast lands", "Untapped with two or fewer other lands", 10, "is:fastland"),
    ("pain", "Pain lands", "Untapped; colored mana costs 1 life", 10, "is:painland"),
    ("battle", "Battle lands", "Two basic land types, untapped with two basics", 10, "is:battleland"),
    ("filter", "Filter lands (Shadowmoor)", "Turns one hybrid mana into two of its colors", 10, "is:filterland o:/\\{[WUBRG]\\/[WUBRG]\\}, \\{T\\}/"),
    ("filter2", "Filter lands (Odyssey)", "Turns any one mana into one of each color", 10, "is:filterland o:/^\\{1\\}, \\{T\\}: Add \\{[WUBRG]\\}\\{[WUBRG]\\}\\./"),
    ("path", "Pathways", "Choose one of two colors as you play it", 10, "is:pathway"),
    ("canopy", "Horizon lands", "Colored mana costs 1 life; trade it in for a card", 6, "is:canopyland"),
    ("snarl", "Reveal lands", "Untapped if you show a matching land from your hand", 10, "is:shadowland"),
    ("bike", "Cycling dual lands", "Two basic land types, tapped, cycling for 2", 10, "is:bikeland"),
    ("scry", "Temples", "Tapped, scry 1", 10, "is:scryland"),
    ("bounce", "Bounce lands", "Tapped, returns a land, makes two mana", 10, "is:bounceland id=2"),
    ("tri", "Tri-lands", "Three colors, tapped", 10, "is:triland"),
    ("restless", "Restless lands", "Tapped, turns into a creature", 10, "t:land name:/^Restless /"),
    ("man", "Creature lands (Zendikar)", "Tapped, turns into a creature", 10, "is:creatureland id=2 (e:wwk or e:bfz or e:ogw)"),
    ("landscape", "Landscapes", "Searches for one of three basics, or cycles", 10, "t:land name:/ Landscape$/ e:mh3"),
    ("mdfc", "Spells that are lands", "A big spell in front, an untapped land behind", 5, named("Emeria's Call", "Sea Gate Restoration", "Agadeem's Awakening", "Shatterskull Smashing", "Turntimber Symbiosis")),
    ("channel", "Channel lands", "Untapped, or discard it for its effect", 5, named("Eiganjo, Seat of the Empire", "Otawara, Soaring City", "Takenuma, Abandoned Mire", "Sokenzan, Crucible of Defiance", "Boseiju, Who Endures")),
    ("castle", "Castles", "Untapped with a basic of its color, with an ability", 5, "t:land e:eld name:/^Castle /"),
    ("hideaway", "Hideaway lands", "Tapped, hides a card to play for free later", 5, "t:land kw:hideaway e:lrw"),
    ("thriving", "Thriving lands", "Tapped, its color and one you choose", 5, "t:land name:/^Thriving /"),
    ("gain", "Gain lands", "Tapped, gain 1 life", 10, "is:gainland (e:ktk or e:fdn)"),
    ("bridge", "Artifact dual lands", "Tapped, indestructible artifacts", 10, "t:artifact t:land name:/bridge$/ e:mh2"),
    ("artifact", "Artifact lands", "Untapped artifacts that make mana", 6, named("Ancient Den", "Seat of the Synod", "Vault of Whispers", "Great Furnace", "Tree of Tales", "Darksteel Citadel")),
    ("snow", "Snow dual lands", "Two basic land types, snow, tapped", 10, "t:land t:snow e:khm id=2"),
    ("gate", "Guildgates", "Tapped Gates", 10, "t:gate name:/Guildgate$/"),
    ("cycle", "Cycling lands", "Tapped, cycling for one mana of its color", 5, named("Secluded Steppe", "Lonely Sandbar", "Barren Moor", "Forgotten Cave", "Tranquil Thicket")),
    ("vivid", "Vivid lands", "Tapped, any color twice", 5, "t:land name:/^Vivid /"),
    ("panorama", "Panoramas", "Searches for one of three basics", 5, "t:land name:/ Panorama$/"),
]
ROCKS = [
    ("rock", "Mana rocks for every deck", "Fit any colors", 20, named(
        "Sol Ring", "Arcane Signet", "Fellwar Stone", "Mind Stone", "Thought Vessel", "Commander's Sphere", "Chromatic Lantern", "Wayfarer's Bauble", "Worn Powerstone", "Thran Dynamo", "Gilded Lotus",
        "Basalt Monolith", "Hedron Archive", "Prismatic Lens", "Liquimetal Torque", "Everflowing Chalice", "Coalition Relic", "Coldsteel Heart", "Star Compass", "Skyclave Relic", "Relic of Legends", "Patchwork Banner", "Mana Vault", "Grim Monolith")),
    ("signet", "Signets", "Turn one mana into one of each color", 10, "t:artifact id=2 name:/ Signet$/"),
    ("talisman", "Talismans", "Untapped; colored mana costs 1 life", 10, "t:artifact name:/^Talisman of /"),
    ("medallion", "Medallions", "Spells of one color cost 1 less", 5, "t:artifact name:/ Medallion$/ cmc=2"),
    ("diamond", "Diamonds", "Two mana, tapped, one color", 5, "t:artifact id=1 cmc=2 name:/ Diamond$/"),
    ("mox", "Moxen", "Free, with a condition", 5, "t:artifact (name:/^Mox / or !\"Chrome Mox\") -!\"Mox Tantalite\""),
    ("myr", "Mana Myr", "Two-mana creatures that make mana", 5, "t:myr id=1 cmc=2 name:/ Myr$/ o:add"),
    ("keyrune", "Keyrunes", "Three mana, turn into creatures", 10, "t:artifact name:/ Keyrune$/"),
    ("locket", "Lockets", "Three mana, trade in for two cards", 10, "t:artifact name:/ Locket$/"),
    ("cluestone", "Cluestones", "Three mana, trade in for a card", 10, "t:artifact name:/ Cluestone$/"),
    ("crystal", "Crystals", "Three mana, three colors, cycling", 5, "t:artifact e:iko name:/ Crystal$/"),
    ("banner", "Banners", "Three mana, three colors, trade in for a card", 5, "t:artifact id=3 name:/ Banner$/"),
    ("monument3", "Clan monuments", "Two mana, find a basic, trade in for creatures", 5, "t:artifact id=3 name:/ Monument$/"),
    ("monument2", "Dragon monuments", "Three mana, two colors, turn into Dragons", 5, "t:artifact id=2 name:/ Monument$/"),
    ("obelisk", "Obelisks", "Three mana, three colors", 5, "t:artifact id=3 name:/^Obelisk of/"),
    ("cameo", "Cameos", "Three mana, two colors", 5, "t:artifact id=2 name:/ Cameo$/"),
    ("borderpost", "Borderposts", "Pay 1 and return a basic instead of 3", 5, "t:artifact name:/ Borderpost$/"),
    ("totem", "Totems", "Three mana, turn into creatures", 5, "t:artifact id=1 cmc=3 name:/ Totem$/"),
]
TYPES = {"Plains": "W", "Island": "U", "Swamp": "B", "Mountain": "R", "Forest": "G", "white": "W", "blue": "U", "black": "B", "red": "R", "green": "G"}
# The order Magic names colors in: allied and enemy pairs, then shards and wedges
ORDER = ["W", "U", "B", "R", "G", "WU", "UB", "BR", "RG", "GW", "WB", "UR", "BG", "RW", "GU", "WUB", "UBR", "BRG", "RGW", "GWU", "WBG", "URW", "BGU", "RWB", "GUR"]
RANK = {"".join(sorted(c)): i for i, c in enumerate(ORDER)}


def search(q: str) -> list[dict]:
    found, url = [], "https://api.scryfall.com/cards/search?unique=cards&order=name&q=" + urllib.parse.quote(f"{q} game:paper legal:commander")
    while url:
        for wait in (3, 30, None):
            time.sleep(0.5)
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                    page = json.loads(r.read())
                break
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    return found
                if wait is None or e.code not in (429, 500, 502, 503, 504):
                    raise
            except (urllib.error.URLError, TimeoutError):
                if wait is None:
                    raise
            time.sleep(wait)
        found += page["data"]
        url = page.get("next_page")
    return found


def colors(c: dict) -> str:
    """Its color identity, or for a card without one (a fetch land, a Medallion) the colors its text is about"""
    text = "\n".join(f.get("oracle_text") or "" for f in c.get("card_faces") or [c])
    own = c["color_identity"] or {v for k, v in TYPES.items() if re.search(rf"\b{k}\b", text, 0 if k[0].isupper() else re.I)}
    return "" if len(own) > 3 else "".join(x for x in "WUBRG" if x in own)


def main() -> None:
    cycles, short = [], []
    for kind, group in (("land", LANDS), ("rock", ROCKS)):
        for key, name, about, least, q in group:
            cards = search(q)
            if len(cards) < least:
                short.append(f"{name}: {len(cards)} of {least}")
            if key not in ("any", "rock"):
                cards.sort(key=lambda c: (RANK.get("".join(sorted(colors(c))), 99), c["name"]))
            else:
                cards.sort(key=lambda c: c.get("edhrec_rank") or 99999)
            cycles.append({"k": key, "n": name, "kind": kind, "about": about, "cards": [
                "|".join([c["name"], "" if key in ("any", "rock") else colors(c), c.get("oracle_id") or c["card_faces"][0]["oracle_id"], c["id"]]) for c in cards]})
            print(f"{len(cards):3} {name}: {', '.join(c['name'] + ' ' + colors(c) for c in cards)}")
    if short:
        raise SystemExit("Scryfall had fewer cards than these cycles have; keeping what is here. " + "; ".join(short))
    OUT.write_text(json.dumps({"on": date.today().isoformat(), "cycles": cycles}, ensure_ascii=False, separators=(",", ":")), encoding="utf8", newline="\n")
    print(f"{len(cycles)} cycles, {sum(len(c['cards']) for c in cycles)} cards")


if __name__ == "__main__":
    main()
