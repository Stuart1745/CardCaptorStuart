// "What can I build?": what the owner's cards could make. The facts about every card come from
// public/build (scripts/build_deck_ideas.py), and nothing here is a rule of the game: which cards suit a
// commander is a guess from what the cards say.

import { gateFor, hasTheme, heavy, leanOf, plural, themeLabel, themeLeader, withThemes, type Aim } from "./aim";
import { addTo, isList, type CollectionBinder, type CollectionCard } from "./collection";
import { cardKey as front } from "./cardName";
import { isBasic } from "./deckCopies";
import { isGameChanger } from "./gameChangers";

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
export interface Fact { name: string; colors: string; kind: string; mv: number; /** 0 to 1: how much it is played in Commander */ played: number; does: string; types: Set<string> | "every" }
export interface Leader { name: string; wants: string; types: string[]; /** How telling each want is, by letter or type number */ weight: Map<string, number> }
export interface Facts { kinds: Record<string, string>; types: string[]; /** Every card */ names: string[]; card(name: string): Fact | undefined; leaders: Leader[]; leader(name: string): Leader | undefined; /** How telling a kind or a creature type is */ weigh(k: string): number }

export function readFacts(f: CardsFile): Facts {
  // A want few cards meet (Goblins) says more about a deck than one that thousands do (artifacts)
  const met = new Map<string, number>();
  for (const l of f.cards) { const [, , , , , does, types] = l.split("|"); for (const k of [...does, ...(types ? types.split(",") : [])]) met.set(k, (met.get(k) ?? 0) + 1); }
  const weigh = (k: string) => Math.log(f.cards.length / (met.get(k) ?? 1)) / 3;
  const lines = new Map(f.cards.map(l => [front(l.slice(0, l.indexOf("|"))), l])), read = new Map<string, Fact>();
  const leaders = f.commanders.map((l): Leader => { const [name, wants, t] = l.split("|"), types = t ? t.split(",") : []; return { name, wants, types, weight: new Map([...wants, ...types].map(k => [k, weigh(k)])) }; }), led = new Map(leaders.map(l => [front(l.name), l]));
  return {
    leaders, leader: name => led.get(front(name)),
    weigh, kinds: f.kinds, types: f.types, names: f.cards.map(l => l.slice(0, l.indexOf("|"))),
    // A line is taken apart the first time it is asked for: most never are
    card(name) {
      const k = front(name), done = read.get(k), l = done ? undefined : lines.get(k);
      if (!l) return done;
      const [n, colors, kind, mv, played, does, types] = l.split("|");
      const fact: Fact = { name: n, colors, kind, mv: Number(mv), played: Number(played) / 33, does, types: types === "*" ? "every" : new Set(types ? types.split(",") : []) };
      read.set(k, fact);
      return fact;
    },
  };
}

export interface Reason { label: string; cards: number }
export interface Idea { name: string; colors: string; /** Left out for a commander that isn't owned */ copy?: CollectionCard; reasons: Reason[]; /** Owned cards that go with it, not counting lands */ fits: number; score: number }
const SPELLS = 62, LANDS = 37;
const inColors = (c: string, of: string) => [...c].every(x => of.includes(x));

/** Which of a commander's wants a card meets, or none. */
export function meets(l: Leader, f: Fact): { kinds: string[]; types: string[] } {
  const types = l.types.filter(t => f.types === "every" || f.types.has(t));
  return { kinds: [...l.wants].filter(k => f.does.includes(k)), types };
}
/** How well a card suits the deck: the most telling want it meets, a little for others, how much it is played, and very expensive cards lose a bit. */
function suits(l: Leader, f: Fact, lean = leanOf()): number {
  const m = meets(l, f), w = [...m.kinds, ...m.types.slice(0, 1)].map(k => l.weight.get(k)!), top = Math.max(0, ...w);
  return lean.fit * Math.min(1.8, top + 0.25 * (w.reduce((n, x) => n + x, 0) - top)) + lean.played * f.played - heavy(f, lean);
}
export { plural };

