"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowLeftRight, Check, Copy, Download, ExternalLink, FolderInput, ListChecks, Loader2, MoreHorizontal, Store } from "lucide-react";
import { cardKey } from "@/lib/cardName";
import { cardPrice, formatPrice, knownPrintings, pricePrintings, type PriceRows } from "@/lib/cardPrices";
import { addTo, isList, newBinderId, rowKey, toLines, type CollectionBinder } from "@/lib/collection";
import type { Deck } from "@/lib/decks";
import { pullOps, pulled, type PullRow } from "@/lib/pull";
import { tradeBinder, type PutAwayRules } from "@/lib/putAway";
import { KINGDOM_LINES, START_SPARES, asideOf, kingdomList, kingdomTakes, sparesOf, type Spare, type SpareRules } from "@/lib/spares";
import { KINGDOM_CREDIT } from "@/lib/storePrices";
import { track } from "@/lib/usage";
import { DECKS_FAILED, useInDecks } from "../brew/useInDecks";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { BinderField } from "./BinderPicker";
import { PullBoard } from "./PullBoard";
import { knownRules, type PutAwayApi } from "./putAwayApi";
import { startTrade } from "./startTrade";
import { OfflineNote, StoreNotice } from "./StoreNotice";
import { StoreRatesDialog } from "./StoreRatesDialog";
import { Dialog, Problem, aboutCopy, cardImage, plural, whole } from "./ui";
import { useCollection, type CollectionApi } from "./useCollection";
import { useStorePrices } from "./useStorePrices";

const soft = "text-paper-600 dark:text-paper-300", KEEP = "ccs-spares-pull", PAGE = 60, NEW = ":new";
const SORTS = { worth: "Worth most", pays: "Card Kingdom pays most", rate: "Card Kingdom's best rate", name: "Name" } as const;
type Sort = keyof typeof SORTS;
/** Cards being taken out of the binders: how many of each row, and which are out */
interface Pulling { want: Record<string, number>; got: Record<string, number> }
const count = (l: { q: number }[]) => l.reduce((n, x) => n + x.q, 0);
const selectCls = `${inputCls} !w-auto !py-1.5 my-1`;

