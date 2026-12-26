"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowLeft, CalendarDays, ChevronDown, Loader2, Pencil, Plus, ScanLine, Trash2 } from "lucide-react";
import { costOf, daysOf, homeOf, newestOpening, packsOf, pullOf, takeOff, tooMany, worthOf, type Opening, type Pull } from "@/lib/boxResults";
import { formatPrice, pricePrintings, type PriceRows } from "@/lib/cardPrices";
import { countOf, isList, type CollectionCard } from "@/lib/collection";
import { addGot, type Got } from "@/lib/trade";
import { track } from "@/lib/usage";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { PrintingPicker } from "../collection/PrintingPicker";
import { StoreNotice } from "../collection/StoreNotice";
import { BinderOptions, Dialog, Problem, cardImage, downCls, plural, signed, todayDate, upCls, whole } from "../collection/ui";
import { longDate } from "../collection/ValueChart";
import { useCollection, type CollectionApi } from "../collection/useCollection";
import { DaysDialog, EditOpening, OpeningInputs, readOpening, type OpeningFields } from "./OpeningDialogs";
import type { About } from "./ResultsView";
import type { ResultBox, ResultsApi } from "./useResultsApi";

const ScanView = dynamic(() => import("../scan/ScanView").then(m => m.ScanView), { loading: () => <p role="status">Opening the scanner…</p> });
const soft = "text-paper-600 dark:text-paper-300", NOWHERE = "-";
/** Cards on their way into the results, kept in this browser until they're saved */
interface Draft extends OpeningFields {
  cards: Got[];
  /** The binder for them, NOWHERE, or empty for the usual one */
  to: string;
  /** Take the packs off the box's count */
  take: boolean;
  /** Set when the cards came from the collection */
  days?: string[];
}
const fresh = (): Draft => ({ cards: [], packs: "", on: todayDate(), paid: "", to: "", take: true });

