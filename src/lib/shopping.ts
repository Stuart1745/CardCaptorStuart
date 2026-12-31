// Ordering singles: which store each card comes from, the links that hand a list to a store, and what is
// on its way. The site never buys anything: it fills in a store's own list or cart, and the owner pays there.
//
// Card Kingdom publishes what it has of every printing in each condition (lib/server/cardKingdom.ts).
// TCGplayer's prices are its market prices, from Scryfall; it always has "enough", as nothing says how many.
// The local store's shelf is known only when it has let this site search it, or when the owner looked.

import type { CollectionCard } from "@/lib/collection";
import { shareCost } from "@/lib/scan/groups";
import type { Grade } from "@/lib/storePrices";
import { copiesOnShelf, type Listing } from "@/lib/storeStock";
import { cheapest, takes, whichSays, type Want, type WantPrint, type Which } from "@/lib/wants";

export type StoreId = "local" | "ck" | "tcg";
export const STORES: StoreId[] = ["local", "ck", "tcg"];
/** Worst conditions to choose from, best first */
export const WORST = ["NM", "LP", "MP", "HP"] as const satisfies readonly Grade[];
const RANK: Record<Grade, number> = { NM: 0, LP: 1, MP: 2, HP: 3, DM: 4 };

/** users/{uid}/settings/buying */
export interface BuyRules {
  /** Where to buy, first choice first */
  order: StoreId[];
  /** Stores not to buy from */
  off: StoreId[];
  /** Pass over a store that asks this many percent more than TCGplayer (and over 50 cents more). Left out: never. */
  over?: number;
  /** The worst condition that will do, for cards that don't say */
  c: Grade;
}
export const START_BUYING: BuyRules = { order: STORES, off: [], c: "LP" };
/** Rules as saved, whatever was added or dropped since */
export const readRules = (r: Partial<BuyRules> | null | undefined): BuyRules => {
  const order = (r?.order ?? []).filter((s, i, l) => STORES.includes(s) && l.indexOf(s) === i);
  return { ...START_BUYING, ...r, order: [...order, ...STORES.filter(s => !order.includes(s))], off: (r?.off ?? []).filter(s => STORES.includes(s)) };
};

/** A card to buy */
export interface Line extends Which {
  key: string;
  n: string;
  /** Oracle ID */
  o: string;
  q: number;
  f?: Want["f"];
  c: Grade;
  img: string;
  /** The want it came from */
  want?: string;
  /** Buy it here, whatever the order says. "none": leave it out this time. */
  at?: StoreId | "none";
  /** What the owner found at the local store: how many, and for how much. 0: it has none. */
  found?: { q: number; usd?: number };
}

/** Copies a store has that would do */
export interface Offer {
  store: StoreId;
  id: string; s: string; sn: string; cn: string; f?: "foil" | "etched";
  /** Its condition. Left out when the store doesn't say (at TCGplayer it is chosen there). */
  c?: Grade;
  /** Left out when the owner didn't say what the local store asks */
  usd?: number;
  /** How many it has */
  q: number;
  /** Rarity, as the collection writes it */
  r?: string;
  /** Its page */
  u?: string;
  /** TCGplayer product */
  t?: number;
  /** The local store's variant, for its cart */
  v?: string;
}
export interface Buy { line: Line; offer: Offer; q: number }
export interface Plan { at: Record<StoreId, Buy[]>; /** Nobody has these */ short: { line: Line; q: number }[]; /** Left out by the owner */ out: Line[]; }

/** A Card Kingdom printing in one finish: its page, then price and copies in near mint, excellent, very good and good */
export type KingdomStock = [url: string, ...numbers: number[]];
/** Per printing: non-foil, foil, etched */
export type KingdomShelf = Record<string, (KingdomStock | null)[]>;
const FINISH = [undefined, "foil", "etched"] as const;

export const finishDoes = (want: Want["f"], f?: "foil" | "etched") => !want || (want === "foil") === !!f;
export const gradeDoes = (worst: Grade, c: Grade | undefined) => c === undefined || RANK[c] <= RANK[worst];
/** The printings that would do for a card */
export const wouldDo = (line: Which, prints: WantPrint[]) => prints.filter(p => takes(line, p));

const RARITY: Record<string, string> = { common: "C", uncommon: "U", rare: "R", mythic: "M", special: "S", bonus: "B" };
const printAt = (p: WantPrint) => ({ id: p.id, s: p.set, sn: p.set_name, cn: p.collector_number, r: RARITY[p.rarity] ?? "" });

