"use client";

// What the kit or the draft cost, shared over its cards by what they are worth today. Also for a pool that is in
// the collection already: then its cards there get these costs.

import React, { useEffect, useState } from "react";
import { cardPrice, formatPrice, pricePrintings, type PriceRows } from "@/lib/cardPrices";
import type { BrewCard } from "@/lib/brew";
import { costKey, costsOf, count, type Pool } from "@/lib/pools";
import { costOps, addedDays } from "@/lib/scan/groups";
import { Problem, plural, readPaid, signed, upCls, downCls } from "../collection/ui";
import { useCollection, type CollectionApi } from "../collection/useCollection";
import { StoreNotice } from "../collection/StoreNotice";
import { frontOf, good, panelCls, soft } from "../brew/parts";
import { inputCls, labelCls, neutralBtn } from "../formStyles";

export function usePoolPrices(cards: BrewCard[], want: boolean): PriceRows | null {
  const ids = want ? [...new Set(cards.map(c => c.printing))].sort().join() : "", [got, setGot] = useState<{ ids: string; rows: PriceRows } | null>(null);
  useEffect(() => { if (!ids) return; let gone = false; pricePrintings(ids.split(",")).then(r => { if (!gone) setGot({ ids, rows: r.rows }); }).catch(() => { /* goes without */ }); return () => { gone = true; }; }, [ids]);
  return got?.ids === ids ? got.rows : null;
}
export const worthOf = (rows: PriceRows | null) => (c: BrewCard) => cardPrice(rows, { id: c.printing, ...(c.foil ? { f: "foil" as const } : {}) });

export function KitCost({ pool, api, onPaid }: { pool: Pool; api: CollectionApi; onPaid: (v: number | undefined) => void }) {
  const [text, setText] = useState(pool.paid === undefined ? "" : String(pool.paid)), [error, setError] = useState<string | null>(null), rows = usePoolPrices(pool.cards, pool.paid !== undefined), price = worthOf(rows);
  const save = () => { const v = readPaid(text); if (v === null) return setError("Type it as a number, like 30 or 29.99."); setError(null); if (v !== pool.paid) onPaid(v); };
  const worth = rows ? pool.cards.reduce((n, c) => n + (price(c) ?? 0) * c.qty, 0) : 0, costs = rows && pool.paid !== undefined ? costsOf(pool.cards, pool.paid, price) : null;
  const top = costs ? [...pool.cards].sort((a, b) => (price(b) ?? 0) - (price(a) ?? 0)) : [];
  const line = (c: BrewCard) => <li key={`${costKey(c)}${c.board}`} className="py-1.5 grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] gap-2 tabular-nums"><span className="truncate">{c.qty > 1 && `${c.qty}x `}{frontOf(c.name)}{c.foil && <span className={soft}> foil</span>}</span><span className="text-right">{formatPrice(costs!.get(costKey(c)) ?? 0)}</span><span className={`text-right ${soft}`}>{price(c) ? formatPrice(price(c)!) : "none"}</span></li>;
  return (
    <section aria-labelledby="kit-cost" className={`p-4 space-y-3 ${panelCls}`}>
      <h3 id="kit-cost" className="font-semibold">What it cost you</h3>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-36"><label htmlFor="pool-paid" className={labelCls}>{pool.kind === "Draft" ? "Entry and packs ($)" : "Kit or entry ($)"}</label><input id="pool-paid" inputMode="decimal" value={text} onChange={e => setText(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} placeholder="30" className={inputCls} /></div>
        {pool.paid !== undefined && rows && <p className="pb-2">{plural(count(pool.cards), "card")} worth <strong className="tabular-nums">{formatPrice(worth)}</strong> today, <strong className={`tabular-nums ${worth >= pool.paid ? upCls : downCls}`}>{signed(worth - pool.paid, formatPrice)}</strong>.</p>}
      </div>
      {error && <Problem>{error}</Problem>}
      {pool.paid === undefined && <p className={`text-sm ${soft}`}>It is shared over the cards by what each is worth, and goes with them into your collection.</p>}
      {pool.paid !== undefined && !rows && <p role="status" className="text-sm">Looking up today&apos;s prices…</p>}
      {costs && <div className="text-sm"><div className={`grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] gap-2 ${soft}`}><span>{top.length > 5 ? "The five worth most" : "Card"}</span><span className="text-right">Your cost</span><span className="text-right">Today</span></div>
        <ul className="divide-y divide-paper-200 dark:divide-paper-800">{top.slice(0, 5).map(line)}</ul>
        {top.length > 5 && <details><summary className="min-h-11 flex items-center cursor-pointer font-semibold text-sakura-700 dark:text-sakura-300">Every card&apos;s cost</summary><ul className="divide-y divide-paper-200 dark:divide-paper-800">{top.slice(5).map(line)}</ul></details>}</div>}
      {costs && pool.kept && <InCollection key={pool.paid} pool={pool} costs={costs} api={api} />}
    </section>
  );
}

/** For a pool that was put in the collection before its cost was known */
function InCollection({ pool, costs, api }: { pool: Pool; costs: Map<string, number>; api: CollectionApi }) {
  const store = useCollection(api), { binders, change, notice } = store, [error, setError] = useState<string | null>(null), [done, setDone] = useState(false);
  const day = binders && addedDays(binders, 400).find(d => d.on === pool.kept!.at && d.binder === pool.kept!.to), key = (c: { id: string; f?: string }) => `${c.id}|${c.f ? 1 : 0}`;
  const cards = day ? day.cards.filter(c => costs.has(key(c))) : [], each = cards.map(c => costs.get(key(c))!), off = cards.some((c, i) => c.p !== each[i]);
  if (!day || !cards.length || (!off && !done)) return null;
  const n = cards.reduce((s, c) => s + c.q, 0);
  if (done && !notice?.bad) return <p role="status" className={`text-sm font-semibold ${good}`}>The cards in {pool.kept!.to} have these costs now.</p>;
  return <div className="space-y-2"><p className="text-sm">These cards are in {pool.kept!.to} with another cost.</p>
    <button type="button" onClick={() => { const e = change(costOps({ ...day, cards }, each), `${plural(n, "card")} in ${pool.kept!.to} now cost what you paid`); setError(e); setDone(!e); }} className={neutralBtn}>Use these costs for {plural(n, "card")} there</button>
    {error && <Problem>{error}</Problem>}<StoreNotice store={store} /></div>;
}
