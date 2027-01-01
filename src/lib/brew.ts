// The deck builder (/decks/brew): decks being built, packages of cards to put in them, what the owner has of
// each, the search for cards to add, and what goes to the Deck Hub. No network and no database here.

import { cardKey } from "./cardName";
import { autoRoles } from "./cardRoles";
import { oracleOf } from "./wants";
import { facesOf, type Card } from "./cardSearch";
import { isList, type CollectionBinder, type CollectionCard } from "./collection";
import { deckBinder, findCopies, isBasic } from "./deckCopies";
import { isCommanderDeck, parseDecklist, type Board, type Deck, type DeckCardEntry } from "./decks";
import { isGameChanger } from "./gameChangers";

/** A card of a deck being built: as a deck has it, and what the builder needs to know without asking again */
export interface BrewCard extends DeckCardEntry {
  printing: string;
  /** Oracle ID */
  o: string;
  /** Color identity, letters of WUBRG */
  ci: string;
  /** Mana cost, as in {2}{W} */
  cost?: string;
  set: string; cn: string;
}
/** users/{uid}/brews. Its "sideboard" is the maybeboard. */
export interface Brew {
  id: string; name: string; format: string; cards: BrewCard[];
  /** The deck on the Deck Hub it was saved to, or came from */
  deckId?: string;
  /** When that deck was last changed, as of then */
  synced?: string;
  /** Upgrades: cards that stay in, and cards that aren't wanted, by `cardKey` */
  stay?: string[]; skip?: string[];
  /** What it is built towards (lib/aim.ts): themes, and a Commander bracket, 1 to 5 */
  themes?: string[]; aim?: number;
  made: string; /** Last changed */ at: string;
}
/** users/{uid}/packages: cards that go into decks together */
export interface Package { id: string; name: string; cards: BrewCard[]; at: string }

export const pictureOf = (id: string, size: "small" | "normal" | "large" | "art_crop" = "normal") => `https://cards.scryfall.io/${size}/front/${id[0]}/${id[1]}/${id}.jpg`;
const WUBRG = "WUBRG";
export const letters = (s: Iterable<string>) => { const all = [...s]; return [...WUBRG].filter(c => all.includes(c)).join(""); };
export const inIdentity = (ci: string, of: string | null) => of === null || [...ci].every(c => of.includes(c));

// --- Keeping them ---

// Pictures and links follow from the printing, so they aren't kept
const without = <T extends object, K extends keyof T>(o: T, ...keys: K[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k as K))) as Omit<T, K>;
const trim = (c: BrewCard) => without(c, "image", "scryfallUri", "gameChanger");
const fill = (c: BrewCard): BrewCard => ({ ...c, image: pictureOf(c.printing), scryfallUri: `https://scryfall.com/card/${c.set}/${encodeURIComponent(c.cn)}`, ...(isGameChanger(c.name) ? { gameChanger: true } : {}) });
export const packCards = (cards: BrewCard[]) => JSON.stringify(cards.map(trim));
export const unpackCards = (s: unknown): BrewCard[] => { try { const l = JSON.parse(String(s ?? "[]")); return Array.isArray(l) ? l.map(fill) : []; } catch { return []; } };

/** A card found on Scryfall as the builder keeps it. The owner's own copy, when there is one, is the printing used. */
export function brewCard(c: Card, { qty = 1, board = "main", copy, tags, foil }: { qty?: number; board?: Board; copy?: CollectionCard; tags?: string[]; foil?: boolean } = {}): BrewCard {
  const face = facesOf(c)[0], type = (c.type_line ?? face.type_line ?? "").split(" // ")[0];
  const text = c.oracle_text ?? (c.card_faces ?? []).map(f => f.oracle_text ?? "").join(" // "), cost = c.mana_cost || face.mana_cost;
  return fill({
    qty, name: c.name, board, type, cmc: c.cmc ?? 0, o: oracleOf(c), ci: letters(c.color_identity ?? []), ...(cost ? { cost } : {}),
    printing: copy?.id ?? c.id, set: copy?.s ?? c.set, cn: copy?.cn ?? c.collector_number, ...((copy ? copy.f : foil) ? { foil: true } : {}),
    tags: tags?.length ? tags : autoRoles(c.type_line ?? type, text),
  });
}

// --- Changing a deck ---

