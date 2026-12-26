"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Minus, Plus, Search, Send } from "lucide-react";
import { countOf } from "@/lib/collection";
import { cardPrice, formatPrice, pricePrintings, type PriceRows } from "@/lib/cardPrices";
import { MAX_WANTED, packWanted, type TradeBinder, type TradeCard } from "@/lib/tradeBinder";
import { inputCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { Dialog, aboutCopy, cardImage, plural } from "../collection/ui";

const PAGE = 60;
const COLORS: Record<string, string> = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", M: "Multicolor", C: "Colorless" };
const RARITY: Record<string, string> = { M: "Mythic", R: "Rare", U: "Uncommon", C: "Common" };
const about = (c: TradeCard) => [c.f && (c.f === "etched" ? "Etched foil" : "Foil"), aboutCopy(c)].filter(Boolean).join(", ");

/** A shared trade binder: flip through it, pick what you want, and send the list. */
export function TradeBinderView({ binder }: { binder: TradeBinder }) {
  const { cards } = binder, KEEP = `ccs-want-${binder.id}`;
  const [rows, setRows] = useState<PriceRows>({}), [progress, setProgress] = useState<{ done: number; total: number } | null>(null), [failed, setFailed] = useState(false);
  const [query, setQuery] = useState(""), [color, setColor] = useState(""), [rarity, setRarity] = useState(""), [sort, setSort] = useState<"name" | "price">("name");
  const [shown, setShown] = useState(PAGE), [open, setOpen] = useState<string | null>(null), [reviewing, setReviewing] = useState(false), [copied, setCopied] = useState(false);
  const [want, setWant] = useState<Record<string, number>>({});
  // eslint-disable-next-line react-hooks/set-state-in-effect -- read from this browser's storage
  useEffect(() => { try { setWant(JSON.parse(localStorage.getItem(KEEP) ?? "{}")); } catch { /* private mode */ } }, [KEEP]);
  // Colors come with the prices, so they are asked for either way
  useEffect(() => {
    const stop = new AbortController();
    pricePrintings([...new Set(cards.map(c => c.id))], (done, total) => setProgress(total && done < total ? { done, total } : null), stop.signal)
      .then(r => { if (!stop.signal.aborted) { setRows(r.rows); setFailed(!r.complete); setProgress(null); } }, () => { if (!stop.signal.aborted) { setFailed(true); setProgress(null); } });
    return () => stop.abort();
  }, [cards]);

  const price = (c: TradeCard) => (binder.prices ? cardPrice(rows, c) : null);
  const colorOf = (c: TradeCard) => { const x = rows[c.id]?.[3]; return x === undefined ? "" : x.length > 1 ? "M" : x || "C"; };
  const q = query.trim().toLowerCase();
  const list = cards.filter(c => (!q || c.n.toLowerCase().includes(q) || c.sn.toLowerCase().includes(q) || c.s === q) && (!color || colorOf(c) === color) && (!rarity || c.r === rarity));
  if (sort === "price") list.sort((a, b) => (price(b) ?? -1) - (price(a) ?? -1));
  const wanted = cards.flatMap(c => { const n = Math.min(want[c.k] ?? 0, c.q); return n > 0 ? [{ c, n }] : []; });
  const put = (c: TradeCard, n: number) => {
    const next = Object.fromEntries(wanted.map(w => [w.c.k, w.n]));
    if (n > 0) next[c.k] = Math.min(n, c.q); else delete next[c.k];
    setWant(next); setCopied(false);
    try { localStorage.setItem(KEEP, JSON.stringify(next)); } catch { /* private mode */ }
  };
  const full = wanted.length >= MAX_WANTED, total = wanted.reduce((n, w) => n + (price(w.c) ?? 0) * w.n, 0), copies = wanted.reduce((n, w) => n + w.n, 0);
  const message = () => `I'd like to trade for:\n${wanted.map(({ c, n }) => `${n} ${c.n} (${c.s.toUpperCase()}) ${c.cn}${about(c) ? `, ${about(c)}` : ""}`).join("\n")}\n\nOpen as a trade: ${window.location.origin}/collection/trade?give=${packWanted(wanted.map(w => ({ k: w.c.k, q: w.n })))}`;
  const copy = async () => { try { await navigator.clipboard.writeText(message()); setCopied(true); } catch { window.prompt("Copy this list:", message()); } };
  const send = async () => {
    if (!navigator.share) return copy();
    try { await navigator.share({ text: message() }); } catch (e) { if ((e as Error).name !== "AbortError") await copy(); }
  };
  const stepper = (c: TradeCard) => {
    const n = Math.min(want[c.k] ?? 0, c.q);
    return n ? (
      <div className="flex items-center justify-between rounded-lg bg-sakura-100 dark:bg-sakura-950 text-sakura-900 dark:text-sakura-100">
        <button type="button" onClick={() => put(c, n - 1)} aria-label={`${n > 1 ? "One less" : "Take off"} ${c.n}`} className="p-2.5 rounded-lg hover:bg-sakura-200 dark:hover:bg-sakura-900"><Minus className="w-4 h-4" aria-hidden /></button>
        <span className="text-sm font-semibold tabular-nums">{c.q > 1 ? `${n} of ${c.q}` : "Wanted"}</span>
        <button type="button" onClick={() => put(c, n + 1)} disabled={n >= c.q} aria-label={`One more ${c.n}`} className="p-2.5 rounded-lg hover:bg-sakura-200 dark:hover:bg-sakura-900 disabled:opacity-30"><Plus className="w-4 h-4" aria-hidden /></button>
      </div>
    ) : <button type="button" onClick={() => put(c, 1)} disabled={full} aria-label={`I want ${c.n}`} className={`${neutralBtn} w-full`}><Plus className="w-4 h-4" aria-hidden /> I want this</button>;
  };
  const look = cards.find(c => c.k === open);

  return (
    <>
      <h1 className="text-3xl font-brand font-bold mb-2 break-words"><span className="washi">{binder.title}</span></h1>
      <p className="text-paper-600 dark:text-paper-300">{plural(countOf(cards), "card")} for trade. Pick the ones you want, then send the list.</p>
      {binder.note && <p className="mt-3 max-w-prose whitespace-pre-line break-words">{binder.note}</p>}
      {!cards.length ? <p className="mt-8 text-lg">There&apos;s nothing in here to trade right now. Check back later.</p> : (
        <>
          <div className="flex flex-wrap gap-2 mt-6 mb-2">
            <div className="relative flex-1 basis-60">
              <Search className="absolute left-3 top-3 w-4 h-4 text-paper-500 dark:text-paper-400 pointer-events-none" aria-hidden />
              <input type="search" value={query} onChange={e => { setQuery(e.target.value); setShown(PAGE); }} aria-label="Search by card or set" placeholder="Search by card or set" className={`${inputCls} pl-9`} />
            </div>
            <select aria-label="Color" value={color} onChange={e => { setColor(e.target.value); setShown(PAGE); }} disabled={!Object.keys(rows).length} className={`${inputCls} !w-auto`}><option value="">Any color</option>{Object.entries(COLORS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <select aria-label="Rarity" value={rarity} onChange={e => { setRarity(e.target.value); setShown(PAGE); }} className={`${inputCls} !w-auto`}><option value="">Any rarity</option>{Object.entries(RARITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            {binder.prices && <select aria-label="Sort" value={sort} onChange={e => setSort(e.target.value as typeof sort)} className={`${inputCls} !w-auto`}><option value="name">By name</option><option value="price">Highest price first</option></select>}
          </div>
          <p role="status" className="min-h-5 text-sm text-paper-600 dark:text-paper-300">
            {progress ? `Getting ${binder.prices ? "prices" : "colors"}: ${progress.done.toLocaleString("en-US")} of ${progress.total.toLocaleString("en-US")}` : failed ? `Some ${binder.prices ? "prices" : "colors"} couldn't be loaded. Reload to try again.` : list.length < cards.length ? `${plural(list.length, "match", "matches")}` : ""}
          </p>
          <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-x-3 gap-y-6 mt-3">
            {list.slice(0, shown).map(c => (
              <li key={c.k} className="flex flex-col gap-2 min-w-0">
                <button type="button" onClick={() => setOpen(c.k)} aria-label={`Look at ${c.n}`} className="rounded-[4.5%/3.2%]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={cardImage(c.id, "normal")} alt="" loading="lazy" className={`w-full aspect-[488/680] rounded-[4.5%/3.2%] bg-paper-200 dark:bg-paper-800 ${want[c.k] ? "ring-4 ring-sakura-500" : ""}`} />
                </button>
                <div className="flex-1 min-w-0">
                  <p className="flex justify-between gap-2 text-sm"><span className="font-semibold min-w-0 break-words">{c.q > 1 && `${c.q}× `}{c.n}</span>{price(c) !== null && <span className="shrink-0 tabular-nums font-semibold">{formatPrice(price(c)!)}</span>}</p>
                  <p className="text-xs text-paper-600 dark:text-paper-300">{c.s.toUpperCase()} #{c.cn}{about(c) && <>, <span className={c.f ? "font-semibold text-sakura-700 dark:text-sakura-300" : ""}>{about(c)}</span></>}</p>
                </div>
                {stepper(c)}
              </li>
            ))}
          </ul>
          {!list.length && <p className="py-8">No cards match. Try a different search.</p>}
          {list.length > shown && <div className="mt-8 text-center"><button type="button" onClick={() => setShown(n => n + PAGE * 2)} className={neutralBtn}>Show more ({(list.length - shown).toLocaleString("en-US")} left)</button></div>}
          {binder.prices && <p className="mt-8 text-xs text-paper-600 dark:text-paper-300">Prices are TCGplayer market prices from Scryfall for each printing and finish, refreshed daily. Condition and language aren&apos;t taken into account.</p>}
        </>
      )}
      {wanted.length > 0 && (
        <div className="sticky bottom-3 z-40 mt-6 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl shadow-lg border border-paper-200 dark:border-paper-700 bg-white dark:bg-paper-900">
          <p className="text-sm tabular-nums"><span className="font-semibold">{plural(copies, "card")}</span>{total > 0 && `, ${formatPrice(total)}`}{full && <span className="block text-xs">That&apos;s the most one list holds.</span>}</p>
          <button type="button" onClick={() => { setCopied(false); setReviewing(true); }} className={primaryBtn}>Review and send</button>
        </div>
      )}
      {look && (
        <Dialog title={look.n} onClose={() => setOpen(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cardImage(look.id, "large")} alt="" className="w-full max-w-sm mx-auto aspect-[488/680] rounded-[4.5%/3.2%] bg-paper-200 dark:bg-paper-800" />
          <p className="mt-4 text-sm">{look.sn} #{look.cn}{about(look) && `, ${about(look)}`}{look.q > 1 && `, ${look.q} copies`}{price(look) !== null && <span className="font-semibold">, {formatPrice(price(look)!)}{look.q > 1 && " each"}</span>}</p>
          <div className="mt-3 max-w-60">{stepper(look)}</div>
        </Dialog>
      )}
      {reviewing && (
        <Dialog title="Cards you want" onClose={() => setReviewing(false)} footer={wanted.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void send()} className={primaryBtn}><Send className="w-4 h-4" aria-hidden /> Send the list</button>
            <button type="button" onClick={() => void copy()} className={quietBtn}>{copied ? <Check className="w-4 h-4" aria-hidden /> : <Copy className="w-4 h-4" aria-hidden />} <span aria-live="polite">{copied ? "Copied" : "Copy"}</span></button>
          </div>
        )}>
          {wanted.length ? (
            <>
              <ul className="divide-y divide-paper-100 dark:divide-paper-800">
                {wanted.map(({ c, n }) => (
                  <li key={c.k} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="min-w-0"><span className="block font-medium break-words">{n > 1 && `${n}× `}{c.n}</span><span className="block text-xs text-paper-600 dark:text-paper-300">{c.s.toUpperCase()} #{c.cn}{about(c) && `, ${about(c)}`}{price(c) !== null && `, ${formatPrice(price(c)! * n)}`}</span></span>
                    <button type="button" onClick={() => put(c, 0)} aria-label={`Take off ${c.n}`} className={`${neutralBtn} shrink-0`}>Take off</button>
                  </li>
                ))}
              </ul>
              {total > 0 && <p className="mt-3 font-semibold tabular-nums">{formatPrice(total)} in all</p>}
              <p className="mt-3 text-sm text-paper-600 dark:text-paper-300">Nothing is held for you, and nothing is sent until you send it yourself: text it, or paste it wherever you talk.</p>
            </>
          ) : <p>Nothing picked yet.</p>}
        </Dialog>
      )}
    </>
  );
}
