// A sideboard for a sealed or draft deck: what else of the pool is worth having at hand between games, and when.
// In limited everything that isn't played is the sideboard, so this only says which of it to remember. No network here.

import type { BrewCard } from "./brew";
import { castable, colorsOf } from "./pools";
import { ratingOf, type Ratings } from "./poolAdvice";
import type { Says, Texts } from "./poolWhy";

export interface SideGroup { /** When to bring these in */ when: string; cards: BrewCard[] }
export interface Side { groups: SideGroup[]; /** The deck's weakest spells, which make room for them */ out: BrewCard[] }

const isLand = (t: string) => /\bLand\b/.test(t), front = (n: string) => n.split(" // ")[0];
/** Rules text without the explanations in brackets, a sentence at a time */
const lines = (s: Says) => s.text.replace(/\([^)]*\)/g, "").toLowerCase().split(/\n|\. /);
const ARTIFACTS = /\b(destroy|exile)s? (up to (one|two|three) |another |each |all )?(other )?(target )?(nontoken |noncreature )*(artifacts?|enchantments?|creature or enchantment|creature or artifact|creature, artifact)\b(?! cards?\b)(?!.*you control)/;
const FLYERS = /(destroy|exile|damage to|fights?|damage divided).*\bwith flying\b/, REACH = /(^|, )reach\b/;
const LIFE = /\byou gain (\d+|x) life\b|(^|, )lifelink\b/;
const CARDS = /\b(opponent|player)s? (reveals .*)?discards?\b|\bdraws? (two|three|four|x|that many) cards\b/;
const size = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : 0);

/** What a card is for when it comes off the bench, the narrowest use first. null: nothing in particular. */
export function roleOf(c: Pick<BrewCard, "type" | "cmc">, s: Says | undefined): "artifacts" | "flyers" | "fast" | "slow" | null {
  if (!s || isLand(c.type)) return null;
  const l = lines(s), creature = /\bCreature\b/.test(c.type), any = (r: RegExp) => l.some(x => r.test(x.trim()));
  if (any(ARTIFACTS)) return "artifacts";
  if (any(FLYERS) || (creature && any(REACH))) return "flyers";
  const tough = size(s.toughness);
  if (c.cmc <= 3 && ((creature && tough >= 3 && tough > c.cmc) || any(LIFE))) return "fast";
  if (c.cmc >= 6 || any(CARDS)) return "slow";
  return null;
}
const WHEN = { artifacts: "Against artifacts and enchantments", flyers: "Against creatures that fly", fast: "Against a fast deck", slow: "Against a slow deck" } as const;
const MOST = { artifacts: 2, flyers: 2, fast: 3, slow: 2 } as const, NEXT = 3, /** With fewer than this, more of the next best */ ENOUGH = 7;

/** `deck`: the cards played. `rest`: what else was opened. Only cards the deck's main colors can cast, and none twice. */
export function adviseSide(deck: BrewCard[], rest: BrewCard[], ratings: Ratings | null, texts: Texts): Side {
  const main = deck.filter(c => !isLand(c.type)), colors = [...colorsOf(main.map(c => ({ ...c, board: "main" as const })))].filter(x => x === x.toUpperCase());
  if (!colors.length) return { groups: [], out: [] };
  const of = (c: BrewCard) => ratingOf(ratings, c)?.[0] ?? -1, by = (a: BrewCard, b: BrewCard) => of(b) - of(a) || a.cmc - b.cmc || a.name.localeCompare(b.name);
  const seen = new Set<string>(), free = rest.filter(c => !isLand(c.type) && castable(c, colors)).sort(by).filter(c => { const n = front(c.name); return !seen.has(n) && !!seen.add(n); });
  const groups: SideGroup[] = [], used = new Set<BrewCard>();
  // The best few left over come in whenever a card disappoints, whatever else they are for
  const next = free.slice(0, NEXT); for (const c of next) used.add(c);
  for (const k of ["artifacts", "flyers", "fast", "slow"] as const) {
    const l = free.filter(c => !used.has(c) && roleOf(c, texts.get(c.printing)) === k).slice(0, MOST[k]); if (!l.length) continue;
    for (const c of l) used.add(c);
    groups.push({ when: WHEN[k], cards: l });
  }
  for (const c of free) if (used.size < ENOUGH && !used.has(c)) { used.add(c); next.push(c); }
  if (next.length) groups.unshift({ when: "First in when a card lets you down", cards: next });
  return { groups, out: [...main].sort(by).reverse().filter((c, i, l) => l.findIndex(x => front(x.name) === front(c.name)) === i).slice(0, 3) };
}
