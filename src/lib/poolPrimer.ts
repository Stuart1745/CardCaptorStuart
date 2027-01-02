// How to play a limited deck against the others: what of it to hold back, and what to bring in against each kind
// of deck. What the others may have is in setCards.ts. No network here.

import type { BrewCard } from "./brew";
import { colorsOf, castable } from "./pools";
import { ratingOf, type Ratings } from "./poolAdvice";
import type { Slot } from "./poolMix";
import { roleOf } from "./poolSide";
import { removes, type Texts } from "./poolWhy";
import { answers, isFast, kindOf, type SetCard, type Style } from "./setCards";

const isLand = (t: string) => /\bLand\b/.test(t), front = (n: string) => n.split(" // ")[0];
/** The cards of a set that win games when nobody deals with them: its best creatures, or its rares while there are no results */
export function toBeat(set: SetCard[], r: Ratings | null, most = 25): SetCard[] {
  const l = set.filter(c => /\bCreature\b/.test(c.type)), by = (c: SetCard) => r?.cards[c.n]?.[0] ?? (r ? -9 : "RM".includes(c.r) ? 1 : -9);
  return l.filter(c => by(c) >= 1).sort((a, b) => by(b) - by(a)).slice(0, most);
}
export interface Hold { title: string; say: string; cards: BrewCard[] }
/** What to hold back, and for what. `set`: to know what these have to deal with. */
export function holdBack(deck: Slot[], ratings: Ratings | null, texts: Texts, set: SetCard[]): Hold[] {
  const mine = deck.filter(d => !isLand(d.card.type) && texts.has(d.card.printing)).sort((a, b) => a.card.cmc - b.card.cmc || a.card.name.localeCompare(b.card.name)), says = (d: Slot) => texts.get(d.card.printing)!, n = (l: Slot[]) => l.reduce((s, d) => s + d.qty, 0), cards = (l: Slot[]) => l.map(d => d.card);
  if (!mine.length) return [];
  const foes = toBeat(set, ratings), stops = (d: Slot) => (foes.length ? foes.filter(f => answers(says(d), f)).length / foes.length : 1), out: Hold[] = [];
  const sweep = mine.filter(d => kindOf(says(d)) === "sweeper"), kill = mine.filter(d => !sweep.includes(d) && removes(says(d))), strong = kill.filter(d => stops(d) >= 0.85), weak = kill.filter(d => !strong.includes(d)), counter = mine.filter(d => kindOf(says(d)) === "counter"), open = mine.filter(d => !kill.includes(d) && !counter.includes(d) && ["trick", "flash"].includes(kindOf(says(d)) ?? ""));
  const all = n(kill) + n(sweep) + n(counter);
  const theirs = foes.filter(f => strong.every(d => answers(says(d), f))).slice(0, 3);
  if (strong.length) out.push({ title: "Keep for the card that would beat you", cards: cards(strong), say: `${n(strong) === 1 ? "This deals" : "These deal"} with nearly any creature of the set. Don't spend ${n(strong) === 1 ? "it" : "them"} on something you can block${theirs.length ? `. Think of ${theirs.map(f => f.n).join("; ")}` : ""}.` });
  if (weak.length) out.push({ title: "Use early and freely", cards: cards(weak), say: `${n(weak) === 1 ? "This doesn't" : "These don't"} stop the big ones, so take out early creatures and anything that wins by staying around.` });
  if (counter.length) out.push({ title: "Keep mana open for these", cards: cards(counter), say: `Pass the turn with ${[...new Set(counter.map(d => Math.ceil(d.card.cmc)))].join(" or ")} mana open once their best cards can come down. Let the small ones through.` });
  if (open.length) out.push({ title: "Play at the last moment", cards: cards(open), say: "Attack or block first, and cast these after blocks or at the end of their turn. They then have to play around cards you may not even hold." });
  if (sweep.length) out.push({ title: "Hold creatures back with these", cards: cards(sweep), say: "With one in hand, play no more creatures than you need, so that they lose more than you do." });
  out.push({ title: "How many answers you'll have", cards: [], say: all ? `${all} in 40 cards: about ${(all / 4).toFixed(1).replace(/\.0$/, "")} by turn 4, and 1 in every ${Math.max(2, Math.round(40 / all))} cards after that.${all <= 3 ? " That is few, so keep each one for a card you can't race or block." : ""}` : "None. Block well, trade often, and win before their best card does." });
  return out;
}

const NEEDS: Partial<Record<Style, "artifacts" | "flyers" | "fast" | "slow">> = { things: "artifacts", fly: "flyers", fast: "fast", wide: "fast", big: "slow", spells: "slow", grow: "slow" };
/** What of the rest of the pool is worth bringing in against a deck of these styles, in the deck's own colors */
export function bringIn(styles: Style[], deck: Slot[], rest: BrewCard[], ratings: Ratings | null, texts: Texts, most = 3): BrewCard[] {
  const roles = [...new Set(styles.flatMap(s => NEEDS[s] ?? []))]; if (!roles.length) return [];
  return ofUse(deck, rest).filter(c => roles.includes(roleOf(c, texts.get(c.printing))!)).sort((a, b) => roles.indexOf(roleOf(a, texts.get(a.printing))!) - roles.indexOf(roleOf(b, texts.get(b.printing))!) || best(ratings)(a, b)).slice(0, most);
}
const best = (r: Ratings | null) => (a: BrewCard, b: BrewCard) => (ratingOf(r, b)?.[0] ?? -1) - (ratingOf(r, a)?.[0] ?? -1) || a.cmc - b.cmc;
/** What the deck's main colors can cast, each card once */
function ofUse(deck: Slot[], rest: BrewCard[]): BrewCard[] {
  const colors = [...colorsOf(deck.filter(d => !isLand(d.card.type)).map(d => ({ ...d.card, qty: d.qty, board: "main" as const })))].filter(x => x === x.toUpperCase()), seen = new Set<string>();
  return colors.length ? rest.filter(c => !isLand(c.type) && castable(c, colors) && !seen.has(front(c.name)) && !!seen.add(front(c.name))) : [];
}
/** Your cards that deal with one of theirs: those in the deck, and those waiting in the pool */
export function answersTo(t: SetCard, deck: Slot[], rest: BrewCard[], ratings: Ratings | null, texts: Texts): { have: BrewCard[]; bring: BrewCard[] } {
  const can = (c: BrewCard) => { const s = texts.get(c.printing); return !!s && answers(s, t); }, seen = new Set<string>();
  const have = deck.map(d => d.card).filter(c => can(c) && !seen.has(front(c.name)) && !!seen.add(front(c.name))).sort(best(ratings));
  return { have, bring: ofUse(deck, rest).filter(c => can(c) && !seen.has(front(c.name))).sort((a, b) => Number(isFast(texts.get(b.printing)!)) - Number(isFast(texts.get(a.printing)!)) || best(ratings)(a, b)).slice(0, 3) };
}
