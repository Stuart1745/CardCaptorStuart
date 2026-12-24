// A trade: cards, and anything else that changes hands, on both sides.

import type { CollectionCard } from "@/lib/collection";

export type Side = "give" | "get";
export const EXTRAS = { cash: "Cash", credit: "Store credit", sealed: "Sealed product", item: "Something else" } as const;
export type ExtraKind = keyof typeof EXTRAS;
/** Something that isn't a card. `each` is dollars; cash and credit are always one of a kind. */
export interface Extra { id: string; side: Side; kind: ExtraKind; name: string; q: number; each: number }
export const extraName = (x: Pick<Extra, "kind" | "name">) => x.name || EXTRAS[x.kind];

export type Got = CollectionCard & { finishes: string[] };
/** Cards you get, with new ones added: another copy of the same thing raises its count. */
export function addGot(have: Got[], more: Got[]): Got[] {
  const out = have.map(c => ({ ...c })), same = (a: Got, b: Got) => a.id === b.id && a.f === b.f && a.c === b.c && a.l === b.l && !!a.signed === !!b.signed && !!a.altered === !!b.altered && !!a.misprint === !!b.misprint && !!a.proxy === !!b.proxy;
  for (const c of more) { const at = out.find(o => same(o, c)); if (at) at.q += c.q; else out.push({ ...c }); }
  return out;
}

export const extrasWorth = (extras: Extra[], side: Side) => extras.reduce((n, x) => n + (x.side === side ? x.each * x.q : 0), 0);

/** Cash that makes both sides equal, on top of any already there. */
export function evenUp(extras: Extra[], give: number, get: number, id: string): Extra[] {
  let short = Math.round((get - give) * 100) / 100; // above 0: you owe
  const out = extras.map(x => ({ ...x }));
  // First take back cash from whoever is paying too much
  for (const x of out) if (x.kind === "cash" && short && x.side === (short > 0 ? "get" : "give")) {
    const back = Math.min(x.each, Math.abs(short));
    x.each = Math.round((x.each - back) * 100) / 100; short = Math.round((short - Math.sign(short) * back) * 100) / 100;
  }
  if (short) {
    const side: Side = short > 0 ? "give" : "get", cash = out.find(x => x.kind === "cash" && x.side === side);
    if (cash) cash.each = Math.round((cash.each + Math.abs(short)) * 100) / 100;
    else out.push({ id, side, kind: "cash", name: "", q: 1, each: Math.abs(short) });
  }
  return out.filter(x => x.kind !== "cash" || x.each > 0);
}

/** A recorded trade, as it is kept: users/{uid}/trades/{id} */
export interface TradeLine { q: number; name: string; about: string; each: number | null }
export interface PastTrade { id: string; at: string; give: TradeLine[]; get: TradeLine[]; /** The price the cards were at, when it wasn't the market price */ by?: string }
export const linesWorth = (l: TradeLine[]) => l.reduce((n, x) => n + (x.each ?? 0) * x.q, 0);
export const linesText = (l: TradeLine[]) => l.map(x => `${x.q > 1 ? `${x.q} ` : ""}${x.name}`).join(", ") || "nothing";
