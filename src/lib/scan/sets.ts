// The scanner's set filter: sets sorted into tabs, and what comes in a set's box.
//
// A pick is a set code ("blb"), or part of a set as it comes in another one's boosters
// ("spg@blb": the Special Guests in Bloomburrow). Picking a release picks everything its boosters
// hold. Which sets those are comes with the index (set_info in scripts/scan-index/common.py).

import type { IndexInfo } from "./index-file";

export type SetEntry = IndexInfo["sets"][number];
export type Boxes = NonNullable<IndexInfo["boxes"]>;

export const SET_TABS = [
  ["standard", "Standard"], ["commander", "Commander"], ["secret", "Secret Lair"], ["promo", "Promos"],
  ["old", "Old sets"], ["soon", "Unreleased"], ["other", "Other"],
] as const;
export type SetTab = (typeof SET_TABS)[number][0];

export interface Release {
  code: string; name: string; released: string;
  /** null: only found by searching (tokens, and bonus sheets that are picked with their set) */
  tab: SetTab | null;
  /** Everything a box of it holds, the set itself first */
  picks: string[];
  /** Names of what comes along with the set */
  along: string[];
  /** Made for the same release but not in its boosters */
  extras: { label: string; pick: string }[];
}

function tabOf([, name, released, kind, , standard]: SetEntry, today: string): SetTab {
  if (released > today) return "soon";
  if (standard) return "standard";
  if (/secret lair/i.test(name) || name === "The Zeta Set") return "secret";
  if (kind === "commander" || kind === "eternal" || kind === "arsenal" || /\bcommander\b/i.test(name)) return "commander";
  if (kind === "promo") return "promo";
  return kind === "expansion" || kind === "core" ? "old" : "other";
}

/** Every set in the index as something to pick, newest first. */
export function releases(sets: SetEntry[], boxes: Boxes, today: string): Release[] {
  const names = new Map(sets.map(s => [s[0], s[1]])), children = new Map<string, SetEntry[]>();
  for (const s of sets) if (s[4]) children.set(s[4], [...(children.get(s[4]) ?? []), s]);
  return sets.map(s => {
    const [code, name, released, kind, parent] = s, box = Object.keys(boxes[code] ?? {});
    const extras = (children.get(code) ?? []).flatMap(([c, n, , k]) =>
      k === "token" ? [{ label: "Tokens", pick: c }] : k === "promo" && n === `${name} Promos` ? [{ label: "Promos", pick: c }] : k === "commander" ? [{ label: "Commander decks", pick: c }] : k === "eternal" ? [{ label: n, pick: c }] : []);
    const folded = kind === "token" || (!!parent && kind !== "commander" && kind !== "eternal" && !!boxes[parent]?.[code]);
    return { code, name, released, tab: folded ? null : tabOf(s, today), picks: [code, ...box.map(c => `${c}@${code}`)], along: box.map(c => names.get(c) ?? c.toUpperCase()), extras };
  }).sort((a, b) => b.released.localeCompare(a.released) || a.name.localeCompare(b.name));
}

/** What a list of picks is called: parts go under the set they come with. */
export function pickNames(picks: string[], all: Release[]): { pick: string; code: string; name: string }[] {
  return picks.filter(p => !p.includes("@") || !picks.includes(p.split("@")[1])).map(p => {
    const [code, box] = p.split("@"), name = all.find(r => r.code === code)?.name ?? code.toUpperCase();
    return { pick: p, code: code.toUpperCase(), name: box ? `${name} (${box.toUpperCase()})` : name };
  });
}

/** Whether a printing is in one of the picks. */
export function inPicks(info: Pick<IndexInfo, "sets" | "set" | "number" | "boxes">, picks: string[]): (row: number) => boolean {
  const whole = new Set<string>(), parts = new Map<string, Set<string>>();
  for (const p of picks) {
    const [set, box] = p.split("@");
    if (!box) { whole.add(set); continue; }
    const numbers = parts.get(set) ?? new Set();
    for (const n of info.boxes?.[box]?.[set] ?? []) numbers.add(n);
    parts.set(set, numbers);
  }
  return row => { const set = info.sets[info.set[row]][0]; return whole.has(set) || !!parts.get(set)?.has(info.number[row]); };
}
