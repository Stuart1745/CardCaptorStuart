"use client";

import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowLeftRight, Check, Copy, Download, ExternalLink, FolderInput, Loader2, MoreHorizontal, Plus, Store } from "lucide-react";
import { cardPrice, formatPrice, knownPrintings, pricePrintings, type PriceRows } from "@/lib/cardPrices";
import { isList, newBinderId, toLines, type CollectionBinder } from "@/lib/collection";
import type { Deck } from "@/lib/decks";
import { tradeBinder, type PutAwayRules } from "@/lib/putAway";
import { KINGDOM_LINES, findOwn, forSale, kingdomList, kingdomTakes, tradeOps, type SellRow } from "@/lib/sell";
import { KINGDOM_CREDIT } from "@/lib/storePrices";
import { track } from "@/lib/usage";
import { DECKS_FAILED, useInDecks } from "../brew/useInDecks";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { BinderPicker } from "./BinderPicker";
import { knownRules, type PutAwayApi } from "./putAwayApi";
import { startTrade } from "./startTrade";
import { OfflineNote, StoreNotice } from "./StoreNotice";
import { StoreRatesDialog } from "./StoreRatesDialog";
import { Dialog, Problem, aboutCopy, cardImage, plural, whole } from "./ui";
import { useCollection, type CollectionApi } from "./useCollection";
import { useStorePrices } from "./useStorePrices";

const soft = "text-paper-600 dark:text-paper-300", PAGE = 60, FOUND = 30;
const SORTS = { worth: "Worth most", pays: "Card Kingdom pays most", rate: "Card Kingdom's best rate", name: "Name" } as const;
type Sort = keyof typeof SORTS;
const count = (l: { q: number }[]) => l.reduce((n, x) => n + x.q, 0);

