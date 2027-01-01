// What the owner is building a deck towards: themes, and a Commander bracket. It decides which cards the
// builder suggests and drafts, and what it says is over the line. The bracket limits are Wizards' of
// December 14, 2026, as `bracketFloor` in lib/decks.ts has them. No network and no database here.

import { bracketFloor, gameChangersIn, type BracketEstimate, type DeckCardEntry } from "./decks";
import type { Fact, Facts, Leader } from "./deckIdeas";
import { gameChangerCategory, isGameChanger } from "./gameChangers";

export interface Aim {
  /** A kind's letter ("t" for tokens, KINDS in scripts/build_deck_ideas.py), or a creature type by name. The most important one first. */
  themes?: string[];
  /** 1 to 5; any when it is left out */
  bracket?: number;
}
export const MOST_THEMES = 4;

// --- The bracket ---

const ANY = Infinity;
/** What a bracket allows. Two-card combos and more than one extra turn are for 4 and up, mass land denial for 5. */
export const LIMITS: Record<number, { changers: number; fast: number }> = { 1: { changers: 0, fast: 0 }, 2: { changers: 0, fast: 0 }, 3: { changers: 3, fast: 0 }, 4: { changers: 6, fast: 3 }, 5: { changers: ANY, fast: ANY } };
const isFast = (name: string) => gameChangerCategory(name) === "Permanent Fast Mana";

/** Keeps a deck within a bracket while cards are picked for it. `names`: what is in it already. */
export function gateFor(bracket: number | undefined, names: Iterable<string> = []) {
  const most = bracket ? LIMITS[bracket] : undefined;
  let changers = 0, fast = 0;
  const take = (name: string) => { if (isGameChanger(name)) { changers++; if (isFast(name)) fast++; } }, drop = (name: string) => { if (isGameChanger(name)) { changers--; if (isFast(name)) fast--; } };
  for (const n of names) take(n);
  return {
    /** Whether a card may go in. "X" and "N" are the facts' letters for an extra turn and mass land denial. */
    ok: (f: Pick<Fact, "name" | "does">) => !most || !((bracket! < 4 && f.does.includes("X")) || (bracket! < 5 && f.does.includes("N")) || (isGameChanger(f.name) && (changers >= most.changers || (isFast(f.name) && fast >= most.fast)))),
    take, drop,
  };
}

/** How much going with the deck, being played a lot, and costing little count. In 1 and 2 the theme comes first; in 4 and 5 strong and cheap cards do. */
export interface Lean { fit: number; played: number; /** Mana value from which a card loses a little for each more */ from: number; each: number }
const EVEN: Lean = { fit: 1, played: 1, from: 5, each: 0.05 };
const LEANS: Record<number, Lean> = { 1: { ...EVEN, fit: 1.3, played: 0.6 }, 2: { ...EVEN, fit: 1.1, played: 0.8 }, 4: { fit: 1, played: 1.2, from: 4, each: 0.06 }, 5: { fit: 0.8, played: 1.4, from: 3, each: 0.08 } };
export const leanOf = (bracket?: number): Lean => LEANS[bracket ?? 3] ?? EVEN;
export const heavy = (f: Pick<Fact, "mv">, l: Lean = EVEN) => l.each * Math.max(0, f.mv - l.from);

export interface Over { title: string; cards: string[]; /** How many of them have to go */ least: number }
type Signals = Pick<BracketEstimate, "combos" | "extraTurns" | "massLandDenial">;
/** Where a deck's cards put it, and what is more than its bracket allows. Without `est`, combos, extra turns and land denial aren't known. */
export function aimCheck(cards: DeckCardEntry[], bracket: number, est?: Signals | null): { is: number; over: Over[] } {
  const changers = gameChangersIn(cards), fast = changers.filter(isFast), most = LIMITS[bracket], over: Over[] = [], n = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;
  const up = (k: number) => (k ? `up to ${k}` : "none");
  if (changers.length > most.changers) over.push({ title: `${n(changers.length, "Game Changer")}, Bracket ${bracket} allows ${up(most.changers)}`, cards: changers, least: changers.length - most.changers });
  if (fast.length > most.fast && (most.changers || changers.length <= most.changers)) over.push({ title: `Fast mana among the Game Changers, Bracket ${bracket} allows ${up(most.fast)}`, cards: fast, least: fast.length - most.fast });
  if (bracket < 4) {
    for (const c of est?.combos ?? []) if (c.twoCard) over.push({ title: "A two-card combo", cards: c.cards, least: 1 });
    if ((est?.extraTurns.length ?? 0) > 1) over.push({ title: `${n(est!.extraTurns.length, "extra-turn card")}, Bracket ${bracket} allows one`, cards: est!.extraTurns, least: est!.extraTurns.length - 1 });
  }
  if (bracket < 5 && est?.massLandDenial.length) over.push({ title: "Mass land denial", cards: est.massLandDenial, least: est.massLandDenial.length });
  return { is: bracketFloor(changers, est ?? undefined), over };
}

