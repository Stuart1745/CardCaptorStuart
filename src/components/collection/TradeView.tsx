"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { ArrowLeft, Loader2, Pencil, Plus, ScanLine, X } from "lucide-react";
import { addTo, countOf, isList, rowKey, type CollectionCard } from "@/lib/collection";
import { cardPrice, formatPrice, pricePrintings, type PriceRows } from "@/lib/cardPrices";
import { addGot, evenUp, extraName, extrasWorth, linesText, linesWorth, type Extra, type Got, type PastTrade, type Side } from "@/lib/trade";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { RANGES, rangePrice, tcgRangesOf, type RangeKind, type RangeRows } from "@/lib/tcgRange";
import type { PriceKind } from "@/lib/storePrices";
import { findWanted, readWanted, type TradeShare } from "@/lib/tradeBinder";
import { ExtraDialog } from "./ExtraDialog";
import { PrintingPicker } from "./PrintingPicker";
import { ShareTrades } from "./ShareTrades";
import { OfflineNote, StoreNotice } from "./StoreNotice";
import { BinderOptions, Dialog, Problem, aboutCopy, cardImage, plural, todayDate } from "./ui";
import { useStorePrices } from "./useStorePrices";
import { useCollection, type CollectionApi } from "./useCollection";

type Give = { from: string; key: string; q: number };
type By = PriceKind | RangeKind;
interface Trade { give: Give[]; get: Got[]; extras: Extra[]; to: string; /** Which price the cards are at; `their` only when the other side's differs */ by: By; their?: By }
const KEEP = "ccs-trade", EMPTY: Trade = { give: [], get: [], extras: [], to: "", by: "market" };
const ScanView = dynamic(() => import("../scan/ScanView").then(m => m.ScanView), { loading: () => <p role="status">Opening the scanner…</p> });

