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
