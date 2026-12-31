"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowLeftRight, Check, ChevronDown, Crown, FolderInput, FolderPlus, Loader2 } from "lucide-react";
import { countOf, isList, newBinderId, type CollectionCard } from "@/lib/collection";
import { cardPrice, formatPrice, knownPrintings, pricePrintings, type PriceRows } from "@/lib/cardPrices";
import { START_STAPLES, chosenStaples, stapleStates } from "@/lib/staples";
import { FILE_ORDERS, fileOrder, homes, isPile, maybeTrade, newHomeName, pilesOf, putAwayOps, rowsOf, stapleBinder, tradeBinder, type Dest, type FileOrder, type Pile, type PileRow, type PutAwayRules } from "@/lib/putAway";
import { track } from "@/lib/usage";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { BinderField, BinderMark, BinderPicker, SetSymbol } from "./BinderPicker";
import { knownRules, useSets, type PutAwayApi } from "./putAwayApi";
import { useStaples } from "./useStaples";
import { OfflineNote, StoreNotice } from "./StoreNotice";
import { Dialog, Problem, aboutCopy, cardImage, plural } from "./ui";
import { useCollection, type CollectionApi } from "./useCollection";

const soft = "text-paper-600 dark:text-paper-300", ORDER = "ccs-file-order", NONE: PileRow[] = [];
/** What is being given another binder: all of a set, or one row */
type Moving = { set: string; name: string } | { row: PileRow };

