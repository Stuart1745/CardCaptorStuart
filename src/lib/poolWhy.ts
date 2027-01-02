// Why a suggested deck is a good one, what it lacks, and which archetype of its set it is, in words. The numbers
// behind it are in poolAdvice.ts. No network here.

import { COLORS } from "./pools";
import { ratingOf, type Advice, type Ratings } from "./poolAdvice";
import type { BrewCard } from "./brew";

/** What a card says, both faces of it */
export interface Says { type: string; text: string; toughness?: string }
/** By printing. Empty when Scryfall couldn't be asked: then what depends on it isn't mentioned. */
export type Texts = ReadonlyMap<string, Says>;
/** A deck the set was made for, as the Wizards prerelease guide or the site has it */
export interface Archetype { name: string; /** Letters of WUBRG */ colors: string; desc: string }

const KILLS = /(destroy|exile) (up to one |another |each )?(other )?target (attacking |blocking |tapped |non[a-z]+ )*(creature|permanent|[a-z]+ or creature)|(destroy|exile) all|damage to (each (other )?creature|(any|up to (one|two)|another|target)( other)?( target)?( attacking| blocking)?( creature)?)|creatures?( an opponent controls| your opponents control)? gets? [-−]\d+\/[-−][1-9]|[-−]1\/[-−]1 counters on (up to one |another )?target|equal to (its|their|that creature's) power to (any|another|target|up to one)|damage divided as you choose|target creature( or \w+)?'s owner (puts|shuffles)|fights|enchanted creature (can't|doesn't|loses)|stun counter|(opponent|player) sacrifices an? (\w+ )?creature/;
const FIXES = /mana of any|any combination of|one mana of|treasure token|any color|(basic )?landcycling|search your library for (a|up to \w+) (basic |snow )*land/;
/** Rules text without the explanations in brackets */
const plain = (s: Says | undefined) => (s?.text ?? "").replace(/\([^)]*\)/g, "").toLowerCase();
const isLand = (t: string) => /\bLand\b/.test(t);
/** Reads like it, but hits a player, your own creature for a moment, or cards that aren't on the table */
const NOT_KILLS = /damage to (target|any) (player|opponent)|exiles? (up to \w+ )?(other |another )?target [^.]*you control\b|exiles? [^.]*target creature cards?\b|exile all (the )?cards/g;
export const removes = (s: Says | undefined) => !!s && !isLand(s.type) && KILLS.test(plain(s).replace(NOT_KILLS, ""));
/** Makes mana of a color the deck's basics don't: a land that makes any, or another card that isn't dear */
export const fixesMana = (s: Says | undefined) => !!s && FIXES.test((s.text ?? "").toLowerCase());
export const evades = (s: Says | undefined) => !!s && /\bCreature\b/.test(s.type) && (/(^|\n|, )flying\b/.test(plain(s)) || /can't be blocked(\.| this turn|$)/m.test(plain(s)));

const COLOR_WORDS = ["white", "blue", "black", "red", "green"];
/** Words in an archetype's name that say how it plays, not which cards it wants */
const LOOSE = new Set([...COLOR_WORDS, "the", "and", "with", "strategy", "aggro", "control", "tempo", "midrange", "ramp", "value", "deck", "decks", "wide", "good", "stuff", "beatdown", "finishers", "math", "matters", "nation", "tribe", "build", "team", "draw", "into", "from", "your"]);
const ONE: Record<string, string> = { elves: "elf", dwarves: "dwarf", wolves: "wolf", heroes: "hero", sorceries: "sorcery", allies: "ally", faeries: "faerie", zombies: "zombie" };
const single = (w: string) => ONE[w] ?? (/[^s]s$/.test(w) && w.length > 4 ? w.slice(0, -1) : w);
export const wordsOf = (a: Archetype) => [...new Set(a.name.toLowerCase().split(/[^a-z'+/1-9]+/).filter(w => w.length > 3 && !LOOSE.has(w)).map(single))];
const front = (n: string) => n.split(" // ")[0];
/** Cards an archetype is about: named in its guide, or of its kind by their type or what they say */
export function goesWith<T extends Pick<BrewCard, "name" | "printing" | "type">>(a: Archetype, cards: T[], texts: Texts): T[] {
  const words = wordsOf(a).map(w => w === "counter" ? /[+]1\/[+]1 counter|counters? on/ : new RegExp(`\\b${w.replace(/[+/]/g, "\\$&")}`));
  return cards.filter(c => {
    if (/\bBasic\b/.test(c.type)) return false;
    const n = front(c.name), s = texts.get(c.printing), says = `${s?.type ?? c.type}\n${s?.text ?? ""}`.toLowerCase();
    return a.desc.includes(n) || (n.includes(",") && a.desc.includes(n.split(",")[0])) || words.some(w => w.test(says));
  });
}
/** The archetype of these colors. For three or more, none: sets are made for pairs, but a few for three. */
export const archetypeOf = (a: Pick<Advice, "colors">, all: Archetype[]) => all.find(x => x.colors.length === a.colors.length && [...x.colors].every(c => a.colors.includes(c))) ?? null;

const NAMED = { W: "white", U: "blue", B: "black", R: "red", G: "green" } as Record<string, string>;
const listed = new Intl.ListFormat("en-US");
/** "red-white", with the first letter as it is */
export const colorWords = (letters: string) => COLORS.filter(c => letters.includes(c)).map(c => NAMED[c]).join("-");
/** A name to start from for a suggested deck: "Red-White Artifacts", or "Blue-Green" when its colors have no theme */
export const deckName = (a: Pick<Advice, "colors">, all: Archetype[]) => [colorWords(a.colors).replace(/(^|-)[a-z]/g, x => x.toUpperCase()), archetypeOf(a, all)?.name].filter(Boolean).join(" ").slice(0, 60);
/** Names with a semicolon between, as many have a comma of their own. Two printings of a card are one name. */
export function names(cards: Pick<BrewCard, "name">[], most = 5): string {
  const l = [...new Set(cards.map(c => front(c.name)))];
  return l.slice(0, most).join("; ") + (l.length > most ? `; and ${l.length - most} more` : "");
}

export interface Why { good: string[]; bad: string[] }
const WEAK = -2;
/** Why to play it, and what to know before doing so. `list`: every build of the same pool. */
export function whyOf(a: Advice, list: Advice[], pool: BrewCard[], ratings: Ratings, texts: Texts): Why {
  const good: string[] = [], bad: string[] = [], of = (c: BrewCard) => ratingOf(ratings, c)?.[0] ?? -1, guess = ratings.from === "guess";
  const spells = (x: Advice) => x.deck.filter(d => !isLand(d.card.type)), n = (l: { qty: number }[]) => l.reduce((s, d) => s + d.qty, 0), mine = spells(a);
  const key = (c: BrewCard) => front(c.name), inIt = new Set(a.deck.map(d => key(d.card)));
  const top = [...new Map(pool.filter(c => !/\bBasic\b/.test(c.type)).map(c => [key(c), c])).values()].sort((x, y) => of(y) - of(x)).slice(0, 10).filter(c => of(c) > 0), have = top.filter(c => inIt.has(key(c)));
  if (have.length >= 2) good.push(`Plays ${have.length} of the pool's ${top.length} strongest cards: ${names(have)}.`);
  const weak = (x: Advice) => spells(x).filter(d => of(d.card) <= WEAK), w = n(weak(a)), rival = list.find(x => x !== a && x.colors.length === a.colors.length);
  const strong = (x: Advice) => n(spells(x).filter(d => of(d.card) > 0.5)), s = strong(a), rs = rival ? strong(rival) : s;
  if (s >= 15 || (s >= 11 && s >= rs + 3)) good.push(`${s} of its ${n(mine)} spells are better than the set's average card${s >= rs + 3 ? `, against ${rs} in ${colorWords(rival!.colors)}` : ""}.`);
  else if (s < 9) bad.push(`Only ${s} of its ${n(mine)} spells are better than the set's average card.`);
  if (w > 4) bad.push(`${w} of its ${n(mine)} spells are weak for this set.`);
  if (texts.size) {
    const kill = mine.filter(d => removes(texts.get(d.card.printing))), k = n(kill), fly = n(mine.filter(d => evades(texts.get(d.card.printing))));
    if (k >= 4) good.push(`${k} ways to deal with a creature: ${names(kill.map(d => d.card).sort((x, y) => of(y) - of(x)))}.`);
    else if (k < 3) bad.push(k ? `Only ${k} ${k === 1 ? "way" : "ways"} to deal with a creature.` : "No way to deal with a creature but blocking.");
    if (fly >= 4) good.push(`${fly} creatures that fly or can't be blocked.`);
  }
  if (Math.abs(a.lift) >= 0.8 && a.colors.length === 2) { const t = `${colorWords(a.colors)[0].toUpperCase()}${colorWords(a.colors).slice(1)} decks win about ${Math.abs(a.lift).toFixed(1)} points ${a.lift > 0 ? "more" : "less"} in this set than their cards alone would say${a.lift > 0 ? ": its cards work together" : ""}.`; (a.lift > 0 ? good : bad).push(t); }
  if (a.cheap >= 10) good.push(`Starts early: ${a.cheap} spells for 2 or less.`); else if (a.cheap < 5) bad.push(`Slow start: only ${a.cheap} spells for 2 or less.`);
  const dear = n(mine.filter(d => d.card.cmc >= 5)); if (dear > 7) bad.push(`${dear} spells for 5 or more, which is a lot.`);
  if (a.creatures < 11) bad.push(`Only ${a.creatures} creatures.`);
  if (a.splash) good.push(`The splash of ${listed.format([...a.splash].map(c => NAMED[c]))} is for ${names(a.splashed)}.`);
  if (a.colors.length > 2) { if (a.fixers >= 4) good.push(`${a.fixers} lands and cards that help pay for its colors.`); else bad.push(`Only ${a.fixers || "no"} ${a.fixers === 1 ? "land or card helps" : "lands or cards help"} pay for its colors.`.replace("Only no", "No")); }
  else if (a.splash && a.splash.length > 1) bad.push("Two splashes: some games you'll hold a card you can't cast.");
  if (a.short) bad.push(`${a.short} ${a.short === 1 ? "card" : "cards"} short, filled with lands.`);
  if (guess && good.length) bad.push("The strengths are guesses: this set has no results yet.");
  return { good, bad };
}