/** What the owner put in the trade binder: what it would bring, and a way to sell or trade it. Cards only get there by hand. */
export function SellView({ api, own, decks }: { api: CollectionApi; own: PutAwayApi | null; decks: () => Promise<Deck[]> }) {
  const store = useCollection(api), { binders } = store, router = useRouter();
  const [rules, setRules] = useState<PutAwayRules>(knownRules), [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!own) return; let live = true; own.rules().then(r => { if (live) setRules(r); }, () => { /* what this browser remembers */ }); return () => { live = false; }; }, [own]);

  const bin = binders ? tradeBinder(binders, rules) : undefined, binName = bin?.binder ?? "Trade";
  const ids = useMemo(() => [...new Set(bin?.cards.map(c => c.id))].sort().join(), [bin]);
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

  const all = useMemo(() => (binders ? forSale(binders, rules, c => cardPrice(prices, c)) : []), [binders, rules, prices]);
  const [sort, setSort] = useState<Sort>("worth"), [buying, setBuying] = useState(false), [shown, setShown] = useState(PAGE);
  /** How many of each row are picked */
  const [picked, setPicked] = useState<Record<string, number>>({}), [about, setAbout] = useState<SellRow | null>(null), [sheet, setSheet] = useState<"add" | "back" | "kingdom" | "rates" | null>(null), [copied, setCopied] = useState(false);
  // Asked once the market prices are in: until then the list isn't what it will be
  const stores = useStorePrices(api, progress ? "" : ids, prices), storeName = stores.rates?.name || stores.saved?.name || "your local store";
  const takes = useMemo(() => kingdomTakes(all, stores.kingdom), [all, stores.kingdom]);

  if (!binders) return store.loadError ? <Problem>{store.loadError}</Problem> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading…</p>;

  const pays = (x: SellRow) => { const t = takes.get(x.at); return t ? t.q * t.each : 0; };
  const offer = (l: SellRow[], kind: "cash" | "credit") => l.reduce((n, x) => n + (stores.by(kind, x.card) ?? 0) * x.q, 0);
  const list = all.filter(x => !buying || takes.has(x.at)).sort((a, b) => (sort === "worth" ? 0 : sort === "name" ? a.card.n.localeCompare(b.card.n) : sort === "pays" ? pays(b) - pays(a) : (takes.get(b.at)?.each ?? 0) / (b.each || Infinity) - (takes.get(a.at)?.each ?? 0) / (a.each || Infinity)));
  const chosen = all.flatMap(x => { const q = Math.min(x.q, picked[x.at] ?? 0); return q ? [{ ...x, q }] : []; }), nPicked = count(chosen), show = chosen.length ? chosen : list, sold = chosen.length ? kingdomTakes(chosen, stores.kingdom) : takes;
  const ck = show.reduce((n, x) => { const t = sold.get(x.at); return n + (t ? t.q * t.each : 0); }, 0), ckN = show.reduce((n, x) => n + (sold.get(x.at)?.q ?? 0), 0);
  const pick = (x: SellRow, q: number) => setPicked(p => { const n = { ...p }; if (q > 0) n[x.at] = Math.min(q, x.q); else delete n[x.at]; return n; });
  const trade = () => { startTrade(chosen.map(({ from, key, q }) => ({ from, key, q }))); track("sell", { did: "trade", cards: nPicked }); router.push("/collection/trade"); };
  const copy = async () => { try { await navigator.clipboard.writeText(toLines(chosen.map(x => ({ ...x.card, q: x.q })))); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setError("This browser didn't allow copying."); } };
  /** The picked cards leave the trade binder for another one */
  const back = (to: string, name: string, made = false) => {
    const e = store.change([...(made ? [{ op: "create" as const, id: to, name }] : []), { op: "move", to, picks: chosen.map(({ from, key, q }) => ({ from, key, q })) }], `Moved ${plural(nPicked, "card")} to ${name}`);
    if (!e) { track("sell", { did: "put back", cards: nPicked }); setPicked({}); setSheet(null); }
    return e;
  };
  const cellCls = "bg-white dark:bg-paper-900 px-4 py-3";

  return (
    <>
      <OfflineNote store={store} />
      <Link href="/collection" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Collection</Link>
      <h1 className="text-3xl font-brand font-bold mb-3"><span className="washi">Trade binder</span></h1>
      <p className="max-w-prose mb-4">Cards you put up to sell or trade. Only the ones you add yourself are here.</p>
      <button type="button" onClick={() => setSheet("add")} className={`${all.length ? neutralBtn : primaryBtn} min-h-11 mb-6`}><Plus className="w-4 h-4" aria-hidden /> Add cards</button>
      {error && <div className="mb-4"><Problem>{error}</Problem></div>}

      {all.length > 0 && <>
      <h2 className="font-semibold mb-2 tabular-nums">{chosen.length ? `${plural(nPicked, "card")} picked` : `All ${plural(count(list), "card")}`}</h2>
      <dl className="grid grid-cols-2 lg:grid-cols-3 gap-px rounded-xl overflow-hidden border border-paper-200 dark:border-paper-800 bg-paper-200 dark:bg-paper-800">
        <div className={cellCls}><dt className="text-sm">Market price</dt><dd className="text-2xl font-bold tabular-nums">{whole(show.reduce((n, x) => n + x.each * x.q, 0))}</dd></div>
        <div className={cellCls}><dt className="text-sm">Card Kingdom pays</dt><dd><span className="text-2xl font-bold tabular-nums">{stores.kingdom && !progress ? whole(ck) : stores.failed ? "No answer" : "…"}</span><span className={`block text-xs tabular-nums ${soft}`}>{stores.kingdom && !progress ? `for ${ckN.toLocaleString("en-US")} of them, or ${whole(ck * KINGDOM_CREDIT)} in credit` : stores.failed ? <button type="button" onClick={stores.again} className="py-1.5 font-semibold underline underline-offset-2">Try again</button> : "Asking for its prices"}</span></dd></div>
        <div className={`${cellCls} col-span-2 lg:col-span-1`}><dt className="text-sm">{storeName[0].toUpperCase() + storeName.slice(1)} pays</dt><dd>{stores.rates ? <><span className="text-2xl font-bold tabular-nums">{whole(offer(show, "cash"))}</span><span className={`block text-xs tabular-nums ${soft}`}>or {whole(offer(show, "credit"))} in trade-in credit</span></> : <button type="button" onClick={() => setSheet("rates")} className="py-1.5 font-semibold underline underline-offset-2 text-left">Add its rates to see</button>}</dd></div>
      </dl>
      <p role="status" className={`mt-2 mb-6 text-sm min-h-5 ${soft}`}>
        {progress ? <span className="tabular-nums">Getting today&apos;s prices: {progress.done.toLocaleString("en-US")} of {progress.total.toLocaleString("en-US")}. The list fills in as they arrive.</span>
          : <>Card Kingdom&apos;s prices are for near mint cards, and it grades them itself.</>}
        {part && !progress && <> Some prices are missing. <button type="button" onClick={() => { setPart(false); setTries(n => n + 1); }} className="font-semibold underline underline-offset-2">Finish pricing</button></>}
      </p>
      </>}

      {all.length > 0 && (
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 mb-2">
          <div><label className={labelCls} htmlFor="sp-sort">Sort by</label><select id="sp-sort" value={sort} onChange={e => { setSort(e.target.value as Sort); setShown(PAGE); }} className={`${inputCls} min-h-11 !w-auto`}>{Object.entries(SORTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <label className="flex items-center gap-2 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5" disabled={!stores.kingdom} checked={buying} onChange={e => { setBuying(e.target.checked); setShown(PAGE); }} /> Only what Card Kingdom buys</label>
          <button type="button" onClick={() => setPicked(chosen.length ? {} : Object.fromEntries(list.map(x => [x.at, x.q])))} className={`${quietBtn} min-h-11 -mr-3`}>{chosen.length ? "Pick none" : `Pick all ${list.length.toLocaleString("en-US")}`}</button>
        </div>
      )}
      {!all.length && <p className="max-w-prose">{bin ? `${binName} is empty.` : "You don't have a trade binder yet. Adding a card makes one."} You can also select cards anywhere in <Link href="/collection" className="font-semibold underline underline-offset-2">your collection</Link> and tap Trade.</p>}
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
                  <span className={`block text-sm ${soft}`}>{c.f && <strong className="mr-1.5 font-semibold text-sakura-700 dark:text-sakura-300">{c.f === "etched" ? "Etched" : "Foil"}</strong>}{c.s.toUpperCase()} #{c.cn}{aboutCopy(c) && `, ${aboutCopy(c)}`}</span>
                  <span className="block text-sm tabular-nums">{stores.kingdom ? t ? <>Card Kingdom {formatPrice(t.each)}{x.q > 1 && " each"}{t.q < x.q && `, takes ${t.q}`}<span className={soft}> ({Math.round(100 * t.each / (x.each || t.each))}%)</span></> : <span className={soft}>Card Kingdom isn&apos;t buying it</span> : " "}{at ? `, store ${formatPrice(at)}` : ""}</span>
                </span>
              </label>
              <button type="button" onClick={() => setAbout(x)} aria-label={`More about ${c.n}`} className={`${quietBtn} min-w-11 min-h-11 -mr-2 justify-center shrink-0`}><MoreHorizontal className="w-5 h-5" aria-hidden /></button>
            </li>
          );
        })}
      </ul>
      {list.length > shown && <button type="button" onClick={() => setShown(n => n + PAGE)} className={`${neutralBtn} mt-4 min-h-11`}>Show {Math.min(PAGE, list.length - shown)} more of {(list.length - shown).toLocaleString("en-US")}</button>}

      <div className="sticky bottom-3 z-40 mt-6 space-y-2">
        <StoreNotice store={store} />
        {nPicked > 0 && (
          <div className="px-3 py-3 rounded-2xl shadow-lg border border-paper-200 dark:border-paper-700 bg-white dark:bg-paper-900 flex flex-wrap items-center gap-2">
            <button type="button" onClick={trade} className={`${primaryBtn} min-h-11`}><ArrowLeftRight className="w-4 h-4" aria-hidden /> Record a sale or trade</button>
            <button type="button" disabled={!stores.kingdom || !sold.size} onClick={() => setSheet("kingdom")} className={`${neutralBtn} min-h-11`}><Store className="w-4 h-4" aria-hidden /> List for Card Kingdom</button>
            <button type="button" onClick={() => void copy()} className={`${neutralBtn} min-h-11`}><Copy className="w-4 h-4" aria-hidden /> {copied ? "Copied" : "Copy"}</button>
            <button type="button" onClick={() => setSheet("back")} className={`${neutralBtn} min-h-11`}><FolderInput className="w-4 h-4" aria-hidden /> Put back</button>
          </div>
        )}
      </div>

      {about && <RowDialog x={about} q={picked[about.at] ?? 0} onPick={q => { pick(about, q); setAbout(null); }} onClose={() => setAbout(null)} />}
      {sheet === "add" && <AddDialog binders={binders} rules={rules} decks={decks} store={store} onClose={() => { store.setNotice(null); setSheet(null); }} />}
      {sheet === "back" && (
        <Dialog title={`Move ${plural(nPicked, "card")} to`} onClose={() => setSheet(null)}>
          <BinderPicker cards={chosen.map(x => ({ ...x.card, q: x.q }))} binders={binders.filter(b => b.id !== bin?.id && !isList(b))} onPick={id => { back(id, binders.find(b => b.id === id)!.binder); }} onNew={name => back(newBinderId(name, binders.map(b => b.id)), name.trim(), true)} />
        </Dialog>
      )}
      {sheet === "kingdom" && api.kingdomNames && <KingdomDialog cards={chosen} takes={sold} ask={api.kingdomNames} onClose={() => setSheet(null)} />}
      {sheet === "rates" && api.rates && <StoreRatesDialog rates={stores.saved} onSave={stores.saveRates} onClose={() => setSheet(null)} />}
    </>
  );
}