export function BoxResults({ api, cards, box, about, openings, priceNow, pricing, addRows, onChange }: {
  api: ResultsApi; cards: CollectionApi; box: ResultBox; about: About | null; openings: Opening[];
  priceNow: (c: Pull) => number | null; pricing: boolean; addRows: (r: PriceRows) => void;
  onChange: (openings: Opening[], remaining: number) => void;
}) {
  const store = useCollection(cards), { binders, change } = store, KEEP = `ccs-opening-${box.id}`, set = box.setCode.toLowerCase();
  const [draft, setDraft] = useState<Draft>(fresh);
  /* eslint-disable-next-line react-hooks/set-state-in-effect -- read from this browser's storage */
  useEffect(() => { try { setDraft({ ...fresh(), ...JSON.parse(localStorage.getItem(KEEP) ?? "{}") }); } catch { /* private mode */ } }, [KEEP]);
  const put = (d: Draft) => { setDraft(d); if (d.cards.length) setDropped(null); try { if (d.cards.length) localStorage.setItem(KEEP, JSON.stringify(d)); else localStorage.removeItem(KEEP); } catch { /* private mode */ } };
  const [dropped, setDropped] = useState<Draft | null>(null);
  const update = (d: Partial<Draft>) => put({ ...draft, ...d });
  const [mode, setMode] = useState<"scan" | "add" | "days" | { edit: Opening } | null>(null);
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; back?: Opening } | null>(null);
  /** The one just saved, to take back if its cards don't get into the collection */
  const last = useRef<{ opening: Opening; draft: Draft } | null>(null);

  // --- Prices of the cards about to be saved ---
  const ids = [...new Set(draft.cards.map(c => c.id))].sort().join(), [asked, setAsked] = useState("");
  useEffect(() => {
    if (!ids) return;
    const stop = new AbortController();
    void pricePrintings(ids.split(","), undefined, stop.signal).catch(() => null).then(r => { if (stop.signal.aborted) return; if (r) addRows(r.rows); setAsked(ids); });
    return () => stop.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- addRows only passes them on
  }, [ids]);
  const pulls = draft.cards.map(c => pullOf(c, null)), count = countOf(draft.cards), packs = Number(draft.packs || 0), ev = about?.ev ?? null;
  const share = box.cost && box.total ? box.cost / box.total : null, home = binders ? homeOf(binders, set) ?? binders.find(b => /unsorted/i.test(b.binder))?.id ?? binders.find(b => !isList(b))?.id ?? NOWHERE : "";
  const to = draft.to === NOWHERE || binders?.some(b => b.id === draft.to) ? draft.to : home;
  const add = (more: Got[]) => update({ cards: addGot(draft.cards, more) });

  const setLeft = (l: Opening[], packs: number) => onChange(l, box.remaining + packs);
  const putBack = () => {
    const l = last.current;
    last.current = null;
    if (!l) return;
    put(l.draft); setSaid(null);
    setLeft(openings.filter(o => o.id !== l.opening.id), l.opening.took);
    void api.remove(l.opening, l.opening.took).catch(() => setError("The results couldn't be taken back. Reload the page and check them."));
  };
  const refused = !!store.notice?.bad && !store.notice.late;
  useEffect(() => {
    if (refused) putBack();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a change is refused
  }, [refused]);

  const save = async () => {
    const read = readOpening(draft, count);
    if (typeof read === "string") return setError(read);
    const opening: Opening = {
      id: crypto.randomUUID(), boxId: box.id, at: new Date().toISOString(), ...read,
      took: draft.take && !draft.days ? takeOff(read.packs, box.remaining) : 0,
      cards: draft.cards.map(c => pullOf(c, priceNow(pullOf(c, null)))), ...(draft.days ? { days: draft.days } : {}),
    };
    setBusy(true); setError(null); setSaid(null); setDropped(null);
    try { await api.save(opening, -opening.took); } catch { setBusy(false); return setError("That couldn't be saved. Check your connection and try again."); }
    setBusy(false);
    track("box results save", { box: box.name, packs: opening.packs, cards: count, from: draft.days ? "collection" : "scan" });
    last.current = { opening, draft };
    setLeft([...openings, opening], -opening.took); put(fresh());
    if (draft.days || to === NOWHERE) { last.current = null; return setSaid({ text: `Saved ${plural(count, "card")} from ${plural(opening.packs, "pack")}.` }); }
    // Into the collection as if scanned there: paid is today's price, so gains count from now
    const mine = draft.cards.map((c): CollectionCard => { const card: CollectionCard & { finishes?: string[] } = { ...c, a: todayDate(), p: c.p ?? (c.proxy ? undefined : priceNow(pullOf(c, null)) ?? undefined) }; delete card.finishes; return card; });
    const e = change([{ op: "add", to, cards: mine }], `Saved, and put ${plural(count, "card")} in ${binders!.find(b => b.id === to)!.binder}`);
    if (e) { putBack(); setError(e); }
  };
  const remove = async (o: Opening) => {
    setError(null);
    try { await api.remove(o, o.took); } catch { return setError("That couldn't be removed. Check your connection and try again."); }
    last.current = null;
    setLeft(openings.filter(x => x.id !== o.id), o.took);
    setSaid({ text: `Removed ${plural(o.packs, "pack")} from ${longDate(o.on)}. The cards stay in your collection.`, back: o });
  };
  const undo = async (o: Opening) => {
    try { await api.save(o, -o.took); } catch { return setError("That couldn't be put back. Check your connection and try again."); }
    setLeft([...openings, o], -o.took); setSaid({ text: "Put back." });
  };
  const edit = async (o: Opening, v: { packs: number; on: string; paid?: number }): Promise<string | null> => {
    const next: Opening = { ...o, ...v, took: o.took ? takeOff(v.packs, box.remaining, o.took) : 0 };
    if (v.paid === undefined) delete next.paid;
    try { await api.save(next, o.took - next.took); } catch { return "That couldn't be saved. Check your connection and try again."; }
    last.current = null;
    setLeft(openings.map(x => (x.id === o.id ? next : x)), o.took - next.took); setMode(null); setSaid({ text: "Changed." });
    return null;
  };

  if (mode === "scan") return (
    <>
      <button type="button" onClick={() => setMode(null)} className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Back to the results</button>
      <h1 className="text-2xl font-brand font-bold">Scan your {box.name} packs</h1>
      <p className={`mb-4 text-sm ${soft}`}>You can skip lands and cheap commons: only cards worth $1 or more count.</p>
      <ScanView api={cards} into={{ pile: `box-${box.id}`, label: "the results", set: { code: set, extras: /collector/i.test(box.type) }, done: c => { add(c); setMode(null); } }} />
    </>
  );

  const w = worthOf(openings, priceNow), total = packsOf(openings), c = costOf(openings, { ...box, market: about?.market }), average = ev ? ev.perPack * total : null;
  const tile = (label: string, value: string, note: string, tone = "") => (
    <div className="bg-white dark:bg-paper-900 p-4"><dt className={`text-sm ${soft}`}>{label}</dt><dd><span className={`block mt-0.5 text-2xl font-bold tabular-nums ${tone}`}>{value}</span><span className={`block text-xs ${soft}`}>{note}</span></dd></div>
  );
  const pic = "w-full aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800";
  const dw = worthOf([{ cards: pulls }], priceNow), left = box.remaining - takeOff(packs, box.remaining), waiting = ids !== asked;
  return (
    <>
      <div className="flex flex-wrap justify-between">
        <Link href={`/play-box/${box.id}`} className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> {box.name}</Link>
        <Link href="/play-box/results" className={`${quietBtn} -mr-3`}>All boxes</Link>
      </div>
      <h1 className="text-3xl font-brand font-bold mb-1"><span className="washi">{box.name} results</span></h1>
      <p className={`mb-5 tabular-nums ${soft}`}>{total ? `${plural(total, "pack")} recorded, ` : ""}{box.remaining} of {box.total} packs left in the box</p>

      {draft.cards.length === 0 && (
        <div className="flex flex-wrap gap-2 mb-6">
          <button type="button" onClick={() => { setSaid(null); setMode("scan"); }} className={`${primaryBtn} min-h-12`}><ScanLine className="w-4 h-4" aria-hidden /> Scan opened packs</button>
          <button type="button" onClick={() => { setSaid(null); setMode("days"); }} disabled={!binders} className={neutralBtn}><CalendarDays className="w-4 h-4" aria-hidden /> Use cards you already added</button>
          <button type="button" onClick={() => { setSaid(null); setMode("add"); }} className={neutralBtn}><Plus className="w-4 h-4" aria-hidden /> Add a card</button>
        </div>
      )}
      {store.loadError && <div className="mb-5"><Problem>{store.loadError}</Problem></div>}
      {said && <p role="status" className="mb-5 flex flex-wrap items-center gap-3">{said.text} {said.back && <button type="button" onClick={() => void undo(said.back!)} className={neutralBtn}>Undo</button>}</p>}
      {error && !draft.cards.length && <div className="mb-5"><Problem>{error}</Problem></div>}

      {draft.cards.length > 0 && (
        <section aria-labelledby="draft-title" className="mb-8 rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 p-4 md:p-6 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h2 id="draft-title" className="text-lg font-semibold">{plural(count, "card")} to save</h2>
            <p className="tabular-nums font-semibold">{waiting ? <span className={`font-normal ${soft}`}>Getting prices…</span> : `${formatPrice(dw.worth)} in cards worth $1 or more`}</p>
          </div>
          {dw.best.length > 0 && <p className={`text-sm ${soft}`}>Best: {dw.best.slice(0, 3).map(b => `${b.n} (${formatPrice(b.now)})`).join(", ")}</p>}
          <OpeningInputs value={draft} onChange={v => { setError(null); update(v); }} share={share && packs ? share * packs : null} />
          {tooMany(count, packs, ev?.cardsPerPack) && <p className="text-sm font-medium text-amber-800 dark:text-amber-300">{plural(packs, "pack")} hold about {Math.round(ev!.cardsPerPack * packs)} cards, and you have {count}. Check the number of packs.</p>}
          {!draft.days && (
            <div className="space-y-3">
              <div className="max-w-sm"><label className={labelCls} htmlFor="open-to">Put the cards in</label>
                <select id="open-to" value={to} onChange={e => update({ to: e.target.value })} disabled={!binders} className={inputCls}>
                  {binders ? <><option value={NOWHERE}>Nowhere, only in the results</option><BinderOptions binders={binders.filter(b => !isList(b))} /></> : <option value="">Loading…</option>}
                </select></div>
              {box.remaining > 0 && <label className="flex items-start gap-3 cursor-pointer"><input type="checkbox" className="w-5 h-5 mt-0.5 shrink-0" checked={draft.take} onChange={e => update({ take: e.target.checked })} />
                <span>Take {packs ? `${Math.min(packs, box.remaining)} off` : "them off"} the box&apos;s packs left{packs > 0 && draft.take && <span className="tabular-nums"> ({box.remaining} becomes {left})</span>}<span className={`block text-sm ${soft}`}>Turn this off if you already tapped Open Pack.</span></span></label>}
            </div>
          )}
          {error && <Problem>{error}</Problem>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void save()} disabled={busy || waiting || (!draft.days && !binders)} className={`${primaryBtn} min-h-11`}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Save the results</button>
            {!draft.days && <><button type="button" onClick={() => setMode("scan")} className={neutralBtn}><ScanLine className="w-4 h-4" aria-hidden /> Scan more</button><button type="button" onClick={() => setMode("add")} className={neutralBtn}><Plus className="w-4 h-4" aria-hidden /> Add a card</button></>}
            <button type="button" onClick={() => { const was = draft; put(fresh()); setError(null); setSaid(null); setDropped(was); }} className={quietBtn}>Discard</button>
          </div>
        </section>
      )}
      {dropped && draft.cards.length === 0 && <p role="status" className="mb-5 flex flex-wrap items-center gap-3">Discarded {plural(countOf(dropped.cards), "card")}. <button type="button" onClick={() => { put(dropped); setDropped(null); }} className={neutralBtn}>Undo</button></p>}

      {openings.length === 0 && draft.cards.length === 0 && (
        <p className="max-w-prose">Scan the cards from the packs you open. You&apos;ll see what they&apos;re worth against what you paid{ev ? `, and against an average pack, worth ${formatPrice(ev.perPack)} today` : ""}. Only count packs whose cards you keep: in a draft with friends, that&apos;s your own.</p>
      )}
      {openings.length > 0 && (
        <>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-px rounded-2xl overflow-hidden border border-paper-200 dark:border-paper-800 bg-paper-200 dark:bg-paper-800">
            {tile("Your cards", pricing ? "…" : whole(w.worth), "worth $1 or more each")}
            {tile("The packs", c.cost === null ? "—" : whole(c.cost), c.cost === null ? "No price known" : c.sealed ? "at today's sealed price" : "what you paid")}
            {tile(c.cost !== null && w.worth < c.cost ? "Behind" : "Ahead", c.cost === null || pricing ? "…" : whole(Math.abs(w.worth - c.cost)), "cards against packs", c.cost === null || pricing ? "" : w.worth >= c.cost ? upCls : downCls)}
            {tile(average === null || pricing ? "Against average" : w.worth >= average ? "Above average" : "Below average", average === null || pricing ? (about ? "—" : "…") : whole(Math.abs(w.worth - average)), average === null ? (about ? "No pack data for this set" : "Working out the odds") : `${plural(total, "pack")} hold ${whole(average)} on average`, average === null || pricing ? "" : w.worth >= average ? upCls : downCls)}
          </dl>
          <div className={`mt-3 mb-8 text-sm max-w-prose space-y-1 ${soft}`}>
            {!share && c.cost !== null && c.sealed && <p>What you paid for this box isn&apos;t filled in. <Link href={`/play-box/${box.id}?edit=1`} className="underline underline-offset-2">Add it</Link> for the real difference.</p>}
            <p>Counting bulk too, all {plural(w.cards, "card")} come to {whole(w.all)}. {Math.abs(w.then - w.worth) >= 1 && `When you recorded them, the ones worth $1 or more came to ${whole(w.then)}. `}{w.unpriced > 0 && `${plural(w.unpriced, "card has", "cards have")} no price. `}Prices are TCGplayer market, from today.</p>
          </div>

          {w.best.length > 0 && (
            <section className="mb-8">
              <h2 className="text-lg font-semibold mb-3">Best pulls</h2>
              <ol className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-3">{w.best.slice(0, 6).map(b => (
                <li key={`${b.id}/${b.f ?? ""}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={cardImage(b.id, "normal")} alt="" loading="lazy" className={pic} />
                  <p className="mt-1.5 text-sm font-medium leading-snug break-words">{b.q > 1 && `${b.q}× `}{b.n}</p>
                  <p className="text-sm tabular-nums"><span className="font-semibold">{formatPrice(b.now)}</span>{b.f && <span className={soft}> {b.f}</span>}</p>
                </li>
              ))}</ol>
            </section>
          )}

          <section>
            <h2 className="text-lg font-semibold mb-2">Each time you opened packs</h2>
            <ul className="bg-white dark:bg-paper-900 rounded-2xl border border-paper-200 dark:border-paper-800 divide-y divide-paper-100 dark:divide-paper-800">
              {newestOpening(openings).map(o => {
                const ow = worthOf([o], priceNow), oc = costOf([o], { ...box, market: about?.market }), under = ow.cards - ow.best.reduce((n, b) => n + b.q, 0);
                return (
                  <li key={o.id}><details className="group px-4">
                    <summary className="flex items-start gap-3 py-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                      <span className="flex-1 min-w-0"><span className="block font-medium">{longDate(o.on)}</span><span className={`block text-sm tabular-nums ${soft}`}>{plural(o.packs, "pack")}, {plural(ow.cards, "card")}{oc.cost !== null && `, ${whole(oc.cost)}${oc.sealed ? " sealed price" : " paid"}`}</span></span>
                      <span className="shrink-0 text-right tabular-nums"><span className="block font-semibold">{whole(ow.worth)}</span>{oc.cost !== null && <span className={`block text-sm font-medium ${ow.worth >= oc.cost ? upCls : downCls}`}>{signed(ow.worth - oc.cost)}</span>}</span>
                      <ChevronDown className={`w-4 h-4 mt-1 shrink-0 transition-transform group-open:rotate-180 ${soft}`} aria-hidden />
                    </summary>
                    <ul className="text-sm pb-2">{ow.best.map(b => <li key={`${b.id}/${b.f ?? ""}`} className="flex justify-between gap-3 py-1"><span className="min-w-0 break-words">{b.q > 1 && `${b.q}× `}{b.n} <span className={soft}>{b.s.toUpperCase()} #{b.cn}{b.f && `, ${b.f}`}</span></span><span className="tabular-nums">{formatPrice(b.now * b.q)}</span></li>)}
                      {under > 0 && <li className={`py-1 ${soft}`}>{ow.best.length ? "And " : ""}{plural(under, "card")} under $1</li>}</ul>
                    <div className="flex flex-wrap gap-2 pb-4">
                      <button type="button" onClick={() => setMode({ edit: o })} className={neutralBtn}><Pencil className="w-4 h-4" aria-hidden /> Change</button>
                      <button type="button" onClick={() => void remove(o)} className={neutralBtn}><Trash2 className="w-4 h-4" aria-hidden /> Remove</button>
                    </div>
                  </details></li>
                );
              })}
            </ul>
          </section>
        </>
      )}
      {(store.notice || store.saving) && <div className="sticky bottom-3 z-40 mt-6"><StoreNotice store={store} onUndo={putBack} /></div>}

      {mode === "days" && binders && <DaysDialog days={daysOf(binders, set, (ev?.along ?? []).map(s => s.toLowerCase()))} used={new Set(openings.flatMap(o => o.days ?? []))} onClose={() => setMode(null)} onPick={d => {
        put({ ...fresh(), days: d.map(x => x.key), on: d.map(x => x.on).sort()[0], cards: addGot([], d.flatMap(x => x.cards.map(k => ({ ...k, finishes: [] })))) });
        setMode(null);
      }} />}
      {mode === "add" && <Dialog title="A card from these packs" wide onClose={() => setMode(null)}><PrintingPicker onPick={p => {
        add([{ id: p.id, n: p.n, s: p.s, sn: p.sn, cn: p.cn, r: p.r, q: 1, a: todayDate(), f: p.finishes.includes("nonfoil") ? undefined : p.finishes.includes("foil") ? "foil" : "etched", finishes: p.finishes }]);
        setMode(null);
      }} /></Dialog>}
      {mode && typeof mode === "object" && <EditOpening opening={mode.edit} perPack={share} onSave={v => edit(mode.edit, v)} onClose={() => setMode(null)} />}
    </>
  );
}
