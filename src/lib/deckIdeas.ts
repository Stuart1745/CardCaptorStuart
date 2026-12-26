// "What can I build?": what the owner's cards could make. The facts about every card come from
// public/build (scripts/build_deck_ideas.py), and nothing here is a rule of the game: which cards suit a
// commander is a guess from what the cards say.

import { addTo, isList, type CollectionBinder, type CollectionCard } from "./collection";
import { isBasic } from "./deckCopies";

const front = (name: string) => name.split(" // ")[0].trim().toLowerCase();

// --- What is owned ---

export interface Mine { name: string; q: number; /** The copy a deck would use: the cheapest finish isn't looked at, a normal one comes first */ copy: CollectionCard }
/** The owned cards by front name. Cards in other decks are left out unless `otherDecks`. */
export function poolOf(binders: CollectionBinder[], otherDecks: boolean): Map<string, Mine> {
  const pool = new Map<string, Mine>();
  for (const b of binders) {
    if (isList(b) || (b.kind === "deck" && !otherDecks)) continue;
    for (const c of addTo(b.cards, [])) {
      if (c.proxy) continue;
      const k = front(c.n), had = pool.get(k);
      pool.set(k, { name: c.n, q: (had?.q ?? 0) + c.q, copy: had && !(had.copy.f && !c.f) ? had.copy : c });
    }
  }
  return pool;
}

// --- Precons ---

export interface PreconFile { names: string[]; decks: { f: string; n: string; s: string; d: string; c: number[]; i?: string; l: string }[] }
export interface Short { name: string; qty: number }
export interface PreconMatch { id: string; name: string; set: string; date: string; commanders: string[]; image?: string; have: number; total: number; missing: Short[] }

/** How much of each precon is owned. Basic lands always count as owned. The closest come first. */
export function matchPrecons(file: PreconFile, pool: Map<string, Mine>): PreconMatch[] {
  return file.decks.map(d => {
    const cards = new Map<number, number>();
    for (const [i, q] of [...d.c.map(i => [i, 1]), ...d.l.split(" ").map(x => x.split("x").map(Number))]) cards.set(i, (cards.get(i) ?? 0) + (q ?? 1));
    const missing: Short[] = [];
    let total = 0;
    for (const [i, qty] of cards) {
      const name = file.names[i], short = isBasic(name) ? 0 : Math.max(0, qty - (pool.get(front(name))?.q ?? 0));
      total += qty;
      if (short) missing.push({ name, qty: short });
    }
    return { id: d.f, name: d.n, set: d.s, date: d.d, commanders: d.c.map(i => file.names[i]), image: d.i, total, have: total - missing.reduce((n, m) => n + m.qty, 0), missing };
  }).sort((a, b) => b.have - a.have || b.date.localeCompare(a.date));
}

// --- Commanders ---

export interface CardsFile { kinds: Record<string, string>; types: string[]; cards: string[]; commanders: string[] }
interface Fact { name: string; colors: string; kind: string; mv: number; /** 0 to 1: how much it is played in Commander */ played: number; does: string; types: Set<string> | "every" }
interface Leader { name: string; wants: string; types: string[]; /** How telling each want is, by letter or type number */ weight: Map<string, number> }
export interface Facts { kinds: Record<string, string>; types: string[]; card(name: string): Fact | undefined; leaders: Leader[] }

export function readFacts(f: CardsFile): Facts {
  // A want few cards meet (Goblins) says more about a deck than one that thousands do (artifacts)
  const met = new Map<string, number>();
  for (const l of f.cards) { const [, , , , , does, types] = l.split("|"); for (const k of [...does, ...(types ? types.split(",") : [])]) met.set(k, (met.get(k) ?? 0) + 1); }
  const weigh = (k: string) => Math.log(f.cards.length / (met.get(k) ?? 1)) / 3;
  const lines = new Map(f.cards.map(l => [front(l.slice(0, l.indexOf("|"))), l])), read = new Map<string, Fact>();
  return {
    kinds: f.kinds, types: f.types,
    // A line is taken apart the first time it is asked for: most never are
    card(name) {
      const k = front(name), done = read.get(k), l = done ? undefined : lines.get(k);
      if (!l) return done;
      const [n, colors, kind, mv, played, does, types] = l.split("|");
      const fact: Fact = { name: n, colors, kind, mv: Number(mv), played: Number(played) / 33, does, types: types === "*" ? "every" : new Set(types ? types.split(",") : []) };
      read.set(k, fact);
      return fact;
    },
    leaders: f.commanders.map(l => { const [name, wants, t] = l.split("|"), types = t ? t.split(",") : []; return { name, wants, types, weight: new Map([...wants, ...types].map(k => [k, weigh(k)])) }; }),
  };
}

