// Finding cards in the collection from a description ("2 foil Sol Ring from Rares"), for apps that don't
// know the rows. Refuses when the description could mean different cards, rather than guessing.

import { CollectionError, CONDITION_LABEL, addTo, isList, rowKey, type CardPick, type CollectionBinder, type CollectionCard } from "./collection";

export interface CardWanted {
  name: string;
  /** How many; every matching copy when left out */
  quantity?: number;
  set?: string; collector_number?: string; finish?: "normal" | "foil" | "etched"; condition?: string;
}
export interface Picked { pick: CardPick; card: CollectionCard; binder: CollectionBinder }

const front = (name: string) => name.split(" // ")[0].trim().toLowerCase();
export const describeCard = (c: Pick<CollectionCard, "n" | "s" | "cn" | "f" | "c">) => `${c.n} (${c.s.toUpperCase()}) ${c.cn}${c.f ? ` ${c.f}` : ""}${c.c ? `, ${(CONDITION_LABEL[c.c] ?? c.c).toLowerCase()}` : ""}`;

/** A binder by its name or ID. */
export function binderNamed(binders: CollectionBinder[], name: string): CollectionBinder {
  const want = name.trim().toLowerCase(), b = binders.find(b => b.binder.trim().toLowerCase() === want) ?? binders.find(b => b.id === want);
  if (!b) throw new CollectionError(`There is no binder called "${name}". They are: ${binders.map(b => b.binder).join("; ")}.`);
  return b;
}

/** The rows some descriptions mean. Looks in `from`, or in everything owned but not on lists. */
export function pickCards(binders: CollectionBinder[], wants: CardWanted[], from?: CollectionBinder): Picked[] {
  const rows = (from ? [from] : binders.filter(b => !isList(b))).flatMap(b => addTo(b.cards, []).map(card => ({ binder: b, card, left: card.q })));
  const out = new Map<string, Picked>(), wrong: string[] = [];
  for (const w of wants) {
    const fits = rows.filter(({ card: c, left }) => left > 0 && front(c.n) === front(w.name) && (!w.set || c.s === w.set.trim().toLowerCase()) && (!w.collector_number || c.cn.toLowerCase() === w.collector_number.trim().toLowerCase())
      && (!w.finish || (c.f ?? "normal") === w.finish) && (!w.condition || (c.c ?? "near_mint") === w.condition));
    const have = fits.reduce((n, r) => n + r.left, 0), need = w.quantity ?? have, asked = [w.name, w.set && `(${w.set.toUpperCase()})`, w.collector_number, w.finish !== "normal" && w.finish].filter(Boolean).join(" ");
    if (!have || have < need) { wrong.push(have ? `only ${have} of ${asked}${from ? ` in ${from.binder}` : ""}` : `no ${asked}${from ? ` in ${from.binder}` : ""}`); continue; }
    // Taking some of several different cards: which ones is the owner's to say
    const kinds = new Map(fits.map(r => [`${describeCard(r.card)} in ${r.binder.binder}`, 0]));
    for (const r of fits) { const k = `${describeCard(r.card)} in ${r.binder.binder}`; kinds.set(k, kinds.get(k)! + r.left); }
    if (need < have && kinds.size > 1) { wrong.push(`${need} of ${asked} could be any of: ${[...kinds].map(([k, n]) => `${n} ${k}`).join("; ")}. Say which, with set, collector_number, finish, condition or from`); continue; }
    let still = need;
    // Copies of one kind differ only in what was paid and when: the newest go first
    for (const r of fits.sort((a, b) => b.card.a.localeCompare(a.card.a))) {
      const q = Math.min(still, r.left);
      if (!q) continue;
      r.left -= q; still -= q;
      const key = rowKey(r.card), had = out.get(`${r.binder.id}/${key}`);
      out.set(`${r.binder.id}/${key}`, { pick: { from: r.binder.id, key, q: q + (had?.pick.q ?? 0) }, card: r.card, binder: r.binder });
    }
  }
  if (wrong.length) throw new CollectionError(`${wrong.join(". Also, ")}. Nothing was changed.`);
  return [...out.values()];
}