const same = (a: Pick<BrewCard, "name">, b: Pick<BrewCard, "name">) => cardKey(a.name) === cardKey(b.name);
/** Any number of these can be in a deck of one of each */
const MANY = new Set(["relentless rats", "rat colony", "shadowborn apostle", "persistent petitioners", "dragon's approach", "slime against humanity", "hare apparent", "tempest hawk", "templar knight", "cid, timeless artificer", "seven dwarves", "nazgûl"]);
export const anyNumber = (name: string) => isBasic(name) || MANY.has(cardKey(name));

/** Put cards in. In a deck of one of each, a card that is there already is left as it is. */
export function addCards(cards: BrewCard[], add: BrewCard[], format: string): { cards: BrewCard[]; added: BrewCard[]; had: BrewCard[] } {
  const out = [...cards], added: BrewCard[] = [], had: BrewCard[] = [], one = isCommanderDeck({ format });
  for (const a of add) {
    const at = out.findIndex(c => same(c, a) && (c.board === a.board || (one && c.board !== "sideboard" && a.board !== "sideboard")));
    const maybe = a.board === "sideboard" ? -1 : out.findIndex(c => same(c, a) && c.board === "sideboard");
    if (at >= 0 && ((one && !anyNumber(a.name)) || a.board === "commander")) { had.push(a); continue; }
    if (at >= 0) out[at] = { ...out[at], qty: out[at].qty + a.qty };
    // Out of the maybeboard, with whatever was set on it there
    else if (maybe >= 0) out.push({ ...out[maybe], board: a.board, qty: one && !anyNumber(a.name) ? 1 : a.qty });
    else out.push(one && !anyNumber(a.name) ? { ...a, qty: 1 } : a);
    if (maybe >= 0) { const left = out[maybe].qty - a.qty; if (left > 0 && !one) out[maybe] = { ...out[maybe], qty: left }; else out.splice(maybe, 1); }
    added.push(a);
  }
  return { cards: out, added, had };
}
/** Cards as they were brought in, each once on its board. A list can name one twice: two printings of a basic, or a card on both its sideboard and its maybeboard. */
export function joined(cards: BrewCard[], format: string): BrewCard[] {
  const out: BrewCard[] = [], one = isCommanderDeck({ format });
  for (const c of cards) {
    const at = out.findIndex(x => x.board === c.board && same(x, c));
    if (at < 0) out.push(c);
    else out[at] = { ...out[at], qty: one && !anyNumber(c.name) ? Math.max(out[at].qty, c.qty) : out[at].qty + c.qty };
  }
  return out;
}
/**
 * The commander of a list that doesn't say who leads. `alone`: names that stood apart from the rest. Without
 * one it is the first card, as Moxfield writes it, when everything fits its colors and it is either out of the
 * list's alphabet or the only card that could lead all of it. Null when that isn't clear: better to ask.
 */
export function bossOf(cards: BrewCard[], alone: string[]): BrewCard | null {
  if (cards.some(c => c.board === "commander")) return null;
  const deck = cards.filter(c => c.board === "main"), could = (c: BrewCard) => c.qty === 1 && /Legendary/.test(c.type) && /Creature|Vehicle|Spacecraft|Planeswalker/.test(c.type);
  const apart = cards.find(c => alone.includes(cardKey(c.name)) && could(c));
  if (apart) return apart;
  const [first, next] = deck, fits = (b: BrewCard) => deck.every(c => [...c.ci].every(l => b.ci.includes(l)));
  if (!next || deck.reduce((n, c) => n + c.qty, 0) < 60 || !could(first) || !fits(first)) return null;
  return first.name.localeCompare(next.name) > 0 || !deck.some(c => c !== first && could(c) && fits(c)) ? first : null;
}
/** Change a card. No copies takes it out; another board joins it with what is there. */
export function setCard(cards: BrewCard[], which: Pick<BrewCard, "name" | "board">, patch: Partial<BrewCard>): BrewCard[] {
  const i = cards.findIndex(c => c.board === which.board && same(c, which));
  if (i < 0) return cards;
  const next = { ...cards[i], ...patch }, rest = cards.filter((_, n) => n !== i);
  if (next.qty <= 0) return rest;
  const there = next.board !== which.board ? rest.findIndex(c => c.board === next.board && same(c, next)) : -1;
  if (there >= 0) return rest.map((c, n) => (n === there ? { ...c, qty: c.qty + next.qty } : c));
  return [...cards.slice(0, i), fill(next), ...cards.slice(i + 1)];
}
/** Make a card the commander. The one before goes into the deck, unless they lead it together. */
export const lead = (cards: BrewCard[], which: Pick<BrewCard, "name" | "board">, together: boolean): BrewCard[] => {
  const me = cards.find(c => c.board === which.board && same(c, which));
  if (!me) return cards;
  const rest = cards.filter(c => c !== me).map(c => (c.board === "commander" && !together ? { ...c, board: "main" as const } : c));
  return [{ ...me, board: "commander", qty: 1 }, ...rest];
};
/** The deck's color identity by its commanders; null when it has none */
export function identityOf(cards: BrewCard[]): string | null {
  const l = cards.filter(c => c.board === "commander");
  return l.length ? letters(l.flatMap(c => [...c.ci])) : null;
}