/** What Card Kingdom and TCGplayer have for a card, from its printings */
export function offersFor(line: Line, prints: WantPrint[], shelf: KingdomShelf | null): Offer[] {
  const out: Offer[] = [];
  for (const p of wouldDo(line, prints)) {
    const at = printAt(p);
    FINISH.forEach((f, i) => {
      if (!finishDoes(line.f, f)) return;
      const mark = f ? { f } : {}, k = shelf?.[p.id]?.[i];
      if (k) WORST.forEach((c, g) => { const usd = k[1 + g * 2] as number, q = k[2 + g * 2] as number; if (q > 0 && usd > 0 && gradeDoes(line.c, c)) out.push({ store: "ck", ...at, ...mark, c, usd, q, u: `https://www.cardkingdom.com/${k[0]}` }); });
      const usd = parseFloat((f === "etched" ? p.prices.usd_etched : f ? p.prices.usd_foil : p.prices.usd) ?? ""), t = f === "etched" ? p.tcgplayer_etched_id ?? p.tcgplayer_id : p.tcgplayer_id;
      if (usd > 0) out.push({ store: "tcg", ...at, ...mark, usd, q: 99, ...(t ? { t } : {}) });
    });
  }
  return out;
}

/**
 * What the local store has: what its search found (`listings`), or what the owner said. A copy the owner found
 * is taken to be the cheapest printing that would do, unless one was asked for.
 */
export function localOffers(line: Line, prints: WantPrint[], listings: Listing[] | undefined, domain: string): Offer[] {
  const ok = wouldDo(line, prints), number = (n: string) => n.toLowerCase().replace(/^0+(?=\d)/, "");
  if (line.found) {
    const now = cheapest(line, prints), p = ok.find(x => x.id === now?.id) ?? ok[0];
    const f = now?.f ?? (line.f === "foil" ? "foil" as const : undefined);
    return line.found.q > 0 && p ? [{ store: "local", ...printAt(p), ...(f ? { f } : {}), usd: line.found.usd, q: line.found.q }] : [];
  }
  return copiesOnShelf(line, listings ?? [], domain).filter(c => gradeDoes(line.c, c.c)).map((c): Offer => {
    // Stores and Scryfall sometimes call a set something else: then the store's own words are kept
    const p = ok.find(x => x.set === c.set && number(x.collector_number) === number(c.number));
    return { store: "local", ...(p ? printAt(p) : { id: line.img, s: c.set, sn: "", cn: c.number }), ...(c.foil ? { f: p && !p.finishes.includes("foil") ? "etched" as const : "foil" as const } : {}), c: c.c, usd: c.usd, q: c.q, u: c.u, ...(c.v ? { v: c.v } : {}) };
  });
}

const cheap = (a: Offer, b: Offer) => (a.usd ?? 0) - (b.usd ?? 0) || (a.c ? RANK[a.c] : 0) - (b.c ? RANK[b.c] : 0) || Number(!!a.f) - Number(!!b.f);

/** Share the cards out over the stores: each from the first store that has it, the cheapest copies that would do, the rest from the next. */
export function planOrder(lines: Line[], offers: (l: Line) => Offer[], rules: BuyRules): Plan {
  const plan: Plan = { at: { local: [], ck: [], tcg: [] }, short: [], out: [] };
  // Two lines can want the same copies: one for the want list, one for a deck
  const taken = new Map<string, number>(), stock = (o: Offer) => `${o.store}|${o.v ?? `${o.id}|${o.f ?? ""}|${o.c ?? ""}`}`;
  for (const line of lines) {
    if (line.at === "none") { plan.out.push(line); continue; }
    const all = offers(line).sort(cheap), market = all.find(o => o.store === "tcg")?.usd;
    const stores = line.at ? [line.at] : rules.order.filter(s => !rules.off.includes(s));
    let left = line.q;
    for (const s of stores) for (const o of all) {
      if (!left) break;
      if (o.store !== s) continue;
      if (!line.at && s !== "tcg" && rules.over !== undefined && market !== undefined && o.usd !== undefined && o.usd > market * (1 + rules.over / 100) && o.usd - market > 0.5) continue;
      // What the owner found is for that card alone
      const k = stock(o), own = s === "local" && !o.v, q = Math.min(left, o.q - (own ? 0 : taken.get(k) ?? 0));
      if (q <= 0) continue;
      if (!own) taken.set(k, (taken.get(k) ?? 0) + q);
      left -= q;
      plan.at[s].push({ line, offer: o, q });
    }
    if (left) plan.short.push({ line, q: left });
  }
  return plan;
}

export const costOf = (picks: Buy[]) => picks.reduce((n, p) => n + (p.offer.usd ?? 0) * p.q, 0);
export const cardsOf = (l: { q: number }[]) => l.reduce((n, x) => n + x.q, 0);

