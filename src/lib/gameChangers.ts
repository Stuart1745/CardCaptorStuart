// Wizards' Game Changers list, Commander Brackets beta update of December 14, 2026
// (https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026).
// Kept here rather than read from Scryfall or Commander Spellbook so the site follows the
// current list the day it changes. Each card is in exactly one category, as Wizards lists them.
//
// Dec 14, 2026: added Griselbrand, Sylvan Primordial (both unbanned), Entomb, Demonic
// Consultation, Tainted Pact, Displacer Kitten, Mana Drain, Mox Opal, Mox Amber and Gemstone
// Caverns; removed Biorhythm, Coalition Victory, Consecrated Sphinx and Panoptic Mirror.

export const GAME_CHANGERS_UPDATED = "December 14, 2026";

export type GameChangerCategory = "Disruption" | "Tutors" | "Resource Advantage" | "Permanent Fast Mana" | "Combo Pieces";

const BY_CATEGORY: Record<GameChangerCategory, string[]> = {
  "Disruption": [
    "Aura Shards", "Braids, Cabal Minion", "Cyclonic Rift", "Drannith Magistrate", "Farewell", "Fierce Guardianship",
    "Force of Will", "Glacial Chasm", "Grand Arbiter Augustin IV", "Humility", "Narset, Parter of Veils", "Notion Thief",
    "Opposition Agent", "Orcish Bowmasters", "Teferi's Protection", "Tergrid, God of Fright", "The Tabernacle at Pendrell Vale",
  ],
  "Tutors": [
    "Crop Rotation", "Demonic Consultation", "Demonic Tutor", "Enlightened Tutor", "Entomb", "Gamble", "Gifts Ungiven",
    "Imperial Seal", "Intuition", "Mystical Tutor", "Natural Order", "Survival of the Fittest", "Tainted Pact",
    "Vampiric Tutor", "Worldly Tutor",
  ],
  "Resource Advantage": [
    "Bolas's Citadel", "Field of the Dead", "Griselbrand", "Jeska's Will", "Mana Drain", "Necropotence", "Rhystic Study",
    "Seedborn Muse", "Smothering Tithe", "Sylvan Primordial", "The One Ring",
  ],
  "Permanent Fast Mana": [
    "Ancient Tomb", "Chrome Mox", "Gaea's Cradle", "Gemstone Caverns", "Grim Monolith", "Lion's Eye Diamond", "Mana Vault",
    "Mishra's Workshop", "Mox Amber", "Mox Diamond", "Mox Opal", "Serra's Sanctum",
  ],
  "Combo Pieces": ["Ad Nauseam", "Displacer Kitten", "Thassa's Oracle", "Underworld Breach"],
};

const norm = (name: string) => name.split(" // ")[0].trim().toLowerCase().replace(/[’‘]/g, "'");

const CATEGORY = new Map<string, GameChangerCategory>(
  (Object.entries(BY_CATEGORY) as [GameChangerCategory, string[]][]).flatMap(([cat, names]) => names.map(n => [norm(n), cat] as const)),
);

/** Every Game Changer, by name. */
export const GAME_CHANGERS: string[] = Object.values(BY_CATEGORY).flat().sort();

/** The card's Game Changer category, or undefined if it isn't one. Matches a split/MDFC card by its front face. */
export const gameChangerCategory = (name: string): GameChangerCategory | undefined => CATEGORY.get(norm(name));

export const isGameChanger = (name: string) => CATEGORY.has(norm(name));

/** Cards Commander unbanned on December 14, 2026; other sources may still list them as banned. */
export const UNBANNED = new Set(["griselbrand", "sylvan primordial"]);
export const isStillBanned = (name: string) => !UNBANNED.has(norm(name));

/**
 * Cards that do a similar job without being Game Changers, as { name: color identity }, for
 * "swap this to drop a bracket". Checked against Scryfall: Commander-legal, not Game Changers.
 */