/** Weigh up a trade by today's prices, then record it: your cards leave, theirs come in. */
export function TradeView({ api }: { api: CollectionApi | null }) {
  const store = useCollection(api), { binders, change } = store;
  const [trade, setTrade] = useState<Trade>(EMPTY);
  const [rows, setRows] = useState<PriceRows>({});
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false), [scanning, setScanning] = useState(false);
  const [extra, setExtra] = useState<{ side: Side; was?: Extra } | null>(null);
  const [past, setPast] = useState<PastTrade[]>([]);
  /** The one just recorded, to put back if it is undone or refused */
  const last = useRef<{ id: string; trade: Trade } | null>(null);
  useEffect(() => { let on = true; void api?.trades?.load().then(l => { if (on) setPast(l); }).catch(() => {}); return () => { on = false; }; }, [api]);
  const [error, setError] = useState<string | null>(null);
  /* eslint-disable-next-line react-hooks/set-state-in-effect -- read from this browser's storage */
  useEffect(() => { try { setTrade({ ...EMPTY, ...JSON.parse(localStorage.getItem(KEEP) ?? "{}") }); } catch { /* private mode */ } }, []);
  // undefined until it is known
  const [share, setShare] = useState<TradeShare | null | undefined>(api?.share ? undefined : null);
  useEffect(() => { let on = true; void api?.share?.load().then(s => { if (on) setShare(s); }, () => { if (on) setShare(null); }); return () => { on = false; }; }, [api]);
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
  const stores = useStorePrices(api, ids, rows), storeName = stores.rates?.name || "Your store";
  const BY: Record<By, string> = { market: "TCGplayer market", low: "TCGplayer low", mid: "TCGplayer middle", high: "TCGplayer high", cash: `${storeName}, cash`, credit: `${storeName}, trade-in credit`, kingdom: "Card Kingdom sells for", kingdomPays: "Card Kingdom pays" };
  const [ranges, setRanges] = useState<RangeRows>({}), [noRanges, setNoRanges] = useState(false);
  const ranged = [trade.by, trade.their].some(b => (RANGES as readonly string[]).includes(b ?? "")), sets = [...give.map(g => g.c), ...trade.get, ...matches.map(m => m.c)].filter(c => !(c.id in ranges)).map(c => `${c.id} ${c.s}`).join();
  useEffect(() => {
    if (!ranged || !sets) return;
    let on = true;
    const t = setTimeout(() => void tcgRangesOf(sets.split(",").map(x => ({ id: x.slice(0, 36), s: x.slice(37) }))).then(r => { if (on) { setRanges(now => ({ ...now, ...r })); setNoRanges(false); } }).catch(() => { if (on) setNoRanges(true); }), 300);
    return () => { on = false; clearTimeout(t); };
  }, [ranged, sets]);
  const market = (c: CollectionCard) => cardPrice(rows, c);
  const priceAt = (by: By, c: CollectionCard) => (by === "low" || by === "mid" || by === "high" ? rangePrice(ranges, by, c) : stores.by(by, c));
  const worthOf = (side: Side) => (c: CollectionCard) => priceAt(side === "get" ? trade.their ?? trade.by : trade.by, c);
  const mineAt = worthOf("give"), theirsAt = worthOf("get");
  const out = give.reduce((n, g) => n + (mineAt(g.c) ?? 0) * g.q, extrasWorth(trade.extras, "give")), back = trade.get.reduce((n, c) => n + (theirsAt(c) ?? 0) * c.q, extrasWorth(trade.extras, "get")), diff = back - out;
  const unpriced = give.filter(g => mineAt(g.c) === null).length + trade.get.filter(c => theirsAt(c) === null).length;
  const setGive = (g: Give, by: number) => update({ give: give.map(x => ({ from: x.from, key: x.key, q: x.from === g.from && x.key === g.key ? x.q + by : x.q })).filter(x => x.q > 0) });
  const setGet = (i: number, c: Partial<CollectionCard>) => update({ get: trade.get.map((x, k) => (k === i ? { ...x, ...c } : x)).filter(x => x.q > 0) });
  const to = binders?.find(b => b.id === trade.to) ?? binders?.find(b => !isList(b) && b.kind !== "deck");

  // Opened from the list a friend sent: what they want goes on your side
  const router = useRouter(), here = usePathname(), asked = useSearchParams().get("give"), [from, setFrom] = useState<string | null>(null);
  useEffect(() => {
    if (!asked || !binders || share === undefined) return;
    const wanted = readWanted(asked), found = findWanted(wanted, binders, share?.binders ?? []), copies = found.give.reduce((n, g) => n + g.q, 0);
    router.replace(here);
    if (copies) setTrade(v => { const n = { ...v, give: found.give }; try { localStorage.setItem(KEEP, JSON.stringify(n)); } catch { /* private mode */ } return n; });
    setFrom(!wanted.length ? "That link didn't have any cards in it." : `${copies ? `${plural(copies, "card")} from the list you were sent ${copies === 1 ? "is" : "are"} on your side.` : "None of the cards in that list are in your collection now."}${copies && found.short ? ` ${plural(found.short, "copy is", "copies are")} no longer in your collection.` : ""}`);
  }, [asked, binders, share, router, here]);

  const forget = (id: string) => { setPast(l => l.filter(t => t.id !== id)); void api?.trades?.remove(id).catch(() => {}); };
  const putBack = () => { const l = last.current; last.current = null; if (l) { forget(l.id); update(l.trade); } };
  const refused = !!store.notice?.bad && !store.notice.late;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- answers what the server said
    if (refused) putBack();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a change is refused
  }, [refused]);
  const record = () => {
    if (!to && trade.get.length) return setError("Make a binder first, for the cards you get.");
    const cards = trade.get.map((c): CollectionCard => { const card: CollectionCard & { finishes?: string[] } = { ...c, a: todayDate(), p: market(c) ?? undefined }; delete card.finishes; return card; });
    const about = (c: CollectionCard) => [`${c.s.toUpperCase()} #${c.cn}`, c.f, aboutCopy(c)].filter(Boolean).join(", ");
    const others = (side: Side) => trade.extras.filter(x => x.side === side).map(x => ({ q: x.q, name: extraName(x), about: "", each: x.each }));
    const done: PastTrade = {
      id: crypto.randomUUID(), at: new Date().toISOString(),
      give: [...give.map(g => ({ q: g.q, name: g.c.n, about: about(g.c), each: mineAt(g.c) })), ...others("give")],
      get: [...trade.get.map(c => ({ q: c.q, name: c.n, about: about(c), each: theirsAt(c) })), ...others("get")],
      ...(trade.by === "market" && (trade.their ?? "market") === "market" ? {} : { by: trade.their && trade.their !== trade.by ? `yours at ${BY[trade.by]}, theirs at ${BY[trade.their]}` : BY[trade.by] }),
    };
    const e = !give.length && !cards.length ? null : change([...(give.length ? [{ op: "remove" as const, picks: give.map(({ from, key, q }) => ({ from, key, q })) }] : []), ...(cards.length ? [{ op: "add" as const, to: to!.id, cards }] : [])],
      `Traded ${plural(give.reduce((n, g) => n + g.q, 0), "card")} for ${countOf(cards)}`);
    if (e) return setError(e);
    if (!give.length && !cards.length) store.setNotice({ text: "Recorded the trade" });
    last.current = { id: done.id, trade };
    setPast(l => [done, ...l]);
    void api?.trades?.save(done).catch(() => setError("The trade went through, but it couldn't be added to your past trades."));
    setError(null); setSearch(""); update({ give: [], get: [], extras: [] });
  };

  if (!binders) return store.loadError ? <Problem>{store.loadError}</Problem> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading your collection…</p>;
  const line = (worth: (c: CollectionCard) => number | null, c: CollectionCard, n: number, more: string, less: () => void, plus: (() => void) | null, extra?: React.ReactNode) => (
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
  const others = (side: Side) => trade.extras.filter(x => x.side === side).map(x => (
    <li key={x.id} className="py-3">
      <p className="flex justify-between gap-2"><span className="font-medium min-w-0 break-words">{x.q > 1 && `${x.q}× `}{extraName(x)}</span><span className="shrink-0 tabular-nums font-semibold">{formatPrice(x.each * x.q)}</span></p>
      <div className="flex gap-1.5 mt-1.5">
        <button type="button" onClick={() => update({ extras: trade.extras.filter(y => y.id !== x.id) })} aria-label={`Take out ${extraName(x)}`} className={neutralBtn}><X className="w-4 h-4" aria-hidden /></button>
        <button type="button" onClick={() => setExtra({ side, was: x })} aria-label={`Change ${extraName(x)}`} className={neutralBtn}><Pencil className="w-4 h-4" aria-hidden /></button>
      </div>
    </li>
  ));
  const priceMenu = (id: string, label: string, value: By, set: (b: By) => void) => (
    <div className="min-w-56"><label className={labelCls} htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={e => set(e.target.value as By)} className={inputCls}>
        <optgroup label="TCGplayer">{(["market", "low", "mid", "high"] as const).map(b => <option key={b} value={b}>{BY[b]}</option>)}</optgroup>
        <optgroup label={stores.rates ? storeName : "Your store: add its rates in Collection first"}>{(["cash", "credit"] as const).map(b => <option key={b} value={b} disabled={!stores.rates}>{BY[b]}</option>)}</optgroup>
        <optgroup label="Card Kingdom">{(["kingdom", "kingdomPays"] as const).map(b => <option key={b} value={b} disabled={!stores.kingdom && value !== b}>{BY[b]}</option>)}</optgroup>
      </select>
    </div>
  );
  const addOther = (side: Side) => <button type="button" onClick={() => setExtra({ side })} className={neutralBtn}><Plus className="w-4 h-4" aria-hidden /> Cash or another item</button>;
  if (scanning) return (
    <>
      <button type="button" onClick={() => setScanning(false)} className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Back to the trade</button>
      <h1 className="text-2xl font-brand font-bold mb-4">Scan the cards you get</h1>
      <ScanView api={api} into={{ pile: "trade", label: "the trade", done: cards => { update({ get: addGot(trade.get, cards) }); setScanning(false); } }} />
    </>
  );
  return (
    <>
      <Link href="/collection" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Collection</Link>
      <OfflineNote store={store} />
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h1 className="text-3xl font-brand font-bold"><span className="washi">Trade</span></h1>
        {api?.share && share !== undefined && <ShareTrades api={api.share} binders={binders} share={share} onChange={setShare} />}
      </div>
      {from && <p role="status" className="mb-4">{from}</p>}
      <div className="flex flex-wrap items-end gap-3 mb-6">
        {priceMenu("trade-by", trade.their === undefined ? "Value cards at" : "Value yours at", trade.by, by => update({ by }))}
        {trade.their !== undefined && priceMenu("trade-their", "Value theirs at", trade.their, their => update({ their }))}
        <button type="button" onClick={() => update({ their: trade.their === undefined ? trade.by : undefined })} className={quietBtn}>{trade.their === undefined ? "Use a different price for theirs" : "Same price for both"}</button>
        {noRanges && ranged && <div className="basis-full"><Problem>TCGplayer&apos;s low and high prices couldn&apos;t be reached. Try again in a minute.</Problem></div>}
        {[trade.by, trade.their].includes("high") && <p className="basis-full text-sm text-paper-600 dark:text-paper-300">High is the most any seller asks, so one odd listing can make it far too much.</p>}
      </div>
      <div className="grid md:grid-cols-2 gap-8">
        <section>
          <h2 className="flex justify-between gap-3 text-lg font-semibold mb-3"><span>You give</span><span className="tabular-nums">{formatPrice(out)}</span></h2>
          <input type="search" aria-label="Find a card in your collection" value={search} onChange={e => setSearch(e.target.value)} placeholder="Find a card in your collection" className={inputCls} />
          {matches.length > 0 && (
            <ul className="mt-2 rounded-xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 divide-y divide-paper-100 dark:divide-paper-800">
              {matches.map(m => <li key={`${m.from}/${m.key}`}><button type="button" onClick={() => { update({ give: [...give.map(({ from, key, q }) => ({ from, key, q })), { from: m.from, key: m.key, q: 1 }] }); setSearch(""); }} className="w-full px-3 py-2.5 flex justify-between gap-3 text-left hover:bg-paper-100 dark:hover:bg-paper-800"><span className="min-w-0"><span className="block font-medium truncate">{m.c.n}</span><span className="block text-xs text-paper-600 dark:text-paper-300">{m.c.s.toUpperCase()} #{m.c.cn}{m.c.f ? `, ${m.c.f}` : ""}, {m.c.q} in {m.binder}</span></span><span className="shrink-0 tabular-nums">{mineAt(m.c) !== null ? formatPrice(mineAt(m.c)!) : ""}</span></button></li>)}
            </ul>
          )}
          <ul className="divide-y divide-paper-200 dark:divide-paper-800">{give.map(g => <li key={`${g.from}/${g.key}`} className="flex gap-3 py-3">{line(mineAt, g.c, g.q, `, from ${g.binder}`, () => setGive(g, -1), g.q < g.c.q ? () => setGive(g, 1) : null)}</li>)}{others("give")}</ul>
          <div className="mt-3">{addOther("give")}</div>
        </section>
        <section>
          <h2 className="flex justify-between gap-3 text-lg font-semibold mb-3"><span>You get</span><span className="tabular-nums">{formatPrice(back)}</span></h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setScanning(true)} className={primaryBtn}><ScanLine className="w-4 h-4" aria-hidden /> Scan cards</button>
            <button type="button" onClick={() => setAdding(true)} className={neutralBtn}><Plus className="w-4 h-4" aria-hidden /> Add a card</button>
            {addOther("get")}
          </div>
          <ul className="divide-y divide-paper-200 dark:divide-paper-800">{trade.get.map((c, i) => <li key={`${c.id}-${i}`} className="flex gap-3 py-3">{line(theirsAt, c, c.q, "", () => setGet(i, { q: c.q - 1 }), () => setGet(i, { q: c.q + 1 }),
            c.finishes.length > 1 && <button type="button" aria-pressed={!!c.f} onClick={() => setGet(i, { f: c.f ? undefined : c.finishes.includes("foil") ? "foil" : "etched" })} className={neutralBtn}>{c.f ? "Foil" : "Normal"}</button>)}</li>)}{others("get")}</ul>
        </section>
      </div>
      {(give.length > 0 || trade.get.length > 0 || trade.extras.length > 0) && (
        <div className="mt-6 pt-5 border-t border-paper-200 dark:border-paper-800">
          <p className="text-lg font-semibold">{Math.abs(diff) < 0.005 ? "An even trade." : diff > 0 ? `You come out ${formatPrice(diff)} ahead.` : `You give ${formatPrice(-diff)} more than you get.`}</p>
          <p className="text-sm text-paper-600 dark:text-paper-300">{([trade.by, trade.their ?? trade.by].some(b => b !== "cash" && b !== "credit")) && "Condition isn't taken into account."}{unpriced > 0 && ` ${plural(unpriced, "card has", "cards have")} no price.`}</p>
          {Math.abs(diff) >= 0.005 && <button type="button" onClick={() => update({ extras: evenUp(trade.extras, out, back, crypto.randomUUID()) })} className={`${neutralBtn} mt-3`}>Even it up with cash</button>}
          <div className="flex flex-wrap items-end gap-3 mt-4">
            {trade.get.length > 0 && binders.length > 0 && <div className="min-w-56"><label className={labelCls} htmlFor="trade-to">Put the new cards in</label><select id="trade-to" value={to?.id ?? ""} onChange={e => update({ to: e.target.value })} className={inputCls}><BinderOptions binders={binders.filter(b => !isList(b))} /></select></div>}
            <button type="button" onClick={record} className={primaryBtn}>Record the trade</button>
            <button type="button" onClick={() => update({ give: [], get: [], extras: [] })} className={quietBtn}>Clear</button>
          </div>
        </div>
      )}
      {error && <Problem>{error}</Problem>}
      <div className="sticky bottom-3 z-40 mt-6"><StoreNotice store={store} onUndo={putBack} /></div>
      {past.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold mb-1">Past trades</h2>
          <ul className="divide-y divide-paper-200 dark:divide-paper-800">{past.map(t => (
            <li key={t.id}><details className="py-3">
              <summary className="cursor-pointer"><span className="font-medium">{new Date(t.at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>: gave {formatPrice(linesWorth(t.give))}, got {formatPrice(linesWorth(t.get))}
                <span className="block text-sm text-paper-600 dark:text-paper-300">{linesText(t.give)} for {linesText(t.get)}{t.by && ` (${t.by})`}</span></summary>
              <div className="grid sm:grid-cols-2 gap-4 mt-3 text-sm">{([["You gave", t.give], ["You got", t.get]] as const).map(([title, lines]) => (
                <div key={title}><h3 className="font-semibold">{title}</h3><ul>{lines.map((l, i) => <li key={i} className="flex justify-between gap-3 py-1"><span className="min-w-0">{l.q > 1 && `${l.q}× `}{l.name}{l.about && <span className="text-paper-600 dark:text-paper-300"> {l.about}</span>}</span><span className="tabular-nums">{l.each === null ? "No price" : formatPrice(l.each * l.q)}</span></li>)}</ul></div>
              ))}</div>
              <button type="button" onClick={() => forget(t.id)} className={`${quietBtn} -ml-3 mt-1`}>Remove from this list</button>
            </details></li>
          ))}</ul>
        </section>
      )}
      {extra && <ExtraDialog key={extra.was?.id ?? extra.side} side={extra.side} was={extra.was} onClose={() => setExtra(null)} onSave={x => { update({ extras: extra.was ? trade.extras.map(y => (y.id === x.id ? x : y)) : [...trade.extras, x] }); setExtra(null); }} />}
      {adding && <Dialog title="A card you get" wide onClose={() => setAdding(false)}><PrintingPicker onPick={p => {
        update({ get: addGot(trade.get, [{ id: p.id, n: p.n, s: p.s, sn: p.sn, cn: p.cn, r: p.r, q: 1, a: todayDate(), f: p.finishes.includes("nonfoil") ? undefined : p.finishes.includes("foil") ? "foil" : "etched", finishes: p.finishes }]) });
        setAdding(false);
      }} /></Dialog>}
    </>
  );
}