// --- Handing a list to a store ---

/** Links stop working at about 8,190 characters */
const LONGEST = 7500;
const front = (n: string) => n.split(" // ")[0];
/** As few links as hold every line */
function links(base: string, lines: string[], between: string): { url: string; lines: number }[] {
  const out: { url: string; lines: number }[] = [];
  let part = "", n = 0;
  for (const l of lines) {
    // encodeURIComponent leaves an apostrophe, which counts as three characters once it is sent
    const e = encodeURIComponent(l).replaceAll("'", "%27"), next = part ? `${part}${between}${e}` : e;
    if (part && base.length + next.length > LONGEST) { out.push({ url: base + part, lines: n }); part = e; n = 1; } else { part = next; n++; }
  }
  if (part) out.push({ url: base + part, lines: n });
  return out;
}
const merged = <T,>(l: T[], key: (x: T) => string, q: (x: T) => number) => { const m = new Map<string, { x: T; q: number }>(); for (const x of l) { const had = m.get(key(x)); if (had) had.q += q(x); else m.set(key(x), { x, q: q(x) }); } return [...m.values()]; };

/** Card Kingdom's deck builder with the cards filled in by name. The edition and condition are chosen there. */
export const kingdomLinks = (picks: Buy[]) =>
  links("https://www.cardkingdom.com/builder?c=", merged(picks, p => front(p.line.n), p => p.q).map(({ x, q }) => `${q} ${front(x.line.n)}`), "%0A");

export interface MassEntry { foil: boolean; c: Grade; cards: number; links: { url: string; lines: number }[] }
/**
 * TCGplayer's Mass Entry with the exact printings filled in, by product number. Finish and condition are chosen
 * there for the whole list, so there is one list for each. A printing without a number goes by name, in a link of
 * its own: numbers only work when every line has one.
 */
export function massEntries(picks: Buy[]): MassEntry[] {
  const base = "https://www.tcgplayer.com/massentry?productline=Magic&c=";
  return [...Map.groupBy(picks, p => `${p.offer.f ? 1 : 0}|${RANK[p.line.c]}`)].sort(([a], [b]) => a.localeCompare(b)).map(([, l]) => {
    const known = l.filter(p => p.offer.t), rest = l.filter(p => !p.offer.t);
    return {
      foil: !!l[0].offer.f, c: l[0].line.c, cards: cardsOf(l),
      links: [
        ...links(base, merged(known, p => String(p.offer.t), p => p.q).map(({ x, q }) => `${q}-${x.offer.t}`), "%7C%7C"),
        ...links(base, merged(rest, p => `${p.offer.s}|${front(p.line.n)}`, p => p.q).map(({ x, q }) => `${q} ${front(x.line.n)} [${x.offer.s.toUpperCase()}]`), "%7C%7C"),
      ],
    };
  });
}

/** A Shopify store's cart with these in it, or null when some of them aren't known by number */
export function cartLink(domain: string, picks: Buy[]): string | null {
  if (!picks.length || picks.some(p => !/^\d+$/.test(p.offer.v ?? ""))) return null;
  return `https://${domain}/cart/${merged(picks, p => p.offer.v!, p => p.q).map(({ x, q }) => `${x.offer.v}:${q}`).join(",")}`;
}
/** A store's own search page for a card */
export const lookLink = (domain: string, n: string) => `https://${domain}/search?type=product&q=${encodeURIComponent(front(n))}`;

const finishWord = (f?: "foil" | "etched") => (f === "etched" ? "etched foil" : f ?? "");
export const GRADE_SAYS: Record<Grade, string> = { NM: "near mint", LP: "lightly played", MP: "moderately played", HP: "heavily played", DM: "damaged" };
export const worstSays = (c: Grade) => (c === "NM" ? "near mint only" : `${GRADE_SAYS[c]} or better`);
/** What will do for a card, in words */
export const lineSays = (l: Which & Pick<Line, "f" | "c">) => [whichSays(l), l.f === "foil" ? "foil" : l.f === "normal" ? "not foil" : "", worstSays(l.c)].filter(Boolean).join(", ");
export const offerSays = (o: Offer) => [o.s && `${o.s.toUpperCase()} #${o.cn}`, finishWord(o.f), o.c && GRADE_SAYS[o.c]].filter(Boolean).join(", ");
/** A list to read out or send to a store */
export const listText = (lines: Line[]) => lines.map(l => `${l.q} ${l.n} (${lineSays(l)})`).join("\n");

// --- Pasted lists ---

