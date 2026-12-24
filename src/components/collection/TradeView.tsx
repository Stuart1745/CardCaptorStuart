"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Plus, X } from "lucide-react";
import { addTo, countOf, isList, rowKey, type CollectionCard } from "@/lib/collection";
import { cardPrice, formatPrice, pricePrintings, type PriceRows } from "@/lib/cardPrices";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { PrintingPicker } from "./PrintingPicker";
import { StoreNotice } from "./StoreNotice";
import { BinderOptions, Dialog, Problem, aboutCopy, cardImage, plural, todayDate } from "./ui";
import { useCollection, type CollectionApi } from "./useCollection";

type Give = { from: string; key: string; q: number };
interface Trade { give: Give[]; get: (CollectionCard & { finishes: string[] })[]; to: string }
const KEEP = "ccs-trade", EMPTY: Trade = { give: [], get: [], to: "" };

/** Weigh up a trade by today's prices, then record it: your cards leave, theirs come in. */
export function TradeView({ api }: { api: CollectionApi | null }) {
  const store = useCollection(api), { binders, change } = store;
  const [trade, setTrade] = useState<Trade>(EMPTY);
  const [rows, setRows] = useState<PriceRows>({});
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /* eslint-disable-next-line react-hooks/set-state-in-effect -- read from this browser's storage */
  useEffect(() => { try { setTrade({ ...EMPTY, ...JSON.parse(localStorage.getItem(KEEP) ?? "{}") }); } catch { /* private mode */ } }, []);
  const update = (t: Partial<Trade>) => setTrade(v => { const n = { ...v, ...t }; try { localStorage.setItem(KEEP, JSON.stringify(n)); } catch { /* private mode */ } return n; });

  const mine = useMemo(() => (binders ?? []).filter(b => !isList(b)).flatMap(b => addTo(b.cards, []).map(c => ({ c, from: b.id, binder: b.binder, key: rowKey(c) }))), [binders]);
  // A card that has since moved or gone drops out of the trade
  const give = trade.give.flatMap(g => { const m = mine.find(x => x.from === g.from && x.key === g.key); return m ? [{ ...m, q: Math.min(g.q, m.c.q) }] : []; });
  const q = search.trim().toLowerCase();
  const matches = q.length < 2 ? [] : mine.filter(x => x.c.n.toLowerCase().includes(q) && !give.some(g => g.from === x.from && g.key === x.key)).slice(0, 12);
  const ids = [...new Set([...give.map(g => g.c.id), ...trade.get.map(c => c.id), ...matches.map(m => m.c.id)])].sort().join();
  useEffect(() => {
    if (!ids) return;
    const t = setTimeout(() => void pricePrintings(ids.split(",")).then(r => setRows(now => ({ ...now, ...r.rows }))).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [ids]);
  const worth = (c: CollectionCard) => cardPrice(rows, c);
  const out = give.reduce((n, g) => n + (worth(g.c) ?? 0) * g.q, 0), back = trade.get.reduce((n, c) => n + (worth(c) ?? 0) * c.q, 0), diff = back - out;
  const unpriced = [...give.map(g => g.c), ...trade.get].filter(c => worth(c) === null).length;
  const setGive = (g: Give, by: number) => update({ give: give.map(x => ({ from: x.from, key: x.key, q: x.from === g.from && x.key === g.key ? x.q + by : x.q })).filter(x => x.q > 0) });
  const setGet = (i: number, c: Partial<CollectionCard>) => update({ get: trade.get.map((x, k) => (k === i ? { ...x, ...c } : x)).filter(x => x.q > 0) });
  const to = binders?.find(b => b.id === trade.to) ?? binders?.find(b => !isList(b) && b.kind !== "deck");

  const record = () => {
    if (!to && trade.get.length) return setError("Make a binder first, for the cards you get.");
    const cards = trade.get.map((c): CollectionCard => { const card: CollectionCard & { finishes?: string[] } = { ...c, a: todayDate(), p: worth(c) ?? undefined }; delete card.finishes; return card; });
    const e = change([...(give.length ? [{ op: "remove" as const, picks: give.map(({ from, key, q }) => ({ from, key, q })) }] : []), ...(cards.length ? [{ op: "add" as const, to: to!.id, cards }] : [])],
      `Traded ${plural(give.reduce((n, g) => n + g.q, 0), "card")} for ${countOf(cards)}`);
    if (e) return setError(e);
    setError(null); setSearch(""); update({ give: [], get: [] });
  };

  if (!binders) return store.loadError ? <Problem>{store.loadError}</Problem> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading your collection…</p>;
  const line = (c: CollectionCard, n: number, more: string, less: () => void, plus: (() => void) | null, extra?: React.ReactNode) => (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={cardImage(c.id, "small")} alt="" className="w-10 shrink-0 h-fit aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
      <div className="min-w-0 flex-1">
        <p className="flex justify-between gap-2"><span className="font-medium min-w-0 break-words">{n > 1 && `${n}× `}{c.n}</span><span className="shrink-0 tabular-nums font-semibold">{worth(c) !== null ? formatPrice(worth(c)! * n) : "No price"}</span></p>
        <p className="text-xs text-paper-600 dark:text-paper-300">{c.s.toUpperCase()} #{c.cn}{c.f ? `, ${c.f}` : ""}{aboutCopy(c) && `, ${aboutCopy(c)}`}{more}</p>
        <div className="flex flex-wrap gap-1.5 mt-1.5">
          <button type="button" onClick={less} aria-label={`${n > 1 ? "One less" : "Take out"} ${c.n}`} className={neutralBtn}>{n > 1 ? "−1" : <X className="w-4 h-4" aria-hidden />}</button>
          {plus && <button type="button" onClick={plus} aria-label={`One more ${c.n}`} className={neutralBtn}>+1</button>}
          {extra}
        </div>
      </div>
    </>
  );
  return (
    <>
      <Link href="/collection" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Collection</Link>
      <h1 className="text-3xl font-brand font-bold mb-5"><span className="washi">Trade</span></h1>
      <div className="grid md:grid-cols-2 gap-8">
        <section>
          <h2 className="flex justify-between gap-3 text-lg font-semibold mb-3"><span>You give</span><span className="tabular-nums">{formatPrice(out)}</span></h2>
          <input type="search" aria-label="Find a card in your collection" value={search} onChange={e => setSearch(e.target.value)} placeholder="Find a card in your collection" className={inputCls} />
          {matches.length > 0 && (
            <ul className="mt-2 rounded-xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 divide-y divide-paper-100 dark:divide-paper-800">
              {matches.map(m => <li key={`${m.from}/${m.key}`}><button type="button" onClick={() => { update({ give: [...give.map(({ from, key, q }) => ({ from, key, q })), { from: m.from, key: m.key, q: 1 }] }); setSearch(""); }} className="w-full px-3 py-2.5 flex justify-between gap-3 text-left hover:bg-paper-100 dark:hover:bg-paper-800"><span className="min-w-0"><span className="block font-medium truncate">{m.c.n}</span><span className="block text-xs text-paper-600 dark:text-paper-300">{m.c.s.toUpperCase()} #{m.c.cn}{m.c.f ? `, ${m.c.f}` : ""}, {m.c.q} in {m.binder}</span></span><span className="shrink-0 tabular-nums">{worth(m.c) !== null ? formatPrice(worth(m.c)!) : ""}</span></button></li>)}
            </ul>
          )}
          <ul className="divide-y divide-paper-200 dark:divide-paper-800">{give.map(g => <li key={`${g.from}/${g.key}`} className="flex gap-3 py-3">{line(g.c, g.q, `, from ${g.binder}`, () => setGive(g, -1), g.q < g.c.q ? () => setGive(g, 1) : null)}</li>)}</ul>
        </section>
        <section>
          <h2 className="flex justify-between gap-3 text-lg font-semibold mb-3"><span>You get</span><span className="tabular-nums">{formatPrice(back)}</span></h2>
          <button type="button" onClick={() => setAdding(true)} className={neutralBtn}><Plus className="w-4 h-4" aria-hidden /> Add a card</button>
          <ul className="divide-y divide-paper-200 dark:divide-paper-800">{trade.get.map((c, i) => <li key={`${c.id}-${i}`} className="flex gap-3 py-3">{line(c, c.q, "", () => setGet(i, { q: c.q - 1 }), () => setGet(i, { q: c.q + 1 }),
            c.finishes.length > 1 && <button type="button" aria-pressed={!!c.f} onClick={() => setGet(i, { f: c.f ? undefined : c.finishes.includes("foil") ? "foil" : "etched" })} className={neutralBtn}>{c.f ? "Foil" : "Normal"}</button>)}</li>)}</ul>
        </section>
      </div>
      {(give.length > 0 || trade.get.length > 0) && (
        <div className="mt-6 pt-5 border-t border-paper-200 dark:border-paper-800">
          <p className="text-lg font-semibold">{Math.abs(diff) < 0.005 ? "An even trade." : diff > 0 ? `You come out ${formatPrice(diff)} ahead.` : `You give ${formatPrice(-diff)} more than you get.`}</p>
          <p className="text-sm text-paper-600 dark:text-paper-300">By TCGplayer market price. Condition isn&apos;t taken into account.{unpriced > 0 && ` ${plural(unpriced, "card has", "cards have")} no price.`}</p>
          <div className="flex flex-wrap items-end gap-3 mt-4">
            {trade.get.length > 0 && binders.length > 0 && <div className="min-w-56"><label className={labelCls} htmlFor="trade-to">Put the new cards in</label><select id="trade-to" value={to?.id ?? ""} onChange={e => update({ to: e.target.value })} className={inputCls}><BinderOptions binders={binders.filter(b => !isList(b))} /></select></div>}
            <button type="button" onClick={record} className={primaryBtn}>Record the trade</button>
            <button type="button" onClick={() => update({ give: [], get: [] })} className={quietBtn}>Clear</button>
          </div>
        </div>
      )}
      {error && <Problem>{error}</Problem>}
      <div className="sticky bottom-3 z-40 mt-6"><StoreNotice store={store} /></div>
      {adding && <Dialog title="A card you get" wide onClose={() => setAdding(false)}><PrintingPicker onPick={p => {
        update({ get: [...trade.get, { id: p.id, n: p.n, s: p.s, sn: p.sn, cn: p.cn, r: p.r, q: 1, a: todayDate(), f: p.finishes.includes("nonfoil") ? undefined : p.finishes.includes("foil") ? "foil" : "etched", finishes: p.finishes }] });
        setAdding(false);
      }} /></Dialog>}
    </>
  );
}