// --- The themes ---

export const plural = (type: string) => ({ Elf: "Elves", Dwarf: "Dwarves", Wolf: "Wolves", Werewolf: "Werewolves", Mouse: "Mice", Ally: "Allies", Mercenary: "Mercenaries", Harpy: "Harpies", Hero: "Heroes", Ox: "Oxen", Fox: "Foxes", Sphinx: "Sphinxes", Phoenix: "Phoenixes", Octopus: "Octopuses" } as Record<string, string>)[type] ?? `${type}s`;
/** The facts call a creature type by its place in their list, which changes when a set brings a new one: a deck keeps its name. */
const keyOf = (theme: string, facts: Facts): string | null => { if (facts.kinds[theme]) return theme; const i = facts.types.indexOf(theme); return i < 0 ? null : String(i); };
const themeOf = (key: string, facts: Facts) => (facts.kinds[key] ? key : facts.types[Number(key)]);
export const themeLabel = (theme: string, facts: Facts) => facts.kinds[theme] ?? plural(theme);
/** As part of a sentence: "goblins" isn't how players write it, "tokens" is */
export const themeWord = (theme: string, facts: Facts) => { const k = facts.kinds[theme]; return !k ? plural(theme) : k.includes("Aura") ? k : k[0].toLowerCase() + k.slice(1); };

/** The themes as something cards can be held against, like a commander's wants. Null without any. */
export function themeLeader(themes: string[] | undefined, facts: Facts): Leader | null {
  const keys = (themes ?? []).flatMap(t => keyOf(t, facts) ?? []);
  if (!keys.length) return null;
  // Picked on purpose, so a common one like artifacts counts for no less than a rare one commanders ask for
  return { name: "", wants: keys.filter(k => facts.kinds[k]).join(""), types: keys.filter(k => !facts.kinds[k]), weight: new Map(keys.map(k => [k, Math.max(0.85, facts.weigh(k))])) };
}
/** A commander with the deck's themes put first. What it asks for itself then counts for half. */
export function withThemes(l: Leader, t: Leader | null): Leader {
  if (!t) return l;
  return { name: l.name, wants: t.wants + [...l.wants].filter(k => !t.wants.includes(k)).join(""), types: [...t.types, ...l.types.filter(k => !t.types.includes(k))], weight: new Map([...[...l.weight].map(([k, w]) => [k, w / 2] as const), ...t.weight]) };
}
/** Whether a card goes with a theme */
export const hasTheme = (f: Fact, theme: string, facts: Facts) => { const k = keyOf(theme, facts); return k !== null && (facts.kinds[k] ? f.does.includes(k) : f.types === "every" || f.types.has(k)); };

/** What a commander asks for, as themes */
export const asksOf = (names: string[], facts: Facts): string[] => [...new Set(names.flatMap(n => { const l = facts.leader(n); return l ? [...l.types, ...l.wants] : []; }).map(k => themeOf(k, facts)))];
/** What a deck's own cards are about, the most telling first: far more often there than among all cards */
export function deckThemes(names: string[], facts: Facts): { theme: string; cards: number }[] {
  const n = new Map<string, number>(), add = (k: string) => n.set(k, (n.get(k) ?? 0) + 1);
  for (const name of names) { const f = facts.card(name); if (!f || /[LB]/.test(f.kind)) continue; for (const k of f.does) if (facts.kinds[k]) add(k); if (f.types !== "every") for (const t of f.types) add(t); }
  return [...n].filter(([k, c]) => (facts.kinds[k] ? c >= 14 && facts.weigh(k) > 0.6 : c >= 9 && facts.weigh(k) > 0.8)).map(([k, cards]) => ({ theme: themeOf(k, facts), cards, by: cards * facts.weigh(k) })).sort((a, b) => b.by - a.by).map(({ theme, cards }) => ({ theme, cards }));
}