// --- What the owner has ---

/** Copies of a card the owner has: free to use, and in decks that are built */
export interface Stock { free: number; copy?: CollectionCard; decks: string[] }
export type Shelf = ReadonlyMap<string, Stock>;
/** Every owned card by front name. Cards in this deck's own place in the collection are free for it; those in another deck are not. */
export function shelfOf(binders: CollectionBinder[], deckName: string): Shelf {
  const own = deckBinder(binders, deckName), out = new Map<string, Stock>();
  for (const b of binders) {
    if (isList(b)) continue;
    for (const c of b.cards) {
      if (c.proxy || !(c.q > 0)) continue;
      const k = cardKey(c.n), s: Stock = out.get(k) ?? { free: 0, decks: [] };
      if (b.kind === "deck" && b !== own) { if (!s.decks.includes(b.binder)) s.decks.push(b.binder); }
      else { s.free += c.q; if (!s.copy || (s.copy.f && !c.f)) s.copy = c; }
      out.set(k, s);
    }
  }
  return out;
}
export const stockOf = (shelf: Shelf | null, name: string): Stock | undefined => shelf?.get(cardKey(name));

export interface Have {
  card: BrewCard;
  /** Copies there are for it, and where */
  have: number; at: { binder: string; q: number }[];
  /** Copies still needed */
  missing: number;
  /** Built decks that have the card. It isn't free while they are together. */
  decks: { binder: string; q: number }[];
}
export const haveKey = (c: Pick<DeckCardEntry, "board" | "name">) => `${c.board}|${cardKey(c.name)}`;
const ORDER: Record<Board, number> = { commander: 0, main: 1, sideboard: 2 };
/** What the owner has for each card of a deck. A card in another built deck counts as missing. Basic lands count as owned. */
export function haves(cards: BrewCard[], binders: CollectionBinder[], deckName: string): Map<string, Have> {
  const own = deckBinder(binders, deckName), list = [...cards].sort((a, b) => ORDER[a.board] - ORDER[b.board]);
  const got = findCopies(list.map(c => ({ name: c.name, qty: c.qty, id: c.printing, foil: c.foil })), binders, deckName, { exact: false, otherDecks: false });
  const others = new Map<string, { binder: string; q: number }[]>();
  for (const b of binders) if (b.kind === "deck" && b !== own) for (const c of b.cards) {
    if (c.proxy) continue;
    const l = others.get(cardKey(c.n)) ?? [], had = l.find(x => x.binder === b.binder);
    if (had) had.q += c.q; else l.push({ binder: b.binder, q: c.q });
    others.set(cardKey(c.n), l);
  }
  return new Map(list.map((card, i): [string, Have] => {
    if (isBasic(card.name)) return [haveKey(card), { card, have: card.qty, at: [], missing: 0, decks: [] }];
    const { here, picks, missing } = got[i], at = new Map<string, number>(here ? [[own!.binder, here]] : []);
    for (const p of picks) at.set(p.binder, (at.get(p.binder) ?? 0) + p.q);
    return [haveKey(card), { card, have: card.qty - missing, at: [...at].map(([binder, q]) => ({ binder, q })), missing, decks: missing ? others.get(cardKey(card.name)) ?? [] : [] }];
  }));
}
/** Cards of the deck itself that are missing: what isn't owned at all, and what another deck has */
export function missingOf(h: Map<string, Have>): { none: Have[]; busy: Have[] } {
  const l = [...h.values()].filter(x => x.missing && x.card.board !== "sideboard");
  return { none: l.filter(x => !x.decks.length), busy: l.filter(x => x.decks.length) };
}