/** The commanders the owner has, with how many of their cards go with each. The best supported come first; with themes, those that ask for the most of them. */
export function commanderIdeas(facts: Facts, pool: Map<string, Mine>, themes?: string[]): Idea[] {
  const mine = spellsOf(facts, pool), t = themeLeader(themes, facts), keys = [...t?.weight.keys() ?? []], asks = new Map<Idea, number>();
  return facts.leaders.flatMap(l => {
    const own = pool.get(front(l.name)), idea = own && (t || l.wants || l.types.length) ? ideaFor(withThemes(l, t), facts, mine) : null;
    if (!idea) return [];
    const i = { ...idea, copy: own!.copy };
    asks.set(i, keys.filter(k => l.weight.has(k)).length);
    return [i];
  }).sort((a, b) => asks.get(b)! - asks.get(a)! || b.score - a.score);
}
const spellsOf = (facts: Facts, pool: Map<string, Mine>) => [...pool.values()].flatMap(m => { const f = facts.card(m.name); return f && !f.kind.match(/[LB]/) ? [f] : []; });

/** Every commander there is, the most played first, with what each asks for. Counting the cards that fit takes a while for so many: `ideasFor` does it for the ones on screen. */
export interface AnyLeader { name: string; colors: string; asks: string[] }
export function allLeaders(facts: Facts): AnyLeader[] {
  return facts.leaders.flatMap(l => { const f = facts.card(l.name); return f ? [{ name: f.name, colors: f.colors, asks: [...[...l.wants].map(k => facts.kinds[k]), ...l.types.map(t => plural(facts.types[Number(t)]))], played: f.played }] : []; })
    .sort((a, b) => b.played - a.played || a.name.localeCompare(b.name));
}
export function ideasFor(names: string[], facts: Facts, pool: Map<string, Mine>): Idea[] {
  const mine = spellsOf(facts, pool), want = new Set(names.map(front)), found = new Map(facts.leaders.filter(l => want.has(front(l.name))).map(l => [front(l.name), l]));
  return names.flatMap(n => { const l = found.get(front(n)), idea = l && ideaFor(l, facts, mine), own = pool.get(front(n)); return idea ? [{ ...idea, ...(own && { copy: own.copy }) }] : []; });
}

function ideaFor(l: Leader, facts: Facts, mine: Fact[]): Idea | null {
    const me = facts.card(l.name);
    if (!me) return null;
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
    return { name: me.name, colors: me.colors, reasons: [...count].map(([label, cards]) => ({ label, cards })).sort((a, b) => b.cards - a.cards), fits: scores.length, score };
}

export interface DraftCard { name: string; qty: number; group: string; copy?: CollectionCard; /** How good it is at what it is there for */ score?: number; /** To buy, at this price */ buy?: number; /** The theme it is there for */ theme?: string }
/** The colors a land is for, by front name: Polluted Delta has no color identity, but is no use in a red deck. From the land cycles. */
export type LandColors = ReadonlyMap<string, string>;
export const landColors = (cycles: { kind: string; cards: { n: string; colors: string }[] }[]): LandColors => new Map(cycles.filter(c => c.kind === "land").flatMap(c => c.cards.map(s => [front(s.n), s.colors] as const)));
export const usable = (f: Fact, me: Fact, lands: LandColors) => inColors(f.colors, me.colors) && inColors(lands.get(front(f.name)) ?? "", me.colors);
export const DRAFT_GROUPS = ["Fits the commander", "Ramp", "Card draw", "Removal", "Board wipes", "Good in these colors", "Lands"] as const;
const JOBS: [letter: string, group: string, cards: number][] = [["R", "Ramp", 10], ["D", "Card draw", 10], ["K", "Removal", 8], ["W", "Board wipes", 3]];
const BASIC: Record<string, string> = { W: "Plains", U: "Island", B: "Swamp", R: "Mountain", G: "Forest" };
/** Lands that make more than one color, or find a basic, worth playing by number of colors; and others, for what they do */
const COLOR_LANDS = [0, 0, 12, 18, 25, 28], OTHER_LANDS = 4;