/** Sort a pile of cards into their binders, one pile for each, to follow while putting the real ones away. */
export function PutAway({ api, own }: { api: CollectionApi; own: PutAwayApi | null }) {
  const store = useCollection(api), { binders, change } = store, sets = useSets();
  const router = useRouter(), asked = useSearchParams().get("from");
  const from = binders?.find(b => b.id === asked && !isList(b)) ?? binders?.find(b => isPile(b) && b.cards.length > 0) ?? binders?.find(isPile);

  const [rules, setRules] = useState<PutAwayRules>(knownRules), [error, setError] = useState<string | null>(null);
  const [wanted, setWanted] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!own) return;
    let live = true;
    void own.rules().then(r => { if (live) setRules(r); }).catch(() => { /* what this browser remembers */ });
    void own.wanted().then(n => { if (live) setWanted(new Set(n)); }).catch(() => {});
    return () => { live = false; };
  }, [own]);
  const setRule = (r: Partial<PutAwayRules>) => { const n = { ...rules, ...r }; setRules(n); void own?.save(n).catch(() => setError("That choice is only remembered on this device: the site couldn't be reached.")); };

  const rows = useMemo(() => (from ? rowsOf(from) : NONE), [from]);
  const [prices, setPrices] = useState<PriceRows | null>(null), [pricing, setPricing] = useState(true);
  const ids = useMemo(() => [...new Set(rows.map(c => c.id))].sort().join(), [rows]);
  useEffect(() => {
    if (!ids) return;
    const stop = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from this browser's storage
    setPrices(knownPrintings());
    pricePrintings(ids.split(","), undefined, stop.signal).then(r => { if (!stop.signal.aborted) { setPrices(r.rows); setPricing(false); } }).catch(() => { if (!stop.signal.aborted) setPricing(false); });
    return () => stop.abort();
  }, [ids]);
  const worth = (cards: CollectionCard[]) => cards.reduce((n, c) => n + (cardPrice(prices, c) ?? 0) * c.q, 0);

  /** Chosen for now, not for next time: by set, and by row */
  const [once, setOnce] = useState<{ sets: Record<string, string>; rows: Record<string, string> }>({ sets: {}, rows: {} });
  const [trade, setTrade] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [order, setOrder] = useState<FileOrder>(() => { try { const o = localStorage.getItem(ORDER) ?? ""; return o in FILE_ORDERS ? o as FileOrder : "number"; } catch { return "number"; } });
  const [moving, setMoving] = useState<Moving | null>(null), [always, setAlways] = useState(true);

  const tradeTo = useMemo((): Dest => { const b = binders && tradeBinder(binders, rules); return b ? { id: b.id, name: b.binder } : { name: "Trade" }; }, [binders, rules]);
  // Staples the staples binder doesn't have yet, once there is such a binder
  const box = useMemo(() => { const b = binders && stapleBinder(binders, rules.staples); return b && b.id !== from?.id ? b : undefined; }, [binders, rules, from]);
  const { all, cycles } = useStaples(!!box), [plain, setPlain] = useState<ReadonlySet<string>>(new Set());
  const staples = useMemo((): Record<string, number> => (!box || !all || !binders ? {} : Object.fromEntries(stapleStates(chosenStaples(all, rules.staples ?? START_STAPLES, cycles ?? []), binders, rules, box)
    .flatMap(x => (x.pull?.from === from?.id && x.pull ? [`${x.pull.from}/${x.pull.key}`] : [])).filter(k => !plain.has(k)).map(k => [k, 1]))), [box, all, cycles, binders, rules, from, plain]);
  const piles = useMemo(() => {
    if (!binders || !from || !sets) return [];
    const at = homes(binders, sets, rules, [from.id]), name = (id: string) => binders.find(b => b.id === id && b.id !== from.id)?.binder;
    const to = (c: PileRow): Dest => {
      const id = [once.rows[c.key], once.sets[c.s], at(c.s, c.sn)].find(x => x && name(x));
      return id ? { id, name: name(id)! } : { name: newHomeName(c.s, c.sn, sets) };
    };
    return pilesOf(rows, to, [{ why: "trade", to: tradeTo, q: trade }, ...(box ? [{ why: "staples" as const, to: { id: box.id, name: box.binder }, q: staples }] : [])]);
  }, [binders, from, sets, rules, rows, once, trade, tradeTo, box, staples]);
  const maybe = useMemo(() => (binders ? maybeTrade(rows, binders, rules, c => cardPrice(prices, c)) : []), [rows, binders, rules, prices]);
  /** Copies in the binders and decks, not counting the ones being put away */
  const have = useMemo(() => {
    const n = new Map<string, number>();
    for (const b of binders ?? []) if (b.id !== from?.id && !isList(b)) for (const c of b.cards) n.set(c.n, (n.get(c.n) ?? 0) + c.q);
    return n;
  }, [binders, from]);
  const wish = useMemo(() => new Set([...wanted, ...(binders ?? []).filter(isList).flatMap(b => b.cards.map(c => c.n))]), [wanted, binders]);

  if (!binders || !sets) return store.loadError && !binders ? <div role="alert" className="space-y-3"><Problem>{store.loadError}</Problem><button type="button" onClick={() => void store.reload()} className={neutralBtn}>Try again</button></div>
    : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading…</p>;

  const away = (list: Pile[]) => {
    const n = countOf(list.flatMap(p => p.cards)), e = change(putAwayOps(list, binders), list.length === 1 ? `Put ${plural(n, "card")} in ${list[0].to.name}` : `Put ${plural(n, "card")} in ${list.length} binders`);
    setError(e);
    if (e) return;
    track("put away", { cards: n, piles: list.length, trade: countOf(list.filter(p => p.why === "trade").flatMap(p => p.cards)), staples: countOf(list.filter(p => p.why === "staples").flatMap(p => p.cards)), made: list.filter(p => !p.to.id).length });
  };
  const count = countOf(rows), compare = fileOrder(order, id => prices?.[id]?.[3]);
  const start = (m: Moving) => { setAlways(true); setError(null); setMoving(m); };
  const send = (id: string) => {
    if (!moving) return;
    if ("row" in moving) setOnce(o => ({ ...o, rows: { ...o.rows, [moving.row.key]: id } }));
    else if (always) { setRule({ homes: { ...rules.homes, [moving.set]: id } }); setOnce(o => { const s = { ...o.sets }; delete s[moving.set]; return { ...o, sets: s }; }); }
    else setOnce(o => ({ ...o, sets: { ...o.sets, [moving.set]: id } }));
    setMoving(null);
  };
  const make = (name: string, then: (id: string) => void) => { const id = newBinderId(name, binders.map(b => b.id)), e = change([{ op: "create", id, name }], `Made ${name.trim()}`); if (!e) then(id); return e; };
  const about = (c: PileRow) => {
    const n = have.get(c.n) ?? 0;
    return (
      <span className={`block text-xs ${soft}`}>
        {c.f && <span className="mr-1.5 font-semibold text-sakura-700 dark:text-sakura-300">{c.f === "etched" ? "Etched" : "Foil"}</span>}
        {c.s.toUpperCase()} #{c.cn}{aboutCopy(c) && `, ${aboutCopy(c)}`}, {n ? `you have ${n} more` : "your first"}
        {wish.has(c.n) && <span className="block font-semibold text-sakura-700 dark:text-sakura-300">On your want list</span>}
      </span>
    );
  };
  const line = (c: PileRow, q: number, action: React.ReactNode) => {
    const price = cardPrice(prices, c);
    return (
      <li key={c.key} className="flex items-center gap-3 py-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cardImage(c.id, "small")} alt="" loading="lazy" className="w-10 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
        <span className="flex-1 min-w-0"><span className="block font-medium leading-snug">{q > 1 && <span className="tabular-nums">{q}× </span>}{c.n}</span>{about(c)}</span>
        <span className="shrink-0 text-sm font-semibold tabular-nums">{price === null ? "—" : formatPrice(price * q)}</span>
        {action}
      </li>
    );
  };

  return (
    <>
      <OfflineNote store={store} />
      <Link href="/collection" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Collection</Link>
      <h1 className="text-3xl font-brand font-bold mb-5"><span className="washi">Put away</span></h1>

      <div className="flex flex-wrap items-end gap-3 mb-6">
        <BinderField label="Cards from" className="flex-1 min-w-56 max-w-sm" binders={binders.filter(b => !isList(b))} value={from?.id} onPick={id => { setTrade({}); setPlain(new Set()); setOnce({ sets: {}, rows: {} }); router.replace(`/collection/put-away?from=${encodeURIComponent(id)}`, { scroll: false }); }} />
        {count > 0 && <div><label className={labelCls} htmlFor="file-order">In order of</label><select id="file-order" value={order} onChange={e => { const o = e.target.value as FileOrder; setOrder(o); try { localStorage.setItem(ORDER, o); } catch { /* private mode */ } }} className={`${inputCls} min-h-11 !w-auto`}>{Object.entries(FILE_ORDERS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>}
      </div>

      {!count ? (
        <div className="max-w-xl space-y-4 py-4">
          <p className="text-lg font-semibold">{from ? `Nothing left to put away in ${from.binder}.` : "Nothing to put away."}</p>
          <p>{from ? "Scan more cards into it, or pick another binder above to sort that one." : "Scan cards into a binder called Unsorted and they show up here, sorted by where they go."}</p>
          <Link href="/scan" className={primaryBtn}>Scan cards</Link>
        </div>
      ) : (
        <div>
          <p className="mb-6 text-lg font-semibold tabular-nums">{plural(count, "card")}{worth(rows) > 0 && `, ${formatPrice(worth(rows))}`}, going to {plural(piles.length, "binder")}</p>

          {(maybe.length > 0 || !pricing) && (
            <section aria-labelledby="maybe" className="mb-8 max-w-3xl">
              <h2 id="maybe" className="text-lg font-semibold">{maybe.length ? `${plural(countOf(maybe), "card")} you might trade` : "Nothing here looks worth trading"}</h2>
              <div className={`flex flex-wrap items-center gap-x-2 text-sm ${soft}`}>
                <label htmlFor="keep">More than</label>
                <select id="keep" value={rules.keep} onChange={e => setRule({ keep: Number(e.target.value) })} className={`${inputCls} !w-auto !py-1.5 my-1`}>{[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}</select>
                <label htmlFor="over">{rules.keep === 1 ? "copy" : "copies"}, each at least</label>
                <select id="over" value={rules.over} onChange={e => setRule({ over: Number(e.target.value) })} className={`${inputCls} !w-auto !py-1.5 my-1`}>{[0.5, 1, 2, 3, 5, 10, 20].map(n => <option key={n} value={n}>{n < 1 ? "50¢" : `$${n}`}</option>)}</select>
              </div>
              {maybe.length > 0 && <>
                <p className={`text-sm ${soft}`}>They go with their set unless you tap Trade.</p>
                <ul className="mt-2 divide-y divide-paper-200 dark:divide-paper-800">
                  {maybe.map(({ row: c, q }) => {
                    const on = !!trade[c.key];
                    return line(c, q, <button type="button" aria-pressed={on} aria-label={`Trade ${c.n}`} onClick={() => setTrade(t => ({ ...t, [c.key]: on ? 0 : q }))} className={`${on ? primaryBtn : neutralBtn} !px-3 text-sm min-h-11 shrink-0`}>{on ? <Check className="w-4 h-4" aria-hidden /> : <ArrowLeftRight className="w-4 h-4" aria-hidden />} Trade</button>);
                  })}
                </ul>
              </>}
            </section>
          )}
          {error && <div className="mb-4"><Problem>{error}</Problem></div>}

          <ul className="grid lg:grid-cols-2 gap-4 items-start">
            {piles.map(p => {
              const n = countOf(p.cards), shown = open.has(p.key), b = binders.find(x => x.id === p.to.id), bySet = [...Map.groupBy(p.cards, c => c.s)].sort((x, y) => countOf(y[1]) - countOf(x[1]));
              return (
                <li key={p.key} className="rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 px-4 py-4">
                  <div className="flex items-center gap-3">
                    <span className="text-sakura-700 dark:text-sakura-300">{p.why === "staples" ? <Crown className="w-8 h-8" strokeWidth={1.75} aria-hidden /> : b ? <BinderMark binder={b} sets={sets} className="w-8 h-8" /> : p.why === "trade" ? <ArrowLeftRight className="w-8 h-8" strokeWidth={1.75} aria-hidden /> : <FolderPlus className="w-8 h-8" strokeWidth={1.75} aria-hidden />}</span>
                    <div className="flex-1 min-w-0">
                      <h2 className="text-lg font-semibold leading-snug break-words">{p.to.name}</h2>
                      <p className={`text-sm tabular-nums ${soft}`}>{plural(n, "card")}{worth(p.cards) > 0 && `, ${formatPrice(worth(p.cards))}`}{!p.to.id && ", in a new binder"}</p>
                      {p.why === "staples" && <p className={`text-sm ${soft}`}>Staples this binder doesn&apos;t have yet, one of each</p>}
                    </div>
                  </div>
                  <ul className="mt-3 divide-y divide-paper-100 dark:divide-paper-800 border-y border-paper-100 dark:border-paper-800">
                    {bySet.map(([set, cards]) => (
                      <li key={set} className="flex items-center gap-2.5 text-sm">
                        <SetSymbol set={set} sets={sets} className="w-4 h-4" />
                        <span className="flex-1 min-w-0 py-2">{sets[set]?.n ?? cards[0].sn} <span className={`tabular-nums ${soft}`}>{countOf(cards)}</span></span>
                        {p.why === "set" && <button type="button" onClick={() => start({ set, name: sets[set]?.n ?? cards[0].sn })} aria-label={`Put ${sets[set]?.n ?? cards[0].sn} in another binder`} className={`${quietBtn} -mr-3 min-h-11`}>Change</button>}
                      </li>
                    ))}
                  </ul>
                  {shown && bySet.map(([set, cards]) => (
                    <ul key={set} aria-label={sets[set]?.n ?? cards[0].sn} className="divide-y divide-paper-100 dark:divide-paper-800 border-b border-paper-100 dark:border-paper-800">
                      {[...cards].sort(compare).map(c => line(c, c.q, p.why !== "set"
                        ? <button type="button" onClick={() => (p.why === "trade" ? setTrade(t => ({ ...t, [c.key]: 0 })) : setPlain(s => new Set(s).add(c.key)))} aria-label={`Put ${c.n} with its set`} className={`${quietBtn} min-h-11 -mr-3`}>To its set</button>
                        : <button type="button" onClick={() => start({ row: c })} aria-label={`Put ${c.n} in another binder`} className={`${quietBtn} min-h-11 min-w-11 justify-center -mr-3`}><FolderInput className="w-4 h-4" aria-hidden /></button>))}
                    </ul>
                  ))}
                  <div className="flex flex-wrap items-center gap-2 mt-4">
                    <button type="button" onClick={() => away([p])} className={`${primaryBtn} min-h-11`}><Check className="w-4 h-4" aria-hidden /> Put {n === 1 ? "it" : `all ${n}`} away</button>
                    <button type="button" aria-expanded={shown} onClick={() => setOpen(o => { const s = new Set(o); if (!s.delete(p.key)) s.add(p.key); return s; })} className={`${quietBtn} min-h-11`}><ChevronDown className={`w-4 h-4 transition-transform ${shown ? "rotate-180" : ""}`} aria-hidden /> {shown ? "Hide cards" : "Show cards"}</button>
                  </div>
                </li>
              );
            })}
          </ul>
          {piles.length > 1 && <button type="button" onClick={() => away(piles)} className={`${neutralBtn} mt-6 min-h-11`}>Put away all {count} at once</button>}
        </div>
      )}
      <div className="sticky bottom-3 z-40 mt-6"><StoreNotice store={store} /></div>

      {moving && (
        <Dialog title={"row" in moving ? moving.row.n : moving.name} onClose={() => setMoving(null)}
          footer={"row" in moving ? undefined : <label className="flex items-center gap-3 py-1 cursor-pointer"><input type="checkbox" className="w-5 h-5 shrink-0" checked={always} onChange={e => setAlways(e.target.checked)} /> Put this set there from now on</label>}>
          <BinderPicker binders={binders.filter(b => b.id !== from!.id && !isList(b))} value={piles.find(p => p.why === "set" && p.cards.some(c => ("row" in moving ? c.key === moving.row.key : c.s === moving.set)))?.to.id ?? ""} onPick={send} onNew={name => make(name, send)} />
        </Dialog>
      )}
    </>
  );
}