// --- How it is coming along ---

/** What decks of 100 usually have, to go by. The same numbers a first draft is made with (lib/deckIdeas.ts). */
export const JOBS: { label: string; about: number; test: RegExp }[] = [
  { label: "Ramp", about: 10, test: /ramp/i },
  { label: "Card draw", about: 10, test: /draw|advantage/i },
  { label: "Removal", about: 8, test: /removal|counterspell|interaction/i },
  { label: "Board wipes", about: 3, test: /wipe|sweeper/i },
];
export interface Tally { size: number; lands: number; jobs: { label: string; about: number; n: number }[]; /** Spells by mana value, 7 and up together */ curve: number[]; average: number; /** Mana symbols in costs, and lands and rocks aside */ pips: Record<string, number>; maybe: number }
export function tally(cards: BrewCard[]): Tally {
  const deck = cards.filter(c => c.board !== "sideboard"), n = (l: BrewCard[]) => l.reduce((t, c) => t + c.qty, 0), isLand = (c: BrewCard) => /\bLand\b/.test(c.type);
  const spells = deck.filter(c => !isLand(c)), curve = Array.from({ length: 8 }, () => 0), pips: Record<string, number> = {};
  for (const c of spells) {
    if (c.board === "main") curve[Math.min(7, Math.floor(c.cmc))] += c.qty;
    for (const m of (c.cost ?? "").matchAll(/\{([^}]+)\}/g)) for (const l of m[1]) if (WUBRG.includes(l)) pips[l] = (pips[l] ?? 0) + c.qty;
  }
  return {
    size: n(deck), lands: n(deck.filter(isLand)), curve, pips, maybe: n(cards.filter(c => c.board === "sideboard")),
    average: spells.length ? spells.reduce((t, c) => t + c.cmc * c.qty, 0) / n(spells) : 0,
    jobs: JOBS.map(j => ({ label: j.label, about: j.about, n: n(spells.filter(c => c.tags?.some(t => j.test.test(t)))) })),
  };
}

export type Grouping = "category" | "type" | "cost";
/** The main deck by mana value, for the third way to look at it */
export const byCost = (cards: BrewCard[]): { label: string; cards: BrewCard[]; count: number }[] => {
  const g = Map.groupBy(cards.filter(c => c.board === "main"), c => (/\bLand\b/.test(c.type) ? -1 : Math.min(7, Math.floor(c.cmc))));
  return [...g].sort(([a], [b]) => (a < 0 ? 99 : a) - (b < 0 ? 99 : b)).map(([mv, l]) => ({ label: mv < 0 ? "Lands" : mv === 7 ? "7 or more mana" : `${mv} mana`, cards: l.sort((a, b) => a.name.localeCompare(b.name)), count: l.reduce((n, c) => n + c.qty, 0) }));
};

// --- Finding cards to add ---

export const TYPES = ["Creature", "Planeswalker", "Instant", "Sorcery", "Artifact", "Enchantment", "Battle", "Land"] as const;
export const RARITIES = { common: "Common", uncommon: "Uncommon", rare: "Rare", mythic: "Mythic" } as const;
/** What a card does, by the tags people put on cards at Scryfall */
export const DOES: [tag: string, label: string][] = [
  ["ramp", "Ramp"], ["draw", "Card draw"], ["removal", "Removal"], ["board-wipe", "Board wipe"], ["counterspell", "Counterspell"], ["tutor", "Tutor"], ["protects-permanent", "Protection"],
  ["recursion", "Recursion"], ["reanimate", "Reanimation"], ["graveyard-hate", "Graveyard hate"], ["sacrifice-outlet", "Sacrifice outlet"], ["repeatable-token-generator", "Makes tokens"], ["anthem", "Team pump"],
  ["lifegain", "Life gain"], ["burn", "Burn"], ["mill", "Mill"], ["discard-outlet", "Discard outlet"], ["blink", "Blink"], ["copy", "Copies things"], ["theft", "Takes things"], ["cost-reducer", "Makes spells cheaper"],
  ["mana-rock", "Mana rock"], ["mana-dork", "Mana creature"], ["cantrip", "Cantrip"], ["extra-turn", "Extra turn"],
];
export const KEYWORDS = ["Flying", "Trample", "Haste", "Vigilance", "Lifelink", "Deathtouch", "First strike", "Double strike", "Menace", "Reach", "Flash", "Hexproof", "Indestructible", "Ward", "Prowess", "Cascade", "Convoke", "Equip", "Flashback", "Cycling", "Kicker", "Landfall", "Proliferate", "Scry", "Surveil"] as const;
export const FIND_SORTS = { edhrec: "Most played", name: "Name", cmc: "Mana value", usd: "Price", released: "Newest", power: "Power", toughness: "Toughness", rarity: "Rarity" } as const;
export const FIND_FORMATS = { commander: "Commander", brawl: "Brawl", standardbrawl: "Standard Brawl", standard: "Standard", pioneer: "Pioneer", modern: "Modern", legacy: "Legacy", vintage: "Vintage", pauper: "Pauper" } as const;

