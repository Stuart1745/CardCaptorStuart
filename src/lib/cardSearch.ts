// Card lookup (/cards): what is asked of Scryfall, and how its answers are read. No network here.

import { isStillBanned } from "@/lib/gameChangers";
import { isList, type CollectionBinder, type CollectionCard } from "@/lib/collection";
import type { WantPrint } from "@/lib/wants";

export interface CardFace {
  name: string; mana_cost?: string; type_line?: string; oracle_text?: string; flavor_text?: string; oracle_id?: string;
  power?: string; toughness?: string; loyalty?: string; defense?: string; image_uris?: { small: string; normal: string; large: string };
}
/** A card as Scryfall gives it, with what the lookup shows */
export interface Card extends Omit<WantPrint, "card_faces">, CardFace {
  id: string; name: string; cmc?: number; color_identity?: string[]; layout?: string; artist?: string; scryfall_uri: string; reserved?: boolean;
  card_faces?: CardFace[]; legalities?: Record<string, string>; all_parts?: { id: string; component: string; name: string }[];
}

export const CARD_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const SORTS = { edhrec: "Most played", name: "Name", released: "Newest", usd: "Price", cmc: "Mana value", set: "Set and number" } as const;
export const FORMATS = { commander: "Commander", standard: "Standard", pioneer: "Pioneer", modern: "Modern", legacy: "Legacy", vintage: "Vintage", pauper: "Pauper", brawl: "Brawl" } as const;
export const TYPES = ["Creature", "Planeswalker", "Instant", "Sorcery", "Artifact", "Enchantment", "Battle", "Land", "Legendary"] as const;

export interface CardQuery {
  /** Words of a name, or anything in Scryfall's search syntax */
  q: string;
  /** Letters of WUBRG the card must fit in, or C for colorless only */
  colors: string;
  type: string; format: string;
  /** Costs this or less, in dollars */
  max: string;
  sort: keyof typeof SORTS;
  /** Only cards the owner has */
  mine: boolean;
}
export const NO_QUERY: CardQuery = { q: "", colors: "", type: "", format: "", max: "", sort: "edhrec", mine: false };

/** The search as it is kept in the page's address. Anything that isn't one of the choices is left out. */
export function readQuery(p: { get(name: string): string | null }): CardQuery {
  const g = (k: string) => (p.get(k) ?? "").trim(), sort = g("sort"), colors = g("colors").toUpperCase();
  return {
    q: g("q").slice(0, 300), colors: colors.includes("C") ? "C" : [..."WUBRG"].filter(c => colors.includes(c)).join(""),
    type: (TYPES as readonly string[]).includes(g("type")) ? g("type") : "", format: Object.hasOwn(FORMATS, g("format")) ? g("format") : "",
    max: /^\d{1,5}(\.\d{1,2})?$/.test(g("max")) ? g("max") : "", sort: Object.hasOwn(SORTS, sort) ? sort as CardQuery["sort"] : "edhrec", mine: g("mine") === "1",
  };
}
export function writeQuery(c: CardQuery): string {
  const p = new URLSearchParams();
  for (const k of ["q", "colors", "type", "format", "max"] as const) if (c[k]) p.set(k, c[k]);
  if (c.sort !== "edhrec") p.set("sort", c.sort);
  if (c.mine) p.set("mine", "1");
  return p.toString();
}

/** What to ask Scryfall, or null when nothing has been asked for yet */
export function scryfallQuery(c: CardQuery): string | null {
  const q = c.q.trim();
  const parts = [
    // "or" reaches across everything after it, so it is kept to what was typed
    q && (/\bor\b/i.test(q) ? `(${q})` : q),
    c.colors && `id<=${c.colors}`, c.type && `t:${c.type.toLowerCase()}`, c.format && `legal:${c.format}`, c.max && `usd<=${c.max}`,
  ].filter(Boolean);
  // Only what you own is worth a list by itself; an order alone isn't
  if (!parts.length && !c.mine) return null;
  return [...parts, "game:paper"].join(" ");
}