/** Pick cards out of the other binders, one copy a tap. A card a deck uses isn't offered. */
function AddDialog({ binders, rules, decks, store, onClose }: { binders: CollectionBinder[]; rules: PutAwayRules; decks: () => Promise<Deck[]>; store: ReturnType<typeof useCollection>; onClose: () => void }) {
  const placed = useInDecks(decks, binders), [query, setQuery] = useState(""), asked = useDeferredValue(query), [prices, setPrices] = useState<PriceRows | null>(knownPrintings), [error, setError] = useState<string | null>(null);
  const found = useMemo(() => (placed.binders ? findOwn(placed.binders, rules, asked) : []), [placed.binders, rules, asked]), list = found.slice(0, FOUND), ids = [...new Set(list.map(x => x.card.id))].sort().join();
  useEffect(() => {
    if (!ids) return;
    const stop = new AbortController();
    // Once the typing stops
    const t = setTimeout(() => void pricePrintings(ids.split(","), undefined, stop.signal).then(r => { if (!stop.signal.aborted) setPrices(r.rows); }, () => { /* shown without prices */ }), 500);
    return () => { clearTimeout(t); stop.abort(); };
  }, [ids]);
  const add = (x: SellRow) => { const { ops, name } = tradeOps([{ from: x.from, key: x.key, q: 1 }], binders, rules), e = store.change(ops, `Moved ${x.card.n} from ${x.binder} to ${name}`); setError(e); if (!e) track("sell", { did: "add", cards: 1 }); };
  const refused = store.notice?.bad ? store.notice.text : null, said = store.notice && !store.notice.bad ? store.notice : null;
  return (
    <Dialog title="Add cards to trade" onClose={onClose} footer={
      <div className="flex items-center justify-between gap-3 min-h-11">
        <p role="status" className="min-w-0 text-sm">{store.saving ? "Saving…" : said?.text}{said?.undo && !store.saving && <button type="button" onClick={() => setError(store.change(said.undo!, "Undone", false))} className="ml-1 px-2 py-2 font-semibold underline underline-offset-2">Undo</button>}</p>
        <button type="button" onClick={onClose} className={`${primaryBtn} min-h-11 shrink-0`}>Done</button>
      </div>}>
      <label className={labelCls} htmlFor="sell-find">Card name</label>
      <input id="sell-find" type="search" autoFocus autoComplete="off" value={query} onChange={e => setQuery(e.target.value)} className={`${inputCls} min-h-11`} />
      <div className="mt-3 space-y-2">
        {placed.failed && <Problem>{DECKS_FAILED}</Problem>}
        {(error ?? refused) && <Problem>{error ?? refused}</Problem>}
      </div>
      {!placed.binders ? <p role="status" className="py-3 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Looking through your binders…</p>
        : asked.trim().length < 2 ? <p className={`py-3 ${soft}`}>Each tap on Add moves one copy into your trade binder. Cards your decks use aren&apos;t shown.</p>
        : !found.length ? <p className="py-3">{findOwn(binders, rules, asked).length ? "Your decks use every copy you have. To trade one anyway, select it in your collection and tap Trade." : "That isn't in your binders."}</p> : (
          <ul className="divide-y divide-paper-200 dark:divide-paper-800">
            {list.map(x => {
              const c = x.card, usd = cardPrice(prices, c);
              return (
                <li key={x.at} className="flex items-center gap-3 py-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={cardImage(c.id, "small")} alt="" loading="lazy" className="w-12 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
                  <span className="flex-1 min-w-0">
                    <span className="block font-medium leading-snug"><span className="tabular-nums">{x.q}× </span>{c.n}</span>
                    <span className={`block text-sm ${soft}`}>{c.f && <strong className="mr-1.5 font-semibold text-sakura-700 dark:text-sakura-300">{c.f === "etched" ? "Etched" : "Foil"}</strong>}{c.s.toUpperCase()} #{c.cn}{aboutCopy(c) && `, ${aboutCopy(c)}`}, in {x.binder}</span>
                    <span className="block text-sm tabular-nums">{usd === null ? "No price" : formatPrice(usd)}</span>
                  </span>
                  <button type="button" disabled={store.saving} onClick={() => add(x)} aria-label={`Add one ${c.n}, ${c.s.toUpperCase()} ${c.cn}${c.f ? ` ${c.f}` : ""}`} className={`${neutralBtn} min-h-11 shrink-0`}><Plus className="w-4 h-4" aria-hidden /> Add</button>
                </li>
              );
            })}
          </ul>
        )}
      {found.length > FOUND && <p className={`pt-3 text-sm ${soft}`}>And {(found.length - FOUND).toLocaleString("en-US")} more. Type more of the name.</p>}
    </Dialog>
  );
}