/** A first draft of 99 cards for a commander, from owned cards only (basic lands are taken as owned), towards its themes and within its bracket. Fewer when there aren't enough. */
export function draftFor(name: string, facts: Facts, pool: Map<string, Mine>, lands: LandColors = new Map(), aim: Aim = {}): DraftCard[] {
  const asks = facts.leader(name), me = facts.card(name), themes = themeLeader(aim.themes, facts), lean = leanOf(aim.bracket), gate = gateFor(aim.bracket, [name]);
  if (!asks || !me) return [];
  const l = withThemes(asks, themes), own = (aim.themes ?? []).map(t => ({ t, label: themeLabel(t, facts) }));
  const all = [...pool.values()].flatMap(m => { const f = facts.card(m.name); return f && f !== me && f.kind !== "B" && usable(f, me, lands) ? [{ f, m, s: suits(l, f, lean) }] : []; }).sort((a, b) => b.s - a.s || a.f.name.localeCompare(b.f.name));
  const out: DraftCard[] = [], used = new Set<Fact>(), spells = all.filter(x => x.f.kind !== "L");
  const pick = (from: typeof all, group: string, most: number, score = (x: (typeof all)[number]) => x.s) => {
    for (const x of from) { const { f, m } = x; if (most <= 0) break; if (used.has(f) || !gate.ok(f)) continue; used.add(f); gate.take(f.name); most--; const t = own.find(o => hasTheme(f, o.t, facts)); out.push({ name: f.name, qty: 1, group, copy: m.copy, score: score(x), ...(t && { theme: t.label }) }); }
  };
  // For ramp, draw and removal, being good at it matters more than fitting the theme
  for (const [letter, group, n] of JOBS) pick(spells.filter(x => x.f.does.includes(letter)).sort((a, b) => job(b, lean) - job(a, lean)), group, n, x => job(x, lean));
  const fits = (f: Fact) => { const m = meets(l, f); return m.kinds.length > 0 || m.types.length > 0; };
  pick(spells.filter(x => fits(x.f)), "Fits the commander", SPELLS - out.length);
  pick(spells, "Good in these colors", SPELLS - out.length);
  const pips = new Map<string, number>();
  for (const f of used) for (const c of f.colors) pips.set(c, (pips.get(c) ?? 0) + 1);
  const before = out.length;
  const land = all.filter(x => x.f.kind === "L").sort((a, b) => b.f.played - a.f.played);
  pick(land.filter(x => x.f.does.includes("P")), "Lands", COLOR_LANDS[me.colors.length], x => x.f.played);
  pick(land.filter(x => !x.f.does.includes("P") && x.f.played > 0.25), "Lands", OTHER_LANDS);
  let left = LANDS - (out.length - before);
  const colors = me.colors ? [...me.colors] : ["C"], sum = colors.reduce((n, c) => n + Math.max(1, pips.get(c) ?? 0), 0);
  colors.forEach((c, i) => {
    const qty = i === colors.length - 1 ? left : Math.min(left, Math.round(((LANDS - (out.length - before)) * Math.max(1, pips.get(c) ?? 0)) / sum));
    left -= qty;
    if (qty) out.push({ name: BASIC[c] ?? "Wastes", qty, group: "Lands" });
  });
  return out;
}

// --- What to buy for it ---

/** For ramp, draw and removal, being good at it matters more than fitting the theme */
const job = (x: { s: number; f: Fact }, lean = leanOf()) => 0.3 * x.s + 1.5 * x.f.played - heavy(x.f, lean);
const THEME = "theme", BASIC_SCORE = 0.15, SHORT = 0.5, WORTH = 0.3;
export interface Candidate { name: string; group: string; slot: string; score: number; fixes?: boolean }