const GRADE_WORD = /[\s,(\[]+(NM|LP|MP|HP|EX|VG|near mint|lightly played|moderately played|heavily played)\+?[)\]]?\s*$/i;
const GRADE_IN: Record<string, Grade> = { nm: "NM", "near mint": "NM", lp: "LP", ex: "LP", "lightly played": "LP", mp: "MP", vg: "MP", "moderately played": "MP", hp: "HP", "heavily played": "HP" };
/** Take the condition off the end of each line: "2 Sol Ring (C21) 263 LP". Lines keep their place. */
export function readGrades(text: string): { text: string; grades: Map<number, Grade> } {
  const grades = new Map<number, Grade>();
  return { grades, text: text.split(/\r?\n/).map((l, i) => { const m = GRADE_WORD.exec(l); if (!m) return l; grades.set(i, GRADE_IN[m[1].toLowerCase()]); return l.slice(0, m.index); }).join("\n") };
}

// --- On its way ---

export interface OrderLine {
  n: string; o: string;
  /** The printing ordered */
  id: string; s: string; sn: string; cn: string; r?: string; f?: "foil" | "etched"; c?: Grade;
  q: number;
  /** Paid for each */
  usd?: number;
  /** The want it is for */
  want?: string;
  /** How many have come */
  came?: number;
}
/** users/{uid}/orders/{id} */
export interface Order {
  id: string; store: StoreId; /** The store's name */ name: string;
  /** Day it was ordered */
  on: string;
  /** The deck it is for */
  deck?: string;
  lines: OrderLine[];
  /** Day the last of it came, or it was closed */
  done?: string;
}
export const waiting = (l: OrderLine) => l.q - (l.came ?? 0);
export const isOpen = (o: Order) => !o.done && o.lines.some(l => waiting(l) > 0);

/** What was just bought. `paid` is all of it, shipping too, and is shared out by price. */
export function orderOf(store: StoreId, name: string, picks: Buy[], on: string, id: string, paid?: number, deck?: string): Order {
  const each = paid === undefined ? picks.map(p => p.offer.usd) : shareCost(picks.map(p => ({ q: p.q, value: p.offer.usd ?? null })), paid);
  return {
    id, store, name, on, ...(deck ? { deck } : {}),
    lines: picks.map(({ line, offer: o, q }, i) => ({ n: line.n, o: line.o, id: o.id, s: o.s, sn: o.sn, cn: o.cn, r: o.r ?? "", ...(o.f ? { f: o.f } : {}), ...(o.c ? { c: o.c } : {}), q, ...(each[i] === undefined ? {} : { usd: each[i] }), ...(line.want ? { want: line.want } : {}) })),
  };
}

/** Copies still to come, by want, or for a deck by card */
export function onTheWay(orders: Order[]): { want: Map<string, number>; deck: (name: string) => Map<string, number> } {
  const open = orders.filter(isOpen), add = (m: Map<string, number>, k: string, q: number) => { if (q > 0) m.set(k, (m.get(k) ?? 0) + q); return m; };
  return {
    want: open.flatMap(o => o.lines).reduce((m, l) => (l.want ? add(m, l.want, waiting(l)) : m), new Map<string, number>()),
    deck: name => open.filter(o => o.deck === name).flatMap(o => o.lines).reduce((m, l) => add(m, l.o, waiting(l)), new Map<string, number>()),
  };
}

/** The collection's names for conditions */
const KEPT_AS: Partial<Record<Grade, string>> = { LP: "light_played", MP: "good", HP: "played", DM: "poor" };
/** Some of an order came: the cards to add, the order as it is now, and how many of each want that fills */
export function arrive(order: Order, came: number[], on: string): { cards: CollectionCard[]; order: Order; wants: Map<string, number> } {
  const wants = new Map<string, number>(), cards: CollectionCard[] = [];
  const lines = order.lines.map((l, i) => {
    const q = Math.max(0, Math.min(waiting(l), came[i] ?? 0));
    if (!q) return l;
    const c = l.c && KEPT_AS[l.c];
    cards.push({ n: l.n, s: l.s, sn: l.sn, cn: l.cn, r: l.r ?? "", q, id: l.id, a: on, ...(l.f ? { f: l.f } : {}), ...(l.usd === undefined ? {} : { p: l.usd }), ...(c ? { c } : {}) });
    if (l.want) wants.set(l.want, (wants.get(l.want) ?? 0) + q);
    return { ...l, came: (l.came ?? 0) + q };
  });
  const next: Order = { ...order, lines };
  if (!lines.some(l => waiting(l) > 0)) next.done = on;
  return { cards, order: next, wants };
}
