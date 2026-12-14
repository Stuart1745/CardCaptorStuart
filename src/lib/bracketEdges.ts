// How close a deck is to another Commander bracket (December 14, 2026 rules): which one or two
// cards hold it in its bracket, and what one more card would push it up.
import { BRACKETS, bracketFloor, gameChangersIn, type BracketEstimate, type Deck, type DeckCardEntry } from "./decks";
import { gameChangerCategory } from "./gameChangers";

/** A card that raises the deck's bracket, and why. */
export interface BracketCard {
  name: string;
  reasons: string[];
  gameChanger: boolean;
}

/** Cutting these cards brings the card rules down to bracket `to`. */
export interface BracketCut {
  to: number;
  cards: BracketCard[];
}

/** A two-card combo the deck is one card away from (Commander Spellbook). */
export interface NearCombo {
  have: string;
  add: string;
  produces: string[];
}

export interface BracketStep {
  to: number;
  text: string;
}

type Signals = Pick<BracketEstimate, "combos" | "extraTurns" | "massLandDenial">;
const EMPTY: Signals = { combos: [], extraTurns: [], massLandDenial: [] };
const front = (n: string) => n.split(" // ")[0];

/** The cards that raise the bracket. Commanders are left out: they can't be cut. */
export function bracketCards(deck: Deck): BracketCard[] {
  const est = deck.bracketEstimate ?? EMPTY;
  const commanders = new Set((deck.cards ?? []).filter(c => c.board === "commander").map(c => front(c.name)));
  const found = new Map<string, BracketCard>();
  const add = (name: string, reason: string, gameChanger = false) => {
    if (commanders.has(front(name))) return;
    const c = found.get(name) ?? { name, reasons: [], gameChanger: false };
    if (!c.reasons.includes(reason)) c.reasons.push(reason);
    c.gameChanger ||= gameChanger;
    found.set(name, c);
  };
  for (const n of gameChangersIn(deck.cards ?? [])) add(n, `Game Changer (${gameChangerCategory(n)})`, true);
  for (const combo of est.combos.filter(c => c.twoCard)) {
    for (const n of combo.cards) {
      const partner = combo.cards.filter(p => p !== n).join(" + ");
      add(n, `two-card combo with ${partner}`);
    }
  }
  if (est.extraTurns.length > 1) for (const n of est.extraTurns) add(n, "extra-turn card");
  for (const n of est.massLandDenial) add(n, "mass land denial");
  return [...found.values()];
}

/** The card-rules bracket once `cut` is gone from the deck. */
function floorWithout(deck: Deck, cut: Set<string>): number {
  const est = deck.bracketEstimate ?? EMPTY;
  const gone = (n: string) => cut.has(n);
  return bracketFloor(gameChangersIn(deck.cards ?? []).filter(n => !gone(n)), {
    combos: est.combos.filter(c => !c.cards.some(gone)),
    extraTurns: est.extraTurns.filter(n => !gone(n)),
    massLandDenial: est.massLandDenial.filter(n => !gone(n)),
  });
}

/**
 * Every way to bring the card rules down a bracket or more by cutting one or two cards,
 * fewest cards first, at most three ways per bracket. A set is left out when a smaller one
 * already reaches the same bracket or lower.
 */
export function bracketCuts(deck: Deck): { floor: number; cuts: BracketCut[] } {
  const floor = floorWithout(deck, new Set());
  const cards = bracketCards(deck);
  const kept: { set: Set<string>; to: number }[] = [];
  const consider = (names: string[]) => {
    const set = new Set(names);
    const to = floorWithout(deck, set);
    if (to >= floor) return;
    if (kept.some(k => k.to <= to && [...k.set].every(n => set.has(n)))) return;
    kept.push({ set, to });
  };
  cards.forEach(c => consider([c.name]));
  for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) consider([cards[i].name, cards[j].name]);
  const byName = new Map(cards.map(c => [c.name, c]));
  const cuts = kept
    .map(k => ({ to: k.to, cards: [...k.set].map(n => byName.get(n)!) }))
    .sort((a, b) => b.to - a.to || a.cards.length - b.cards.length);
  const perBracket = new Map<number, number>();
  return {
    floor,
    cuts: cuts.filter(c => {
      const n = perBracket.get(c.to) ?? 0;
      perBracket.set(c.to, n + 1);
      return n < 3;
    }),
  };
}