/** Rules text cut into words and symbols: "{T}: Add {G}." */
export const splitSymbols = (text: string): { symbol?: string; text: string }[] =>
  text.split(/(\{[^{}\s]{1,12}\})/).filter(Boolean).map(t => (/^\{.+\}$/.test(t) ? { symbol: t.slice(1, -1), text: t } : { text: t }));
/** Scryfall's picture of a symbol: {W/U} is WU.svg */
export const symbolImage = (symbol: string) =>
  `https://svgs.scryfall.io/card-symbols/${encodeURIComponent(({ "∞": "INFINITY", "½": "HALF" } as Record<string, string>)[symbol] ?? symbol.replaceAll("/", "").toUpperCase())}.svg`;

/** Both faces, or the one a card has */
export const facesOf = (c: Card): CardFace[] => (c.card_faces?.length ? c.card_faces : [c]);
/** The pictures of a card: two when the back is printed too, as on a transforming card but not an adventure */
export const picturesOf = (c: Card): string[] => (c.image_uris ? [c.image_uris.large] : (c.card_faces ?? []).flatMap(f => f.image_uris?.large ?? []));

export type Legality = "legal" | "banned" | "restricted" | "not_legal";
/** The formats people here play, in order. Wizards' unbannings count from the day they are made. */
export const legalityOf = (c: Pick<Card, "name" | "legalities">): { format: string; status: Legality }[] =>
  Object.entries(FORMATS).flatMap(([k, format]) => {
    const said = c.legalities?.[k] as Legality | undefined;
    return said ? [{ format, status: k === "commander" && said === "banned" && !isStillBanned(c.name) ? "legal" as const : said }] : [];
  });

export interface SetRow { code: string; name: string; on: string; cards: number }
interface ScrySet { code: string; name: string; set_type: string; released_at?: string; card_count: number; digital: boolean; parent_set_code?: string }
const MAIN = new Set(["expansion", "core", "masters", "draft_innovation"]);
/** Sets to look through: every one still to come, soonest first, and the last few that are out. Promos, tokens and a set's Commander decks go with their set and aren't listed. */
export function browseSets(all: ScrySet[], today: string, recent = 8): { soon: SetRow[]; out: SetRow[] } {
  const sets = all.filter(s => MAIN.has(s.set_type) && !s.digital && !s.parent_set_code && s.released_at)
    .map(s => ({ code: s.code, name: s.name, on: s.released_at!, cards: s.card_count })).sort((a, b) => a.on.localeCompare(b.on) || a.name.localeCompare(b.name));
  return { soon: sets.filter(s => s.on > today), out: sets.filter(s => s.on <= today).reverse().slice(0, recent) };
}

const front = (name: string) => name.split(" // ")[0].trim().toLowerCase();
/** How many copies of each card are owned, by the name of its front. Lists and proxies aren't owned cards. */
export function ownedCounts(binders: CollectionBinder[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const b of binders) if (!isList(b)) for (const c of b.cards) if (!c.proxy) out.set(front(c.n), (out.get(front(c.n)) ?? 0) + c.q);
  return out;
}
export const ownedOf = (counts: Map<string, number> | null, name: string) => counts?.get(front(name)) ?? 0;
/** Where the owner's copies of a card are, this printing first */
export const copiesOf = (binders: CollectionBinder[], name: string, id: string): { binder: CollectionBinder; card: CollectionCard }[] =>
  binders.filter(b => !isList(b)).flatMap(binder => binder.cards.filter(c => front(c.n) === front(name)).map(card => ({ binder, card })))
    .sort((a, b) => Number(b.card.id === id) - Number(a.card.id === id) || a.binder.binder.localeCompare(b.binder.binder) || a.card.sn.localeCompare(b.card.sn));

/** Whether a deck runs a card */
export const runs = (deck: { cards?: { name: string }[] }, name: string) => !!deck.cards?.some(c => front(c.name) === front(name));