const ALTERNATIVES: Record<string, Record<string, string>> = {
  "Ad Nauseam": { "Necrologia": "B", "Read the Bones": "B" },
  "Ancient Tomb": { "Arcane Signet": "", "Fellwar Stone": "", "Mind Stone": "", "Thought Vessel": "" },
  "Aura Shards": { "Knight of Autumn": "GW", "Outland Liberator": "G", "Acidic Slime": "G" },
  "Bolas's Citadel": { "Phyrexian Arena": "B", "Erebos, Bleak-Hearted": "B", "Night's Whisper": "B" },
  "Braids, Cabal Minion": { "Plaguecrafter": "B", "Fleshbag Marauder": "B", "Liliana's Triumph": "B" },
  "Chrome Mox": { "Arcane Signet": "", "Fellwar Stone": "", "Mind Stone": "", "Thought Vessel": "" },
  "Crop Rotation": { "Sylvan Scrying": "G", "Expedition Map": "" },
  "Cyclonic Rift": { "Evacuation": "U", "Aetherize": "U", "Into the Roil": "U" },
  "Demonic Consultation": { "Diabolic Tutor": "B", "Grim Tutor": "B" },
  "Demonic Tutor": { "Diabolic Tutor": "B", "Grim Tutor": "B", "Diabolic Intent": "B" },
  "Displacer Kitten": { "Ephemerate": "W", "Thassa, Deep-Dwelling": "U" },
  "Drannith Magistrate": { "Containment Priest": "W", "Grand Abolisher": "W", "Kataki, War's Wage": "W" },
  "Enlightened Tutor": { "Idyllic Tutor": "W", "Open the Armory": "W" },
  "Entomb": { "Buried Alive": "B", "Unmarked Grave": "B" },
  "Farewell": { "Austere Command": "W", "Wrath of God": "W", "Depopulate": "W" },
  "Field of the Dead": { "Castle Ardenvale": "W", "Kher Keep": "R", "Myriad Landscape": "" },
  "Fierce Guardianship": { "Swan Song": "U", "Arcane Denial": "U", "Dovin's Veto": "UW" },
  "Force of Will": { "Counterspell": "U", "Arcane Denial": "U", "Force of Negation": "U" },
  "Gaea's Cradle": { "Growing Rites of Itlimoc": "G", "Three Tree City": "" },
  "Gamble": { "Wishclaw Talisman": "B", "Faithless Looting": "R" },
  "Gemstone Caverns": { "Arcane Signet": "", "Fellwar Stone": "", "Mind Stone": "", "Thought Vessel": "" },
  "Gifts Ungiven": { "Fact or Fiction": "U", "Mystical Teachings": "BU" },
  "Glacial Chasm": { "Maze of Ith": "", "Kor Haven": "W" },
  "Grand Arbiter Augustin IV": { "Thalia, Guardian of Thraben": "W", "Lavinia, Azorius Renegade": "UW" },
  "Grim Monolith": { "Arcane Signet": "", "Fellwar Stone": "", "Mind Stone": "", "Thought Vessel": "" },
  "Griselbrand": { "Vilis, Broker of Blood": "B", "Erebos, Bleak-Hearted": "B", "Phyrexian Arena": "B" },
  "Humility": { "Ghostly Prison": "W", "Story Circle": "W", "Propaganda": "U" },
  "Imperial Seal": { "Diabolic Intent": "B", "Scheming Symmetry": "B" },
  "Intuition": { "Fact or Fiction": "U", "Mystical Teachings": "BU" },
  "Jeska's Will": { "Seething Song": "R", "Valakut Exploration": "R", "Light Up the Stage": "R" },
  "Lion's Eye Diamond": { "Arcane Signet": "", "Fellwar Stone": "", "Mind Stone": "", "Thought Vessel": "" },
  "Mana Drain": { "Counterspell": "U", "Arcane Denial": "U" },
  "Mana Vault": { "Arcane Signet": "", "Fellwar Stone": "", "Mind Stone": "", "Thought Vessel": "" },
  "Mishra's Workshop": { "Arcane Signet": "", "Fellwar Stone": "", "Mind Stone": "", "Thought Vessel": "" },
  "Mox Amber": { "Arcane Signet": "", "Fellwar Stone": "", "Mind Stone": "", "Thought Vessel": "" },
  "Mox Diamond": { "Arcane Signet": "", "Fellwar Stone": "", "Mind Stone": "", "Thought Vessel": "" },
  "Mox Opal": { "Arcane Signet": "", "Fellwar Stone": "", "Mind Stone": "", "Thought Vessel": "" },
  "Mystical Tutor": { "Personal Tutor": "U", "Merchant Scroll": "U" },
  "Narset, Parter of Veils": { "Spirit of the Labyrinth": "W", "Alms Collector": "W", "Hullbreaker Horror": "U" },
  "Natural Order": { "Eldritch Evolution": "G", "Finale of Devastation": "G", "Neoform": "GU" },
  "Necropotence": { "Phyrexian Arena": "B", "Dark Confidant": "B", "Night's Whisper": "B" },
  "Notion Thief": { "Alms Collector": "W", "Spirit of the Labyrinth": "W", "Fate Unraveler": "B" },
  "Opposition Agent": { "Aven Mindcensor": "W", "Ashiok, Dream Render": "BU" },
  "Orcish Bowmasters": { "Fate Unraveler": "B", "Underworld Dreams": "B", "Kederekt Parasite": "B" },
  "Rhystic Study": { "Mystic Remora": "U", "Esper Sentinel": "W", "Fact or Fiction": "U" },
  "Seedborn Muse": { "Wilderness Reclamation": "G", "Vedalken Orrery": "" },
  "Serra's Sanctum": { "Nykthos, Shrine to Nyx": "" },
  "Smothering Tithe": { "Monologue Tax": "W", "Mangara, the Diplomat": "W", "Esper Sentinel": "W" },
  "Survival of the Fittest": { "Fauna Shaman": "G", "Eldritch Evolution": "G", "Chord of Calling": "G" },
  "Sylvan Primordial": { "Acidic Slime": "G", "Woodfall Primus": "G" },
  "Tainted Pact": { "Diabolic Tutor": "B", "Grim Tutor": "B" },
  "Teferi's Protection": { "Flawless Maneuver": "W", "Heroic Intervention": "G", "Boros Charm": "RW" },
  "Tergrid, God of Fright": { "Liliana's Caress": "B", "Waste Not": "B", "Megrim": "B" },
  "Thassa's Oracle": { "Psychosis Crawler": "", "Fact or Fiction": "U" },
  "The One Ring": { "Mind's Eye": "", "Skullclamp": "" },
  "The Tabernacle at Pendrell Vale": { "Ghostly Prison": "W", "Propaganda": "U", "Windborn Muse": "W" },
  "Underworld Breach": { "Past in Flames": "R", "Mission Briefing": "U" },
  "Vampiric Tutor": { "Diabolic Tutor": "B", "Scheming Symmetry": "B", "Grim Tutor": "B" },
  "Worldly Tutor": { "Green Sun's Zenith": "G", "Chord of Calling": "G", "Eladamri's Call": "GW" },
};

/** Up to three replacements for a Game Changer that fit the deck's colors (WUBRG letters) and aren't already in it. */
export function gameChangerAlternatives(name: string, colors: string[], inDeck: Set<string> = new Set()): string[] {
  const key = GAME_CHANGERS.find(n => norm(n) === norm(name));
  const options = key ? ALTERNATIVES[key] ?? {} : {};
  return Object.entries(options)
    .filter(([n, id]) => [...id].every(c => colors.includes(c)) && !inDeck.has(n))
    .map(([n]) => n)
    .slice(0, 3);
}

/** What each category means, as Wizards describes it. */
export const CATEGORY_INFO: Record<GameChangerCategory, string> = {
  "Disruption": "Makes it hard to interact with you, or for others to play their game.",
  "Tutors": "Searches your library for one or more cards, so the deck does the same thing every game.",
  "Resource Advantage": "A large edge in cards or mana, at once or snowballing.",
  "Permanent Fast Mana": "Permanents that speed up your mana. Not allowed in Bracket 3; up to three in Bracket 4.",
  "Combo Pieces": "Mostly there to be part of a combo.",
};

/** The list by category, for the reference page. */
export const GAME_CHANGERS_BY_CATEGORY = BY_CATEGORY;