export interface Find {
  /** Words of a name, or Scryfall's own search words */
  q: string; /** In its rules text */ text: string;
  types: string[]; legendary: boolean; /** Goblin, Aura, Equipment */ sub: string;
  /** Fits in these colors: letters of WUBRG, "" for colorless only, null for any */
  ci: string | null;
  /** Its own colors, and how: exactly these, at least these, or any of these */
  colors: string; how: "is" | "all" | "any";
  mv: [string, string]; power: [string, string]; tough: [string, string]; usd: [string, string]; year: [string, string];
  rarity: string[]; set: string; keywords: string[]; does: string[];
  changers: "" | "only" | "not";
  format: string; sort: keyof typeof FIND_SORTS; /** The other way round */ flip: boolean;
  /** Only cards that are free to use */
  mine: boolean; /** Not what is in the deck already */ fresh: boolean;
}
/** Scryfall's word for a deck format; "" when it has none */
export const legalIn = (format: string) => (Object.hasOwn(FIND_FORMATS, format.toLowerCase()) ? format.toLowerCase() : "");
/** Where a search starts: the commander's colors, and the deck's format */
export const startFind = (deck: Pick<Brew, "cards" | "format">): Find => ({
  q: "", text: "", types: [], legendary: false, sub: "", ci: identityOf(deck.cards), colors: "", how: "any", mv: ["", ""], power: ["", ""], tough: ["", ""], usd: ["", ""], year: ["", ""],
  rarity: [], set: "", keywords: [], does: [], changers: "", format: legalIn(deck.format), sort: "edhrec", flip: false, mine: false, fresh: true,
});