export interface Reason { label: string; cards: number }
export interface Idea { name: string; colors: string; copy: CollectionCard; reasons: Reason[]; /** Owned cards that go with it, not counting lands */ fits: number; score: number }
const SPELLS = 62, LANDS = 37;
const inColors = (c: string, of: string) => [...c].every(x => of.includes(x));

/** Which of a commander's wants a card meets, or none. */
function meets(l: Leader, f: Fact): { kinds: string[]; types: string[] } {
  const types = l.types.filter(t => f.types === "every" || f.types.has(t));
  return { kinds: [...l.wants].filter(k => f.does.includes(k)), types };
}
const heavy = (f: Fact) => 0.05 * Math.max(0, f.mv - 5);
/** How well a card suits the deck: the most telling want it meets, a little for others, how much it is played, and very expensive cards lose a bit. */
function suits(l: Leader, f: Fact): number {
  const m = meets(l, f), w = [...m.kinds, ...m.types.slice(0, 1)].map(k => l.weight.get(k)!), top = Math.max(0, ...w);
  return Math.min(1.8, top + 0.25 * (w.reduce((n, x) => n + x, 0) - top)) + f.played - heavy(f);
}
const plural = (type: string) => ({ Elf: "Elves", Dwarf: "Dwarves", Wolf: "Wolves", Werewolf: "Werewolves", Mouse: "Mice", Ally: "Allies", Mercenary: "Mercenaries", Harpy: "Harpies", Hero: "Heroes", Ox: "Oxen", Fox: "Foxes", Sphinx: "Sphinxes", Phoenix: "Phoenixes", Octopus: "Octopuses" } as Record<string, string>)[type] ?? `${type}s`;

/** The commanders the owner has, with how many of their cards go with each. The best supported come first. */
export function commanderIdeas(facts: Facts, pool: Map<string, Mine>): Idea[] {
  const mine = [...pool.values()].flatMap(m => { const f = facts.card(m.name); return f && !f.kind.match(/[LB]/) ? [f] : []; });
  return facts.leaders.flatMap(l => {
    const own = pool.get(front(l.name)), me = facts.card(l.name);
    if (!own || !me || (!l.wants && !l.types.length)) return [];
    const count = new Map<string, number>(), scores: number[] = [];
    for (const f of mine) {
      if (f === me || !inColors(f.colors, me.colors)) continue;
      const m = meets(l, f);
      if (!m.kinds.length && !m.types.length) continue;
      scores.push(suits(l, f));
      for (const k of m.kinds) count.set(facts.kinds[k], (count.get(facts.kinds[k]) ?? 0) + 1);
      for (const t of m.types) { const label = plural(facts.types[Number(t)]); count.set(label, (count.get(label) ?? 0) + 1); }
    }
    // Only as many as a deck holds count, so more colors alone don't put a commander first
    const score = scores.sort((a, b) => b - a).slice(0, SPELLS).reduce((n, s) => n + s, 0);
    return [{ name: me.name, colors: me.colors, copy: own.copy, reasons: [...count].map(([label, cards]) => ({ label, cards })).sort((a, b) => b.cards - a.cards), fits: scores.length, score }];
  }).sort((a, b) => b.score - a.score);
}

