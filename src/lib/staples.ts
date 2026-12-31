// The owner's Commander staples: the most-played cards in the format, which of them are owned and
// where, and which are still to get. The list is public/build/staples.json, in order of how much each
// card is played (EDHREC's rank, from Scryfall), made weekly by scripts/build_deck_ideas.py.

import { addTo, isList, newBinderId, rowKey, type CardPick, type CollectionBinder, type CollectionCard, type CollectionOp } from "@/lib/collection";
import { isPile, tradeBinder, type PutAwayRules, type StapleRules } from "@/lib/putAway";

export interface StapleFile { /** Day it was made */ on: string; cards: string[] }
export const STAPLE_GROUPS = ["Ramp", "Card draw", "Removal and counterspells", "Board wipes", "Tutors", "Protection", "Lands", "Everything else"] as const;
export type StapleGroup = (typeof STAPLE_GROUPS)[number];
export interface Staple { /** 1 is the most played. Left out for a card that is here for its cycle. */ rank?: number; n: string; colors: string; group: StapleGroup; /** Oracle ID */ o: string; /** A printing, for its picture */ id: string }

export const START_STAPLES: StapleRules = { top: 200, hide: [] };
export const STAPLE_TOPS = [100, 200, 300, 500] as const;
export const STAPLE_BINDER = "Commander staples";

export const frontName = (n: string) => n.split(" // ")[0].trim().toLowerCase();
const JOB: [string, StapleGroup][] = [["W", "Board wipes"], ["K", "Removal and counterspells"], ["R", "Ramp"], ["T", "Tutors"], ["D", "Card draw"], ["S", "Protection"]];
export const readStaples = (f: StapleFile): Staple[] => f.cards.map((l, i) => {
  const [n, colors, land, jobs, o, id] = l.split("|");
  return { rank: i + 1, n, colors, o, id, group: land ? "Lands" : JOB.find(([k]) => jobs.includes(k))?.[1] ?? "Everything else" };
});

/** Lands or mana rocks printed as a set, one for each color or pair: public/build/cycles.json, made by scripts/build_cycles.py */
export interface Cycle { /** Its key */ k: string; n: string; kind: "land" | "rock"; /** What they do */ about: string; cards: Staple[] }
export interface CycleFile { on: string; cycles: (Omit<Cycle, "cards"> & { cards: string[] })[] }
export const readCycles = (f: CycleFile): Cycle[] => f.cycles.map(c => ({ ...c, cards: c.cards.map(l => { const [n, colors, o, id] = l.split("|"); return { n, colors, o, id, group: c.kind === "land" ? "Lands" as const : "Ramp" as const }; }) }));
/** The cards of a cycle a deck in these colors can use. No colors: all of them. */
export const cycleFor = (c: Cycle, colors: string) => (colors ? c.cards.filter(s => [...s.colors].every(x => colors.includes(x))) : c.cards);

/** What counts as a staple: the most played, and the cycles that were chosen, without what was left out */
export function chosenStaples(all: Staple[], r: StapleRules, cycles: Cycle[] = []): Staple[] {
  const top = all.filter(s => s.rank !== undefined && s.rank <= r.top), seen = new Set(top.map(s => s.o)), ranked = new Map(all.map(s => [s.o, s]));
  const more = cycles.filter(c => r.cycles?.includes(c.k)).flatMap(c => c.cards).filter(s => !seen.has(s.o) && !!seen.add(s.o)).map(s => ranked.get(s.o) ?? s);
  return [...top, ...more].filter(s => !r.hide.includes(s.o));
}

export interface Copy { from: string; binder: string; key: string; card: CollectionCard }
export interface StapleState {
  s: Staple;
  /** in: in the staples binder. free: in another binder. deck: only in decks. none: not owned. */
  at: "in" | "free" | "deck" | "none";
  /** Copies owned */
  q: number;
  /** Where they are, most copies first, the staples binder before any */
  where: { binder: string; q: number }[];
  /** The copy to put in the binder */
  pull?: Copy;
}

/** Which staples are owned, and which copy to put in the binder: one not filed yet, else a plain one, else from where there are most. Proxies don't count. */
export function stapleStates(staples: Staple[], binders: CollectionBinder[], rules: PutAwayRules, home: CollectionBinder | undefined): StapleState[] {
  const trade = tradeBinder(binders, rules)?.id, names = new Set(staples.map(s => frontName(s.n)));
  const copies = new Map<string, { b: CollectionBinder; c: CollectionCard }[]>();
  for (const b of binders) if (!isList(b)) for (const c of addTo(b.cards, [])) {
    const n = frontName(c.n);
    if (!c.proxy && names.has(n)) copies.set(n, [...(copies.get(n) ?? []), { b, c }]);
  }
  return staples.map(s => {
    const mine = copies.get(frontName(s.n)) ?? [], count = new Map<CollectionBinder, number>();
    for (const { b, c } of mine) count.set(b, (count.get(b) ?? 0) + c.q);
    const where = [...count].sort((x, y) => Number(y[0].id === home?.id) - Number(x[0].id === home?.id) || y[1] - x[1]).map(([b, q]) => ({ binder: b.binder, q }));
    const q = where.reduce((n, w) => n + w.q, 0);
    if (mine.some(m => m.b.id === home?.id)) return { s, at: "in", q, where };
    const plain = (c: CollectionCard) => Number(!!(c.f || c.signed || c.altered || c.misprint));
    const pull = mine.filter(m => m.b.kind !== "deck" && m.b.id !== trade).sort((x, y) => Number(isPile(y.b)) - Number(isPile(x.b)) || plain(x.c) - plain(y.c) || count.get(y.b)! - count.get(x.b)!)[0];
    return { s, q, where, at: pull ? "free" : q ? "deck" : "none", ...(pull && { pull: { from: pull.b.id, binder: pull.b.binder, key: rowKey(pull.c), card: pull.c } }) };
  });
}

/** Put one copy of each in the staples binder, making it if it isn't there */
export function gatherOps(copies: Copy[], binders: CollectionBinder[], home: CollectionBinder | undefined): CollectionOp[] {
  const id = home?.id ?? newBinderId(STAPLE_BINDER, binders.map(b => b.id)), picks: CardPick[] = copies.map(c => ({ from: c.from, key: c.key, q: 1 }));
  return [...(home ? [] : [{ op: "create" as const, id, name: STAPLE_BINDER }]), { op: "move", to: id, picks }];
}