/** One card up close, and how many of it to pick */
function RowDialog({ x, q, onPick, onClose }: { x: SellRow; q: number; onPick: (q: number) => void; onClose: () => void }) {
  const [n, setN] = useState(q || x.q), c = x.card;
  return (
    <Dialog title={c.n} onClose={onClose} footer={<div className="flex justify-end gap-2">{q > 0 && <button type="button" onClick={() => onPick(0)} className={neutralBtn}>Don&apos;t pick it</button>}<button type="button" onClick={() => onPick(n)} className={primaryBtn}><Check className="w-4 h-4" aria-hidden /> Pick {n}</button></div>}>
      <div className="flex gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cardImage(c.id, "normal")} alt={c.n} className="w-36 sm:w-44 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800 self-start" />
        <div className="min-w-0 space-y-4">
          <p>{c.sn} #{c.cn}{c.f && `, ${c.f}`}{aboutCopy(c) && `, ${aboutCopy(c)}`}</p>
          <div>
            <span className={labelCls} id="sp-n">Copies to pick</span>
            <div role="group" aria-labelledby="sp-n" className="flex items-center gap-3">
              <button type="button" aria-label="One less" disabled={n <= 1} onClick={() => setN(n - 1)} className={`${neutralBtn} min-w-11 min-h-11 justify-center text-lg`}>−</button>
              <output className="text-lg font-semibold tabular-nums">{n} of {x.q}</output>
              <button type="button" aria-label="One more" disabled={n >= x.q} onClick={() => setN(n + 1)} className={`${neutralBtn} min-w-11 min-h-11 justify-center text-lg`}>+</button>
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/** The picked cards as a file for Card Kingdom's own import, which fills a sell cart */
function KingdomDialog({ cards, takes, ask, onClose }: { cards: SellRow[]; takes: ReturnType<typeof kingdomTakes>; ask: (ids: string[]) => Promise<Record<string, string>>; onClose: () => void }) {
  const [names, setNames] = useState<Record<string, string> | null>(null), [failed, setFailed] = useState(false), [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const [first] = useState({ cards, takes, ask });
  useEffect(() => { let live = true; first.ask([...new Set(first.cards.filter(x => first.takes.has(x.at)).map(x => x.card.id))]).then(n => { if (live) setNames(n); }, () => { if (live) { setFailed(true); setNames({}); } }); return () => { live = false; }; }, [first]);
  const list = names && kingdomList(first.cards, first.takes, names);
  const save = () => { const a = document.createElement("a"), url = URL.createObjectURL(new Blob([list!.text], { type: "text/csv" })); a.href = url; a.download = "card-kingdom-sell-list.csv"; a.click(); URL.revokeObjectURL(url); };
  return (
    <Dialog title="List for Card Kingdom" onClose={onClose} footer={<div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={!list} onClick={save} className={neutralBtn}><Download className="w-4 h-4" aria-hidden /> Save as a file</button><button type="button" disabled={!list} onClick={() => void navigator.clipboard.writeText(list!.text).then(() => { setCopied("yes"); track("sell", { did: "kingdom list", cards: list!.cards }); }, () => setCopied("no"))} className={primaryBtn}><Copy className="w-4 h-4" aria-hidden /> {copied === "yes" ? "Copied" : copied === "no" ? "Couldn't copy" : "Copy the list"}</button></div>}>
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