const quote = (s: string) => `"${s.replaceAll('"', "").trim()}"`;
const number = (s: string) => (/^\d{1,5}(\.\d{1,2})?$/.test(s.trim()) ? s.trim() : "");
const either = (l: string[]) => (l.length > 1 ? `(${l.join(" or ")})` : l[0]);
/** The search to send to Scryfall */
export function findQuery(f: Find): string {
  const q = f.q.trim(), span = (word: string, [from, to]: [string, string]) => [number(from) && `${word}>=${number(from)}`, number(to) && `${word}<=${number(to)}`];
  return [
    q && (/\bor\b/i.test(q) ? `(${q})` : q),
    f.text.trim() && f.text.split(",").map(t => t.trim() && `o:${quote(t)}`).filter(Boolean).join(" "),
    f.types.length && either(f.types.map(t => `t:${t.toLowerCase()}`)), f.legendary && "t:legendary",
    ...f.sub.split(/[\s,]+/).map(s => s.replace(/[^\p{L}'’-]/gu, "")).filter(Boolean).map(s => `t:${s.toLowerCase()}`),
    f.ci !== null && `id<=${f.ci.toLowerCase() || "c"}`,
    f.colors && (f.colors === "C" ? "c=c" : f.how === "is" ? `c=${f.colors.toLowerCase()}` : f.how === "all" ? `c>=${f.colors.toLowerCase()}` : either([...f.colors].map(c => `c:${c.toLowerCase()}`))),
    ...span("mv", f.mv), ...span("pow", f.power), ...span("tou", f.tough), ...span("usd", f.usd), ...span("year", f.year),
    f.rarity.length && either(f.rarity.map(r => `r:${r}`)), f.set.trim() && either(f.set.split(/[\s,]+/).map(s => s.replace(/\W/g, "").toLowerCase()).filter(Boolean).map(s => `set:${s}`)),
    // Every one that is picked: a card with both flying and haste
    ...f.keywords.map(k => (k === "Landfall" ? "keyword:landfall" : `kw:${quote(k.toLowerCase())}`)), f.does.length && either(f.does.map(d => `otag:${d}`)),
    f.changers && (f.changers === "only" ? "is:gamechanger" : "-is:gamechanger"), f.format && `legal:${f.format}`,
    // The cheapest printing that can be played stands for the card, so its price is what it costs
    "game:paper", "-st:memorabilia", "-is:oversized", "prefer:usd-low",
  ].filter(Boolean).join(" ");
}
/** Highest first for what is better high */
export const findPath = (f: Find, page: number) => {
  const down = (f.sort === "usd" || f.sort === "power" || f.sort === "toughness" || f.sort === "rarity" || f.sort === "released") !== f.flip;
  return `/cards/search?unique=cards&order=${f.sort}&dir=${down ? "desc" : "asc"}&page=${page}&q=${encodeURIComponent(findQuery(f))}`;
};
/** How many filters differ from where the search started */
export const filtersOn = (f: Find, from: Find) => (Object.keys(from) as (keyof Find)[]).filter(k => k !== "q" && k !== "sort" && k !== "flip" && JSON.stringify(f[k]) !== JSON.stringify(from[k])).length;

// --- Lists and packages ---

/** The cards named in any text: a decklist, or what was copied off a web page. `known` gives a card's full name. */
export function namesIn(text: string, known: (name: string) => string | undefined): { name: string; qty: number }[] {
  const out = new Map<string, { name: string; qty: number }>();
  for (const line of text.split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw || raw.length > 200) continue;
    const l = parseDecklist(raw)[0], whole = known(raw), name = whole ?? (l && known(l.name));
    if (name && !out.has(name)) out.set(name, { name, qty: whole ? 1 : l.qty });
  }
  return [...out.values()];
}

/** What a package would do to a deck: what goes in, what is there already, and what the commander's colors don't allow */
export function packageFor(p: Pick<Package, "cards">, deck: Pick<Brew, "cards" | "format">): { add: BrewCard[]; had: BrewCard[]; off: BrewCard[] } {
  const ci = identityOf(deck.cards), one = isCommanderDeck(deck), fits = p.cards.filter(c => !one || inIdentity(c.ci, ci));
  const { added, had } = addCards(deck.cards, fits.map(c => ({ ...c, board: "main" as const })), deck.format);
  return { add: added, had, off: p.cards.filter(c => !fits.includes(c)) };
}

const line = (c: BrewCard) => `${c.qty} ${c.name} (${c.set.toUpperCase()}) ${c.cn}${c.foil ? " *F*" : ""}${c.tags?.[0] && c.tags[0] !== "Land" ? ` #${c.tags[0]}` : ""}`;
/** The deck as text this site and others read */
export function brewText(cards: BrewCard[], maybe = true): string {
  const part = (title: string, b: Board) => { const l = cards.filter(c => c.board === b); return l.length ? [`${title}\n${l.map(line).join("\n")}`] : []; };
  return [...part("Commander", "commander"), ...part("Deck", "main"), ...(maybe ? part("Sideboard", "sideboard") : [])].join("\n\n");
}

/** The deck as the Deck Hub keeps it, without what only the builder uses. Commander decks go without their maybeboard. */
export function hubDeck(b: Brew, was?: Deck): Partial<Deck> & Pick<Deck, "name" | "format" | "cards" | "colors" | "thumbnail"> {
  const one = isCommanderDeck(b), kept = one ? b.cards.filter(c => c.board !== "sideboard") : b.cards, boss = kept.filter(c => c.board === "commander"), cover = boss[0] ?? kept.find(c => !/\bLand\b/.test(c.type)) ?? kept[0];
  const keys = new Set((was?.cards ?? []).filter(c => c.key).map(c => cardKey(c.name)));
  return {
    name: b.name.trim(), format: b.format, colors: [...(boss.length ? identityOf(kept)! : letters(kept.flatMap(c => [...c.ci])))],
    cards: kept.map(c => ({ ...without(c, "o", "ci", "cost", "set", "cn"), ...(keys.has(cardKey(c.name)) || c.key ? { key: true } : {}) })),
    thumbnail: cover ? pictureOf(cover.printing, "art_crop") : was?.thumbnail ?? "", decklistText: brewText(kept), ...(boss[0] ? { commander: boss[0].name } : {}),
  };
}