/** Copies the owner could do without: what they would bring, and a way to take them out, sell them or trade them. */
export function SparesView({ api, own, decks }: { api: CollectionApi; own: PutAwayApi | null; decks: () => Promise<Deck[]> }) {
  const store = useCollection(api), { binders: kept } = store, placed = useInDecks(decks, kept), { binders } = placed, router = useRouter();
  const [rules, setRules] = useState<PutAwayRules>(knownRules), [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!own) return; let live = true; own.rules().then(r => { if (live) setRules(r); }, () => { /* what this browser remembers */ }); return () => { live = false; }; }, [own]);
  const mine = { ...START_SPARES, ...rules.spares };
  const setRule = (r: Partial<SpareRules>) => { const n = { ...rules, spares: { ...mine, ...r } }; setRules(n); void own?.save(n).catch(() => setError("That choice is only remembered on this device: the site couldn't be reached.")); };

  const ids = useMemo(() => [...new Set((binders ?? []).filter(b => !isList(b) && b.kind !== "deck").flatMap(b => b.cards.map(c => c.id)))].sort().join(), [binders]);
  const [prices, setPrices] = useState<PriceRows | null>(null), [progress, setProgress] = useState<{ done: number; total: number } | null>(null), [part, setPart] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => {
    if (!ids) return;
    const stop = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from this browser's storage
    setPrices(knownPrintings());
    void pricePrintings(ids.split(","), (done, total) => { if (!stop.signal.aborted) setProgress(done < total ? { done, total } : null); }, stop.signal)
      .then(r => { if (!stop.signal.aborted) { setPrices(r.rows); setPart(!r.complete); setProgress(null); } }, () => { if (!stop.signal.aborted) { setPart(true); setProgress(null); } });
    return () => stop.abort();
  }, [ids, tries]);

  const spares = useMemo(() => (binders && prices ? sparesOf(binders, rules, c => cardPrice(prices, c)) : null), [binders, rules, prices]);
  const aside = useMemo(() => (binders ? asideOf(binders, rules, c => cardPrice(prices, c)) : []), [binders, rules, prices]);
  const [tab, setTab] = useState<"spares" | "aside">("spares"), [sort, setSort] = useState<Sort>("worth"), [buying, setBuying] = useState(false), [shown, setShown] = useState(PAGE);
  /** How many of each row are picked */
  const [picked, setPicked] = useState<Record<string, number>>({}), [about, setAbout] = useState<Spare | null>(null), [sheet, setSheet] = useState<"kingdom" | "rates" | "hidden" | null>(null), [copied, setCopied] = useState(false);
  const all = useMemo(() => (tab === "spares" ? spares?.list ?? [] : aside), [tab, spares, aside]);
  const askIds = useMemo(() => [...new Set([...(spares?.list ?? []), ...aside].map(x => x.card.id))].sort().join(), [spares, aside]);
  // Asked once the market prices are in: until then the list isn't what it will be
  const stores = useStorePrices(api, progress ? "" : askIds, prices), storeName = stores.rates?.name || stores.saved?.name || "your local store";
  const takes = useMemo(() => kingdomTakes(all, stores.kingdom), [all, stores.kingdom]);

  const [pulling, setPulling] = useState<Pulling | null>(() => { try { return JSON.parse(localStorage.getItem(KEEP) ?? "null"); } catch { return null; } });
  const keepPull = (p: Pulling | null) => { setPulling(p); try { if (p) localStorage.setItem(KEEP, JSON.stringify(p)); else localStorage.removeItem(KEEP); } catch { /* private mode */ } };

  if (!binders || !kept || !spares) return store.loadError && !kept ? <Problem>{store.loadError}</Problem> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Looking through your binders…</p>;
  if (pulling) return <SparePull store={store} binders={binders} kept={kept} rules={rules} pulling={pulling} onPulling={keepPull} onDone={() => { setPicked({}); setTab("aside"); }} />;

  const pays = (x: Spare) => { const t = takes.get(x.at); return t ? t.q * t.each : 0; };
  const offer = (l: Spare[], kind: "cash" | "credit") => l.reduce((n, x) => n + (stores.by(kind, x.card) ?? 0) * x.q, 0);
  const list = all.filter(x => !buying || takes.has(x.at)).sort((a, b) => (sort === "worth" ? 0 : sort === "name" ? a.card.n.localeCompare(b.card.n) : sort === "pays" ? pays(b) - pays(a) : (takes.get(b.at)?.each ?? 0) / (b.each || Infinity) - (takes.get(a.at)?.each ?? 0) / (a.each || Infinity)));
  const chosen = all.flatMap(x => { const q = Math.min(x.q, picked[x.at] ?? 0); return q ? [{ ...x, q }] : []; }), nPicked = count(chosen), show = chosen.length ? chosen : list, sold = chosen.length ? kingdomTakes(chosen, stores.kingdom) : takes;
  const ck = show.reduce((n, x) => { const t = sold.get(x.at); return n + (t ? t.q * t.each : 0); }, 0), ckN = show.reduce((n, x) => n + (sold.get(x.at)?.q ?? 0), 0);
  const pick = (x: Spare, q: number) => setPicked(p => { const n = { ...p }; if (q > 0) n[x.at] = Math.min(q, x.q); else delete n[x.at]; return n; });
  const open = (t: "spares" | "aside") => { setTab(t); setPicked({}); setShown(PAGE); };
  const trade = () => { startTrade(chosen.map(({ from, key, q }) => ({ from, key, q }))); track("spares", { did: "trade", cards: nPicked }); router.push("/collection/trade"); };
  const copy = async () => { try { await navigator.clipboard.writeText(toLines(chosen.map(x => ({ ...x.card, q: x.q })))); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setError("This browser didn't allow copying."); } };
  const asideName = tradeBinder(kept, rules)?.binder;
  const cellCls = "bg-white dark:bg-paper-900 px-4 py-3";

  return (
    <>
      <OfflineNote store={store} />
      <Link href="/collection" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Collection</Link>
      <h1 className="text-3xl font-brand font-bold mb-3"><span className="washi">Sell or trade</span></h1>
      <p className="max-w-prose mb-5">Copies you have more of than you keep. Cards in your decks aren&apos;t counted, and nothing leaves your collection until you say so.</p>

      <div role="group" aria-label="Show" className="inline-flex max-w-full rounded-lg border border-paper-200 dark:border-paper-700 p-0.5 bg-paper-50 dark:bg-paper-800 mb-4">
        {([["spares", `Spares ${count(spares.list).toLocaleString("en-US")}`], ["aside", `In ${asideName ?? "Trade"} ${count(aside).toLocaleString("en-US")}`]] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={tab === v} onClick={() => open(v)} className={`px-4 min-h-10 min-w-0 truncate text-sm font-medium rounded-md tabular-nums ${tab === v ? "bg-white dark:bg-paper-900 text-paper-900 dark:text-paper-50 shadow-sm" : "text-paper-700 dark:text-paper-200"}`}>{l}</button>)}
      </div>

      {tab === "spares" && (
        <div className="flex flex-wrap items-center gap-x-2 mb-4">
          <label htmlFor="sp-keep">Keep</label>
          <select id="sp-keep" value={mine.keep} onChange={e => setRule({ keep: Number(e.target.value) })} className={selectCls}>{[0, 1, 2, 3, 4, 6, 8].map(n => <option key={n} value={n}>{n}</option>)}</select>
          <label htmlFor="sp-nice">of each card, the</label>
          <select id="sp-nice" value={mine.nice ? "nice" : ""} onChange={e => setRule({ nice: e.target.value === "nice" })} className={selectCls}><option value="">cheapest</option><option value="nice">dearest</option></select>
          <label htmlFor="sp-over">ones. Show spares worth</label>
          <select id="sp-over" value={mine.over} onChange={e => setRule({ over: Number(e.target.value) })} className={selectCls}>{[0.25, 0.5, 1, 2, 5, 10, 20].map(n => <option key={n} value={n}>{n < 1 ? `${n * 100}¢` : `$${n}`}</option>)}</select>
          <span>or more.</span>
        </div>
      )}
      {placed.failed && <div className="mb-4"><Problem>{DECKS_FAILED}</Problem></div>}
      {error && <div className="mb-4"><Problem>{error}</Problem></div>}

      <h2 className="font-semibold mb-2 tabular-nums">{chosen.length ? `${plural(nPicked, "card")} picked` : `All ${plural(count(list), "card")}`}</h2>
      <dl className="grid grid-cols-2 lg:grid-cols-3 gap-px rounded-xl overflow-hidden border border-paper-200 dark:border-paper-800 bg-paper-200 dark:bg-paper-800">
        <div className={cellCls}><dt className="text-sm">Market price</dt><dd className="text-2xl font-bold tabular-nums">{whole(show.reduce((n, x) => n + x.each * x.q, 0))}</dd></div>
        <div className={cellCls}><dt className="text-sm">Card Kingdom pays</dt><dd><span className="text-2xl font-bold tabular-nums">{stores.kingdom && !progress ? whole(ck) : stores.failed ? "No answer" : "…"}</span><span className={`block text-xs tabular-nums ${soft}`}>{stores.kingdom && !progress ? `for ${ckN.toLocaleString("en-US")} of them, or ${whole(ck * KINGDOM_CREDIT)} in credit` : stores.failed ? <button type="button" onClick={stores.again} className="py-1.5 font-semibold underline underline-offset-2">Try again</button> : "Asking for its prices"}</span></dd></div>
        <div className={`${cellCls} col-span-2 lg:col-span-1`}><dt className="text-sm">{storeName[0].toUpperCase() + storeName.slice(1)} pays</dt><dd>{stores.rates ? <><span className="text-2xl font-bold tabular-nums">{whole(offer(show, "cash"))}</span><span className={`block text-xs tabular-nums ${soft}`}>or {whole(offer(show, "credit"))} in trade-in credit</span></> : <button type="button" onClick={() => setSheet("rates")} className="py-1.5 font-semibold underline underline-offset-2 text-left">Add its rates to see</button>}</dd></div>
      </dl>
      <p role="status" className={`mt-2 mb-6 text-sm min-h-5 ${soft}`}>
        {progress ? <span className="tabular-nums">Getting today&apos;s prices: {progress.done.toLocaleString("en-US")} of {progress.total.toLocaleString("en-US")}. The list fills in as they arrive.</span>
          : <>Card Kingdom&apos;s prices are for near mint cards, and it grades them itself.{tab === "spares" && spares.small.q > 0 && ` Another ${plural(spares.small.q, "spare")} worth less than ${mine.over < 1 ? `${mine.over * 100}¢` : `$${mine.over}`} each come to ${whole(spares.small.usd)}.`}{tab === "spares" && spares.unpriced > 0 && ` Not counted: ${plural(spares.unpriced, "spare")} without a price.`}</>}
        {part && !progress && <> Some prices are missing. <button type="button" onClick={() => { setPart(false); setTries(n => n + 1); }} className="font-semibold underline underline-offset-2">Finish pricing</button></>}
      </p>

      {all.length > 0 && (
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 mb-2">
          <div><label className={labelCls} htmlFor="sp-sort">Sort by</label><select id="sp-sort" value={sort} onChange={e => { setSort(e.target.value as Sort); setShown(PAGE); }} className={`${inputCls} min-h-11 !w-auto`}>{Object.entries(SORTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <label className="flex items-center gap-2 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5" disabled={!stores.kingdom} checked={buying} onChange={e => { setBuying(e.target.checked); setShown(PAGE); }} /> Only what Card Kingdom buys</label>
          <button type="button" onClick={() => setPicked(chosen.length ? {} : Object.fromEntries(list.map(x => [x.at, x.q])))} className={`${quietBtn} min-h-11 -mr-3`}>{chosen.length ? "Pick none" : `Pick all ${list.length.toLocaleString("en-US")}`}</button>
        </div>
      )}
      {!all.length && !progress && <p className="py-4 max-w-prose">{tab === "aside" ? "Nothing here yet. Pick some spares and pull them, and they go in your trade binder, ready to sell or trade." : "No spares worth that much. Keep fewer copies, or look at cheaper cards."}</p>}
      <ul className="divide-y divide-paper-200 dark:divide-paper-800">
        {list.slice(0, shown).map(x => {
          const c = x.card, q = picked[x.at] ?? 0, t = takes.get(x.at), at = stores.rates ? stores.by("cash", c) : null;
          return (
            <li key={x.at} className="flex items-center">
              <label className="flex-1 min-w-0 flex items-center gap-3 py-2.5 cursor-pointer">
                <input type="checkbox" className="w-6 h-6 shrink-0" checked={q > 0} onChange={e => pick(x, e.target.checked ? x.q : 0)} aria-label={`${x.q} ${c.n}, ${c.s.toUpperCase()} ${c.cn}`} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={cardImage(c.id, "small")} alt="" loading="lazy" className="w-12 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
                <span className="flex-1 min-w-0">
                  <span className="flex justify-between gap-3"><span className="min-w-0 font-medium leading-snug"><span className="tabular-nums">{q && q < x.q ? `${q} of ${x.q}` : x.q}× </span>{c.n}</span><span className="shrink-0 font-semibold tabular-nums">{formatPrice(x.each * x.q)}</span></span>
                  <span className={`block text-sm ${soft}`}>{c.f && <strong className="mr-1.5 font-semibold text-sakura-700 dark:text-sakura-300">{c.f === "etched" ? "Etched" : "Foil"}</strong>}{c.s.toUpperCase()} #{c.cn}{aboutCopy(c) && `, ${aboutCopy(c)}`}{tab === "spares" && `, in ${x.binder}`}</span>
                  <span className="block text-sm tabular-nums">{stores.kingdom ? t ? <>Card Kingdom {formatPrice(t.each)}{x.q > 1 && " each"}{t.q < x.q && `, takes ${t.q}`}<span className={soft}> ({Math.round(100 * t.each / (x.each || t.each))}%)</span></> : <span className={soft}>Card Kingdom isn&apos;t buying it</span> : " "}{at ? `, store ${formatPrice(at)}` : ""}</span>
                </span>
              </label>
              <button type="button" onClick={() => setAbout(x)} aria-label={`More about ${c.n}`} className={`${quietBtn} min-w-11 min-h-11 -mr-2 justify-center shrink-0`}><MoreHorizontal className="w-5 h-5" aria-hidden /></button>
            </li>
          );
        })}
      </ul>
      {list.length > shown && <button type="button" onClick={() => setShown(n => n + PAGE)} className={`${neutralBtn} mt-4 min-h-11`}>Show {Math.min(PAGE, list.length - shown)} more of {(list.length - shown).toLocaleString("en-US")}</button>}
      {tab === "spares" && spares.hidden.length > 0 && <p className="mt-6"><button type="button" onClick={() => setSheet("hidden")} className="py-2 text-sm font-semibold underline underline-offset-2">{plural(spares.hidden.length, "card")} you always keep</button></p>}

      <div className="sticky bottom-3 z-40 mt-6 space-y-2">
        <StoreNotice store={store} />
        {nPicked > 0 && (
          <div className="px-3 py-3 rounded-2xl shadow-lg border border-paper-200 dark:border-paper-700 bg-white dark:bg-paper-900 flex flex-wrap items-center gap-2">
            {tab === "spares" && <button type="button" onClick={() => { keepPull({ want: Object.fromEntries(chosen.map(x => [x.at, x.q])), got: {} }); track("spares", { did: "pull", cards: nPicked }); window.scrollTo({ top: 0 }); }} className={`${primaryBtn} min-h-11`}><ListChecks className="w-4 h-4" aria-hidden /> Pull {nPicked === 1 ? "it" : `these ${nPicked.toLocaleString("en-US")}`}</button>}
            <button type="button" onClick={trade} className={`${tab === "aside" ? primaryBtn : neutralBtn} min-h-11`}><ArrowLeftRight className="w-4 h-4" aria-hidden /> Record a sale or trade</button>
            <button type="button" disabled={!stores.kingdom || !sold.size} onClick={() => setSheet("kingdom")} className={`${neutralBtn} min-h-11`}><Store className="w-4 h-4" aria-hidden /> List for Card Kingdom</button>
            <button type="button" onClick={() => void copy()} className={`${neutralBtn} min-h-11`}><Copy className="w-4 h-4" aria-hidden /> {copied ? "Copied" : "Copy"}</button>
          </div>
        )}
      </div>

      {about && <SpareDialog x={about} q={picked[about.at] ?? 0} keep={mine.keep} spare={tab === "spares"} onPick={q => { pick(about, q); setAbout(null); }} onHide={() => { pick(about, 0); setRule({ hide: [...new Set([...mine.hide ?? [], cardKey(about.card.n)])] }); setAbout(null); }} onClose={() => setAbout(null)} />}
      {sheet === "kingdom" && api.kingdomNames && <KingdomDialog cards={chosen} takes={sold} ask={api.kingdomNames} onClose={() => setSheet(null)} />}
      {sheet === "rates" && api.rates && <StoreRatesDialog rates={stores.saved} onSave={stores.saveRates} onClose={() => setSheet(null)} />}
      {sheet === "hidden" && (
        <Dialog title="Cards you always keep" onClose={() => setSheet(null)}>
          {spares.hidden.length ? <ul className="divide-y divide-paper-100 dark:divide-paper-800">{spares.hidden.map(k => { const name = kept.flatMap(b => b.cards).find(c => cardKey(c.n) === k)?.n ?? k; return <li key={k} className="flex items-center justify-between gap-3 py-1"><span>{name}</span><button type="button" aria-label={`Offer ${name} again`} onClick={() => setRule({ hide: spares.hidden.filter(h => h !== k) })} className={`${quietBtn} min-h-11`}>Offer it again</button></li>; })}</ul> : <p>None. Every card can show up as a spare.</p>}
        </Dialog>
      )}
    </>
  );
}

/** One card up close: how many to let go, or none ever */
function SpareDialog({ x, q, keep, spare, onPick, onHide, onClose }: { x: Spare; q: number; keep: number; spare: boolean; onPick: (q: number) => void; onHide: () => void; onClose: () => void }) {
  const [n, setN] = useState(q || x.q), c = x.card;
  return (
    <Dialog title={c.n} onClose={onClose} footer={<div className="flex justify-end gap-2">{q > 0 && <button type="button" onClick={() => onPick(0)} className={neutralBtn}>Don&apos;t pick it</button>}<button type="button" onClick={() => onPick(n)} className={primaryBtn}><Check className="w-4 h-4" aria-hidden /> Pick {n}</button></div>}>
      <div className="flex gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cardImage(c.id, "normal")} alt={c.n} className="w-36 sm:w-44 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800 self-start" />
        <div className="min-w-0 space-y-4">
          <p>{c.sn} #{c.cn}{c.f && `, ${c.f}`}{aboutCopy(c) && `, ${aboutCopy(c)}`}<span className="block">In {x.binder}</span>{spare && <span className={`block text-sm ${soft}`}>You have {x.loose} outside your decks, in any printing, and keep {keep}.</span>}</p>
          <div>
            <span className={labelCls} id="sp-n">Copies to let go</span>
            <div role="group" aria-labelledby="sp-n" className="flex items-center gap-3">
              <button type="button" aria-label="One less" disabled={n <= 1} onClick={() => setN(n - 1)} className={`${neutralBtn} min-w-11 min-h-11 justify-center text-lg`}>−</button>
              <output className="text-lg font-semibold tabular-nums">{n} of {x.q}</output>
              <button type="button" aria-label="One more" disabled={n >= x.q} onClick={() => setN(n + 1)} className={`${neutralBtn} min-w-11 min-h-11 justify-center text-lg`}>+</button>
            </div>
          </div>
          {spare && <button type="button" onClick={onHide} className={`${neutralBtn} min-h-11 text-left`}>Always keep this card</button>}
        </div>
      </div>
    </Dialog>
  );
}

/** The picked cards as a file for Card Kingdom's own import, which fills a sell cart */
function KingdomDialog({ cards, takes, ask, onClose }: { cards: Spare[]; takes: ReturnType<typeof kingdomTakes>; ask: (ids: string[]) => Promise<Record<string, string>>; onClose: () => void }) {
  const [names, setNames] = useState<Record<string, string> | null>(null), [failed, setFailed] = useState(false), [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const [first] = useState({ cards, takes, ask });
  useEffect(() => { let live = true; first.ask([...new Set(first.cards.filter(x => first.takes.has(x.at)).map(x => x.card.id))]).then(n => { if (live) setNames(n); }, () => { if (live) { setFailed(true); setNames({}); } }); return () => { live = false; }; }, [first]);
  const list = names && kingdomList(first.cards, first.takes, names);
  const save = () => { const a = document.createElement("a"), url = URL.createObjectURL(new Blob([list!.text], { type: "text/csv" })); a.href = url; a.download = "card-kingdom-sell-list.csv"; a.click(); URL.revokeObjectURL(url); };
  return (
    <Dialog title="List for Card Kingdom" onClose={onClose} footer={<div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={!list} onClick={save} className={neutralBtn}><Download className="w-4 h-4" aria-hidden /> Save as a file</button><button type="button" disabled={!list} onClick={() => void navigator.clipboard.writeText(list!.text).then(() => { setCopied("yes"); track("spares", { did: "kingdom list", cards: list!.cards }); }, () => setCopied("no"))} className={primaryBtn}><Copy className="w-4 h-4" aria-hidden /> {copied === "yes" ? "Copied" : copied === "no" ? "Couldn't copy" : "Copy the list"}</button></div>}>
      {!list ? <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Looking up what Card Kingdom calls them…</p> : (
        <div className="space-y-4">
          <p><strong>{plural(list.cards, "card")} it is buying.</strong> Copy the list, paste it into Card Kingdom&apos;s import page, and it fills your sell cart. You check the cart and the prices there before anything is final.</p>
          {list.left > 0 && <p>It takes {KINGDOM_LINES} lines at a time, so {plural(list.left, "line")} {list.left === 1 ? "is" : "are"} left out. Do these first, then pick the rest.</p>}
          {failed && <Problem>Card Kingdom&apos;s own names for the sets couldn&apos;t be looked up, so it may ask you about some cards.</Problem>}
          <textarea readOnly aria-label="The list" rows={8} value={list.text} onFocus={e => e.target.select()} className={`${inputCls} font-mono text-xs`} />
          <p><a href="https://www.cardkingdom.com/static/csvImport" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 py-2 font-semibold underline underline-offset-2">Open Card Kingdom&apos;s import page <ExternalLink className="w-4 h-4" aria-hidden /></a></p>
          <p className={`text-sm ${soft}`}>Once they are sent and paid for, use Record a sale or trade to take them out of your collection.</p>
        </div>
      )}
    </Dialog>
  );
}

/** Take the picked spares out of the binders, then file them together */
function SparePull({ store, binders, kept, rules, pulling, onPulling, onDone }: { store: ReturnType<typeof useCollection>; binders: CollectionBinder[]; kept: CollectionBinder[]; rules: PutAwayRules; pulling: Pulling; onPulling: (p: Pulling | null) => void; onDone: () => void }) {
  const home = tradeBinder(kept, rules), [to, setTo] = useState<string>(home?.id ?? NEW), [error, setError] = useState<string | null>(null), before = useRef<Pulling | null>(null);
  const rows = useMemo(() => kept.filter(b => !isList(b)).flatMap(b => asRows(b, pulling.want)), [kept, pulling]);
  const out = pulled(rows, pulling.got), n = count(rows), done = count(out), dest = kept.find(b => b.id === to);
  const refused = !!store.notice?.bad && !store.notice.late, putBack = () => { const b = before.current; before.current = null; if (b) onPulling(b); };
  useEffect(() => {
    if (refused) putBack();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a change is refused
  }, [refused]);
  const move = () => {
    const name = dest?.binder ?? "Trade", e = store.change(pullOps(out, { id: dest?.id, name }, kept), `Moved ${plural(done, "card")} to ${name}`);
    setError(e);
    if (e) return;
    before.current = pulling;
    const want = { ...pulling.want };
    for (const r of out) { want[r.at] -= r.q; if (want[r.at] <= 0) delete want[r.at]; }
    track("spares", { did: "moved", cards: done, of: n });
    if (Object.keys(want).length) onPulling({ want, got: {} }); else { onPulling(null); onDone(); }
  };
  return (
    <>
      <OfflineNote store={store} />
      <button type="button" onClick={() => onPulling(null)} className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Back to your spares</button>
      <h1 className="text-3xl font-brand font-bold mb-3"><span className="washi">Pull your spares</span></h1>
      <p className="mb-1 text-lg font-semibold tabular-nums">{n ? `${plural(n, "card")} to pull from ${plural(new Set(rows.map(r => r.from)).size, "binder")}` : "These aren't in your binders anymore."}</p>
      <p className={`mb-5 text-sm ${soft}`}>Tick each card as you take it out, then move them all at once.</p>
      <PullBoard rows={rows} binders={binders} got={pulling.got}
        onGot={(l, on) => { const got = { ...pulling.got }; for (const r of l) if (on) got[r.at] = r.q; else delete got[r.at]; onPulling({ ...pulling, got }); }}
        onLost={r => { const want = { ...pulling.want }, got = { ...pulling.got }; delete want[r.at]; delete got[r.at]; onPulling(Object.keys(want).length ? { want, got } : null); }}>
        <BinderField label="Then move them to" className="w-64 max-w-full" binders={kept.filter(b => !isList(b) && b.kind !== "deck")} value={to} onPick={setTo} extra={home ? undefined : [{ value: NEW, label: "Trade (new)" }]} onNew={name => { const id = newBinderId(name, kept.map(b => b.id)), e = store.change([{ op: "create", id, name }], `Made ${name.trim()}`); if (!e) setTo(id); return e; }} />
      </PullBoard>
      <div className="sticky bottom-3 z-40 mt-6 space-y-2">
        {error && <div className="w-fit mx-auto px-4 py-2 rounded-xl bg-white dark:bg-paper-900 shadow-lg"><Problem>{error}</Problem></div>}
        <StoreNotice store={store} onUndo={putBack} />
        {done > 0 && (
          <div className="flex items-center justify-between gap-3 pl-4 pr-2 py-2 rounded-2xl shadow-lg border border-paper-200 dark:border-paper-700 bg-white dark:bg-paper-900">
            <p aria-live="polite" className="font-semibold tabular-nums">{done} of {n} out</p>
            <button type="button" onClick={move} className={`${primaryBtn} min-h-11 min-w-0`}><FolderInput className="w-4 h-4 shrink-0" aria-hidden /> <span className="truncate">Move to {dest?.binder ?? "Trade"}</span></button>
          </div>
        )}
      </div>
    </>
  );
}
const asRows = (b: CollectionBinder, want: Record<string, number>): PullRow[] => addTo(b.cards, []).flatMap(card => { const key = rowKey(card), at = `${b.id}/${key}`, q = Math.min(card.q, want[at] ?? 0); return q > 0 ? [{ at, from: b.id, key, q, card }] : []; });