/** Cards that aren't owned and could make the deck better: the best at each job, for the commander, and lands for its colors */
export function candidatesFor(name: string, facts: Facts, pool: Map<string, Mine>, names: Iterable<string>, lands: LandColors, gameChangers = false): Candidate[] {
  const l = facts.leaders.find(x => front(x.name) === front(name)), me = facts.card(name);
  if (!l || !me) return [];
  const all: { f: Fact; s: number }[] = [];
  // Hardly anyone plays the rest, and a guess from what a card says isn't enough to spend money on
  for (const n of names) { const f = facts.card(n); if (f && f !== me && f.kind !== "B" && f.played >= 0.2 && !pool.has(front(f.name)) && usable(f, me, lands) && (gameChangers || !isGameChanger(f.name))) all.push({ f, s: suits(l, f) }); }
  const spells = all.filter(x => x.f.kind !== "L"), best = (from: typeof all, by: (x: (typeof all)[number]) => number, n: number) => from.map(x => ({ x, v: by(x) })).sort((a, b) => b.v - a.v || a.x.f.name.localeCompare(b.x.f.name)).slice(0, n);
  return [
    ...JOBS.flatMap(([letter, group]) => best(spells.filter(x => x.f.does.includes(letter)), job, 14).map(({ x, v }) => ({ name: x.f.name, group, slot: group, score: v }))),
    ...best(spells.filter(x => { const m = meets(l, x.f); return m.kinds.length > 0 || m.types.length > 0; }), x => x.s, 50).map(({ x, v }) => ({ name: x.f.name, group: "Fits the commander", slot: THEME, score: v })),
    ...(me.colors.length > 1 ? best(all.filter(x => x.f.kind === "L" && x.f.does.includes("P") && lands.has(front(x.f.name))), x => x.f.played, 20).map(({ x, v }) => ({ name: x.f.name, group: "Lands", slot: "Lands", score: v, fixes: true })) : []),
  ];
}

/** The group of cards that go with the themes picked for the deck */
export const THEMED = "Fits your themes";
/** A card worth a look for a deck, owned or not */
export interface Suggestion { name: string; group: string; score: number; /** What about the commander it goes with */ why: string[]; played: number }
/** Cards for a deck with these commanders, by what they are there for, without what is in it. Each group has the best first. What the deck's bracket has no room for is left out. */
export function suggestionsFor(commanders: string[], facts: Facts, inDeck: ReadonlySet<string>, lands: LandColors, aim: Aim = {}, most = 60): Suggestion[] {
  const themes = themeLeader(aim.themes, facts), lean = leanOf(aim.bracket), gate = gateFor(aim.bracket, [...commanders, ...inDeck]), led = commanders.flatMap(n => facts.leader(n) ?? []);
  const ls = themes && !led.length ? [themes] : led.map(l => withThemes(l, themes)), us = commanders.flatMap(n => facts.card(n) ?? []);
  if (!us.length) return [];
  const colors = [...new Set(us.flatMap(f => [...f.colors]))].join(""), me: Fact = { ...us[0], colors };
  const all: { f: Fact; s: number; why: string[]; on: boolean }[] = [], wanted = aim.themes ?? [];
  for (const n of facts.names) {
    const f = facts.card(n);
    if (!f || f.kind === "B" || f.played < 0.15 || inDeck.has(front(f.name)) || us.includes(f) || !usable(f, me, lands) || !gate.ok(f)) continue;
    const why = new Set(wanted.filter(t => hasTheme(f, t, facts)).map(t => themeLabel(t, facts))), on = why.size > 0;
    for (const l of ls) { const m = meets(l, f); for (const k of m.kinds) why.add(facts.kinds[k]); for (const t of m.types) why.add(plural(facts.types[Number(t)])); }
    all.push({ f, s: ls.length ? Math.max(...ls.map(l => suits(l, f, lean))) : f.played - heavy(f, lean), why: [...why], on });
  }
  const out: Suggestion[] = [], spells = all.filter(x => x.f.kind !== "L");
  const best = (from: typeof all, group: string, by: (x: (typeof all)[number]) => number) => { for (const { x, v } of from.map(x => ({ x, v: by(x) })).sort((a, b) => b.v - a.v || a.x.f.name.localeCompare(b.x.f.name)).slice(0, most)) out.push({ name: x.f.name, group, score: v, why: x.why, played: x.f.played }); };
  if (themes) best(spells.filter(x => x.on), THEMED, x => x.s);
  best(spells.filter(x => x.why.length && !x.on), "Fits the commander", x => x.s);
  // Without a bracket to aim for, they are among the rest
  if (aim.bracket) best(all.filter(x => isGameChanger(x.f.name)), "Game Changers", x => x.f.played + 0.3 * x.s);
  for (const [letter, group] of JOBS) best(spells.filter(x => x.f.does.includes(letter)), group, x => job(x, lean));
  best(spells, "Good in these colors", x => x.f.played);
  best(all.filter(x => x.f.kind === "L"), "Lands", x => x.f.played);
  return out;
}