/**
 * What one more card would push the deck up to, under the card rules: a Game Changer limit
 * already reached, one extra-turn card already in, or a two-card combo one card away. (Any
 * Game Changer lifts a Bracket 2 deck, so that isn't listed.)
 */
export function bracketStepsUp(deck: Deck, floor: number, near: NearCombo[]): BracketStep[] {
  const est = deck.bracketEstimate ?? EMPTY;
  const gcs = gameChangersIn(deck.cards ?? []);
  const fast = gcs.filter(n => gameChangerCategory(n) === "Permanent Fast Mana").length;
  const out: BracketStep[] = [];
  if (floor === 3 && gcs.length === 3) out.push({ to: 4, text: "It has 3 Game Changers, the most Bracket 3 allows. A fourth makes it Bracket 4." });
  if (floor <= 3 && est.extraTurns.length === 1) out.push({ to: 4, text: `It has one extra-turn card (${est.extraTurns[0]}). A second makes it Bracket 4.` });
  if (floor === 4 && gcs.length === 6) out.push({ to: 5, text: "It has 6 Game Changers, the most Bracket 4 allows. A seventh makes it Bracket 5." });
  if (floor === 4 && fast === 3) out.push({ to: 5, text: "It has 3 fast mana Game Changers, the most Bracket 4 allows. A fourth makes it Bracket 5." });
  if (floor <= 3) {
    for (const c of near.slice(0, 4)) {
      out.push({ to: 4, text: `Adding ${c.add} would complete a two-card combo with ${c.have}${c.produces.length ? ` (${c.produces[0].toLowerCase()})` : ""}, which makes it Bracket 4.` });
    }
  }
  return out;
}

export const bracketName = (n: number) => `Bracket ${n} · ${BRACKETS[n]}`;

/** Deck role tags -> Scryfall tagger tags, for finding a card that does the same job. */
const OTAG: Record<string, string> = {
  "Removal": "removal", "Board Wipe": "sweeper", "Card Advantage": "card-advantage", "Card Draw": "draw", "Ramp": "ramp",
  "Mana Rock": "mana-rock", "Counterspell": "counterspell", "Tutor": "tutor", "Recursion": "recursion", "Reanimation": "recursion",
  "Lifegain": "lifegain", "Drain": "life-drain", "Sacrifice Outlet": "sacrifice-outlet", "Anthem": "anthem", "Evasion": "evasion",
  "Protection": "protection", "Burn": "burn",
};
const MAIN_TYPES = ["Creature", "Planeswalker", "Instant", "Sorcery", "Artifact", "Enchantment", "Battle", "Land"];

/**
 * Scryfall queries, best first, for cards that could take this card's place: same job (from its
 * role tags) or same card type, about the same mana value, in the deck's colors, and not a
 * Game Changer, extra-turn or mass land denial card.
 */
export function replacementQueries(card: DeckCardEntry, colors: string[]): string[] {
  const id = colors.length ? colors.join("").toLowerCase() : "c";
  const mv = Math.round(card.cmc);
  const base = `legal:commander game:paper id<=${id} -is:gamechanger -otag:extra-turn -otag:mass-land-denial mv>=${Math.max(0, mv - 1)} mv<=${mv + 1}`;
  const type = MAIN_TYPES.find(t => card.type.includes(t));
  const tags = (card.tags ?? []).map(t => OTAG[t]).filter(Boolean);
  const out: string[] = [];
  if (tags.length) out.push(`${base} otag:${tags[0]}${type ? ` t:${type.toLowerCase()}` : ""}`, `${base} otag:${tags[0]}`);
  if (type) out.push(`${base} t:${type.toLowerCase()}`);
  return out;
}