export interface DraftCard { name: string; qty: number; group: string; copy?: CollectionCard }
export const DRAFT_GROUPS = ["Fits the commander", "Ramp", "Card draw", "Removal", "Board wipes", "Good in these colors", "Lands"] as const;
const JOBS: [letter: string, group: string, cards: number][] = [["R", "Ramp", 10], ["D", "Card draw", 10], ["K", "Removal", 8], ["W", "Board wipes", 3]];
const BASIC: Record<string, string> = { W: "Plains", U: "Island", B: "Swamp", R: "Mountain", G: "Forest" };
/** Lands that make more than one color, or find a basic, worth playing by number of colors; and others, for what they do */
const COLOR_LANDS = [0, 0, 12, 18, 25, 28], OTHER_LANDS = 4;

/** A first draft of 99 cards for a commander, from owned cards only (basic lands are taken as owned). Fewer when there aren't enough. */
export function draftFor(name: string, facts: Facts, pool: Map<string, Mine>): DraftCard[] {
  const l = facts.leaders.find(x => front(x.name) === front(name)), me = facts.card(name);
  if (!l || !me) return [];
  const all = [...pool.values()].flatMap(m => { const f = facts.card(m.name); return f && f !== me && f.kind !== "B" && inColors(f.colors, me.colors) ? [{ f, m, s: suits(l, f) }] : []; }).sort((a, b) => b.s - a.s || a.f.name.localeCompare(b.f.name));
  const out: DraftCard[] = [], used = new Set<Fact>(), spells = all.filter(x => x.f.kind !== "L");
  const job = (x: (typeof all)[number]) => 0.3 * x.s + 1.5 * x.f.played - heavy(x.f);
  const pick = (from: typeof all, group: string, most: number) => {
    for (const { f, m } of from) { if (most <= 0) break; if (used.has(f)) continue; used.add(f); most--; out.push({ name: f.name, qty: 1, group, copy: m.copy }); }
  };
  // For ramp, draw and removal, being good at it matters more than fitting the theme
  for (const [letter, group, n] of JOBS) pick(spells.filter(x => x.f.does.includes(letter)).sort((a, b) => job(b) - job(a)), group, n);
  const fits = (f: Fact) => { const m = meets(l, f); return m.kinds.length > 0 || m.types.length > 0; };
  pick(spells.filter(x => fits(x.f)), "Fits the commander", SPELLS - out.length);
  pick(spells, "Good in these colors", SPELLS - out.length);
  const pips = new Map<string, number>();
  for (const f of used) for (const c of f.colors) pips.set(c, (pips.get(c) ?? 0) + 1);
  const before = out.length;
  const lands = all.filter(x => x.f.kind === "L").sort((a, b) => b.f.played - a.f.played);
  pick(lands.filter(x => x.f.does.includes("P")), "Lands", COLOR_LANDS[me.colors.length]);
  pick(lands.filter(x => !x.f.does.includes("P") && x.f.played > 0.25), "Lands", OTHER_LANDS);
  let left = LANDS - (out.length - before);
  const colors = me.colors ? [...me.colors] : ["C"], sum = colors.reduce((n, c) => n + Math.max(1, pips.get(c) ?? 0), 0);
  colors.forEach((c, i) => {
    const qty = i === colors.length - 1 ? left : Math.min(left, Math.round(((LANDS - (out.length - before)) * Math.max(1, pips.get(c) ?? 0)) / sum));
    left -= qty;
    if (qty) out.push({ name: BASIC[c] ?? "Wastes", qty, group: "Lands" });
  });
  return out;
}

/** The draft as a decklist this site and others read, with the owner's own printings and what each card is for. */
export function draftText(commander: Idea, cards: DraftCard[]): string {
  const line = (name: string, qty: number, copy?: CollectionCard, tag?: string) => `${qty} ${name}${copy ? ` (${copy.s.toUpperCase()}) ${copy.cn}${copy.f ? (copy.f === "etched" ? " *E*" : " *F*") : ""}` : ""}${tag && tag !== "Lands" && tag !== "Good in these colors" ? ` #${tag}` : ""}`;
  return ["Commander", line(commander.name, 1, commander.copy), "", "Deck", ...cards.map(c => line(c.name, c.qty, c.copy, c.group === "Fits the commander" ? commander.reasons[0]?.label : c.group))].join("\n");
}