export interface Swap { card: Candidate; price: number; /** What it takes the place of; nothing when the draft was short */ out?: string }
/**
 * What to buy with a budget, and what each card takes the place of. Each step takes the card that adds the
 * most for its price, so a little money goes to cheap cards that help a lot. With no limit, price doesn't count.
 */
export function buysFor(draft: DraftCard[], candidates: Candidate[], price: (name: string) => number | undefined, budget: number, colors: number): Swap[] {
  const deck = draft.map(c => ({ ...c, slot: c.group === "Fits the commander" || c.group === "Good in these colors" ? THEME : c.group, fixes: c.group === "Lands" && !!c.copy && !isBasic(c.name) })), out: Swap[] = [], taken = new Set<string>();
  const low = (l: typeof deck) => l.reduce<(typeof deck)[number] | undefined>((a, b) => (!a || (b.score ?? 0) < (a.score ?? 0) ? b : a), undefined);
  let left = budget;
  for (;;) {
    const spells = deck.filter(c => c.slot !== "Lands"), full = spells.length >= SPELLS, theme = low(spells.filter(c => c.slot === THEME));
    // What a new card for each part of the deck would take the place of, and how good that is
    const place = new Map<string, { out?: (typeof deck)[number]; bar: number }>();
    for (const slot of [THEME, ...JOBS.map(j => j[1])]) {
      const need = JOBS.find(j => j[1] === slot)?.[2] ?? 0, here = spells.filter(c => c.slot === slot), short = here.length < need;
      const gone = !full ? undefined : short ? theme : low(here);
      if (gone || !full) place.set(slot, { out: gone, bar: (gone?.score ?? 0) - (short ? SHORT : 0) });
    }
    const fixing = deck.filter(c => c.fixes), basic = deck.filter(c => c.slot === "Lands" && isBasic(c.name) && c.qty > 1).sort((a, b) => b.qty - a.qty)[0];
    const land = fixing.length < COLOR_LANDS[colors] && basic ? basic : low(fixing);
    if (land) place.set("Lands", { out: land, bar: land === basic ? BASIC_SCORE : land.score ?? 0 });
    let best: { c: Candidate; p: number; v: number; out?: (typeof deck)[number] } | undefined;
    for (const c of candidates) {
      const p = price(c.name), at = place.get(c.slot);
      if (p === undefined || p > left || !at || taken.has(c.name)) continue;
      const gain = c.score - at.bar;
      if (gain < WORTH) continue;
      const v = budget === Infinity ? gain : gain / (p + 1);
      if (!best || v > best.v) best = { c, p, v, out: at.out };
    }
    if (!best) return out;
    const { c, p, out: gone } = best;
    taken.add(c.name); left -= p;
    if (gone) { if (gone.qty > 1) gone.qty--; else deck.splice(deck.indexOf(gone), 1); }
    deck.push({ name: c.name, qty: 1, group: c.group, slot: c.slot, score: c.score, fixes: !!c.fixes });
    out.push({ card: c, price: p, ...(gone && { out: gone.name }) });
  }
}

/** The draft with those cards in it */
export function withBuys(draft: DraftCard[], swaps: Swap[]): DraftCard[] {
  const deck = draft.map(c => ({ ...c }));
  for (const { card, price, out } of swaps) {
    const gone = out === undefined ? undefined : deck.find(c => c.name === out);
    if (gone) { if (gone.qty > 1) gone.qty--; else deck.splice(deck.indexOf(gone), 1); }
    deck.push({ name: card.name, qty: 1, group: card.group, score: card.score, buy: price });
  }
  return deck;
}

/** The draft as a decklist this site and others read, with the owner's own printings and what each card is for. */
export function draftText(commander: Idea, cards: DraftCard[]): string {
  const line = (name: string, qty: number, copy?: CollectionCard, tag?: string) => `${qty} ${name}${copy ? ` (${copy.s.toUpperCase()}) ${copy.cn}${copy.f ? (copy.f === "etched" ? " *E*" : " *F*") : ""}` : ""}${tag && tag !== "Lands" && tag !== "Good in these colors" ? ` #${tag}` : ""}`;
  return ["Commander", line(commander.name, 1, commander.copy), "", "Deck", ...cards.map(c => line(c.name, c.qty, c.copy, c.group === "Fits the commander" ? c.theme ?? commander.reasons[0]?.label : c.group))].join("\n");
}
