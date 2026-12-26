// The trade binder: a page anyone with its link can open, showing the cards in the binders the owner
// picked. What was paid, when a card came in, and which binder it is in stay out of it.

import { addTo, isList, rowKey, type CollectionBinder, type CollectionCard } from "@/lib/collection";

/** What visitors see of a card. `k` names it without saying anything private. */
export type TradeCard = Omit<CollectionCard, "p" | "a" | "proxy"> & { k: string };
export interface TradeBinder { id: string; title: string; note: string; /** Show market prices */ prices: boolean; cards: TradeCard[] }
/** What the owner set up */
export interface TradeShare { id: string; title: string; note: string; prices: boolean; /** Binder IDs */ binders: string[] }

/** Printing, finish, condition, language and marks: copies that are the same to someone trading for them. */
export const tradeKey = (c: Pick<CollectionCard, "id" | "f" | "c" | "l" | "misprint" | "altered" | "signed">) =>
  [c.id, c.f ?? "", c.c ?? "", c.l ?? "", `${c.misprint ? "m" : ""}${c.altered ? "a" : ""}${c.signed ? "s" : ""}`].join(".").replace(/\.+$/, "");

/** The cards in some binders as visitors may see them. Lists aren't owned and proxies aren't for trade, so neither is shown. */
export function forTrade(binders: CollectionBinder[], shared: string[]): TradeCard[] {
  const out = new Map<string, TradeCard>();
  for (const b of binders) if (shared.includes(b.id) && !isList(b)) for (const c of b.cards) {
    if (c.proxy) continue;
    const k = tradeKey(c), have = out.get(k);
    if (have) { have.q += c.q; continue; }
    // Named one by one, so anything added to a card later stays private until it is put here
    out.set(k, { k, n: c.n, s: c.s, sn: c.sn, cn: c.cn, r: c.r, q: c.q, id: c.id, ...(c.f && { f: c.f }), ...(c.c && { c: c.c }), ...(c.l && { l: c.l }), ...(c.misprint && { misprint: true }), ...(c.altered && { altered: true }), ...(c.signed && { signed: true }) });
  }
  return [...out.values()].sort((a, b) => a.n.localeCompare(b.n) || a.s.localeCompare(b.s) || a.cn.localeCompare(b.cn, undefined, { numeric: true }));
}

/** Cards someone asked for */
export interface Wanted { k: string; q: number }
export const MAX_WANTED = 60;
/** As part of a link: key*count, comma between */
export const packWanted = (w: Wanted[]) => w.map(x => `${x.k}*${x.q}`).join(",");
export const readWanted = (s: string): Wanted[] => s.split(",").slice(0, MAX_WANTED).flatMap(x => {
  const m = x.match(/^([0-9a-f-]{36}[\w.]{0,40})\*(\d{1,3})$/);
  return m && +m[2] > 0 ? [{ k: m[1], q: +m[2] }] : [];
});

/** Where the owner's copies of what was asked for are: the shared binders first, decks last. `short` counts copies that are gone. */
export function findWanted(wanted: Wanted[], binders: CollectionBinder[], shared: string[]): { give: { from: string; key: string; q: number }[]; short: number } {
  const rank = (b: CollectionBinder) => (shared.includes(b.id) ? 0 : b.kind === "deck" ? 2 : 1);
  const rows = binders.filter(b => !isList(b)).sort((a, b) => rank(a) - rank(b)).flatMap(b => addTo(b.cards, []).filter(c => !c.proxy).map(c => ({ from: b.id, key: rowKey(c), k: tradeKey(c), left: c.q })));
  const give: { from: string; key: string; q: number }[] = [];
  let short = 0;
  for (const w of wanted) {
    let need = w.q;
    for (const r of rows) if (need && r.k === w.k && r.left) {
      const q = Math.min(need, r.left), at = give.find(g => g.from === r.from && g.key === r.key);
      if (at) at.q += q; else give.push({ from: r.from, key: r.key, q });
      need -= q; r.left -= q;
    }
    short += need;
  }
  return { give, short };
}
