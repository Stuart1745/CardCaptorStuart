"use client";

import React, { useState } from "react";
import { ArrowDown, ArrowUp, Check, ExternalLink, PackageCheck, X } from "lucide-react";
import { formatPrice } from "@/lib/cardPrices";
import { isList, type CollectionBinder } from "@/lib/collection";
import { deckBinder } from "@/lib/deckCopies";
import { isPile } from "@/lib/putAway";
import { WORST, cardsOf, costOf, lineSays, lookLink, offerSays, waiting, type BuyRules, type Buy, type Line, type Offer, type Order, type StoreId } from "@/lib/shopping";
import { GRADE_LABEL, type Grade } from "@/lib/storePrices";
import type { Shop } from "@/lib/storeStock";
import { whichSays, type WantPrint } from "@/lib/wants";
import { dangerBtn, inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { BinderField } from "../collection/BinderPicker";
import { Dialog, Problem, cardImage, plural, readPaid } from "../collection/ui";
import { PrintingsDialog } from "../wants/PrintingsDialog";

const soft = "text-paper-600 dark:text-paper-300", pink = "text-sakura-700 dark:text-sakura-300";
export type StoreNames = Record<StoreId, string>;
const upper = (s: string) => s.replace(/^./, x => x.toUpperCase());

export function WorstSelect({ id, label, value, onPick }: { id: string; label: string; value: Grade; onPick: (c: Grade) => void }) {
  return <div><label className={labelCls} htmlFor={id}>{label}</label><select id={id} value={value} onChange={e => onPick(e.target.value as Grade)} className={`${inputCls} min-h-11`}>{WORST.map(c => <option key={c} value={c}>{c === "NM" ? "Near mint only" : `${GRADE_LABEL[c]} or better`}</option>)}</select></div>;
}

/** One card of the order: how many, which copies will do, and where to buy it */
export function LineDialog({ line, prints, offers, names, stores, onSave, onClose }: { line: Line; prints: WantPrint[]; offers: Offer[]; names: StoreNames; stores: StoreId[]; onSave: (l: Line) => void; onClose: () => void }) {
  const [l, setL] = useState(line), [picking, setPicking] = useState(false), set = (v: Partial<Line>) => setL(o => ({ ...o, ...v }));
  if (picking) return <PrintingsDialog name={l.n} prints={prints} f={l.f} value={l} onSave={w => { set(w); setPicking(false); }} onClose={() => setPicking(false)} />;
  const best = stores.map(s => ({ s, o: offers.filter(o => o.store === s).sort((a, b) => (a.usd ?? 0) - (b.usd ?? 0))[0] }));
  return (
    <Dialog title={l.n} onClose={onClose} footer={<div className="flex justify-between gap-2"><button type="button" onClick={() => onSave({ ...l, at: "none" })} className={quietBtn}><X className="w-4 h-4" aria-hidden /> Leave it out</button><button type="button" disabled={!l.q} onClick={() => onSave(l.at === "none" ? { ...l, at: undefined } : l)} className={primaryBtn}>{line.at === "none" ? "Put it back" : "Save"}</button></div>}>
      <div className="space-y-5">
        <div className="flex gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cardImage(l.only?.id ?? l.some?.[0].id ?? l.img, "normal")} alt="" className="w-28 shrink-0 self-start aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
          <div className="min-w-0 space-y-3">
            <p className="font-medium">{l.only ? `${l.only.sn}, ${l.only.s.toUpperCase()} #${l.only.cn}` : upper(whichSays(l))}</p>
            <button type="button" disabled={!prints.length} onClick={() => setPicking(true)} className={`${neutralBtn} min-h-11`}>Choose printings</button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div><label className={labelCls} htmlFor="ln-q">Copies</label><input id="ln-q" type="number" inputMode="numeric" min={1} max={99} value={l.q || ""} onChange={e => set({ q: Math.max(0, Math.min(99, Math.floor(Number(e.target.value)) || 0)) })} className={`${inputCls} min-h-11`} /></div>
          <div><label className={labelCls} htmlFor="ln-f">Finish</label><select id="ln-f" value={l.f ?? ""} onChange={e => set({ f: (e.target.value || undefined) as Line["f"] })} className={`${inputCls} min-h-11`}><option value="">Either</option><option value="normal">Not foil</option><option value="foil">Foil</option></select></div>
          <div className="col-span-2 sm:col-span-1"><WorstSelect id="ln-c" label="Condition" value={l.c} onPick={c => set({ c })} /></div>
          <div className="col-span-2 sm:col-span-1"><label className={labelCls} htmlFor="ln-at">Buy it at</label><select id="ln-at" value={l.at === "none" ? "" : l.at ?? ""} onChange={e => set({ at: (e.target.value || undefined) as Line["at"] })} className={`${inputCls} min-h-11`}><option value="">First store that has it</option>{stores.map(s => <option key={s} value={s}>{names[s]}</option>)}</select></div>
        </div>
        <div>
          <h3 className="font-semibold mb-1">Cheapest at each store</h3>
          <ul className="divide-y divide-paper-100 dark:divide-paper-800">
            {best.map(({ s, o }) => (
              <li key={s} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0">{names[s]}<span className={`block text-xs ${soft}`}>{o ? `${offerSays(o)}${s === "ck" ? `, ${o.q} left` : ""}` : s === "local" && !line.found ? "Not looked up yet" : "Doesn’t have one that would do"}</span></span>
                <span className="shrink-0 font-semibold tabular-nums">{o ? (o.usd === undefined ? "Has it" : `${s === "tcg" ? "About " : ""}${formatPrice(o.usd)}`) : "—"}</span>
              </li>
            ))}
          </ul>
          <p className={`mt-1 text-xs ${soft}`}>As of when you opened this. TCGplayer&apos;s is its market price; what sellers ask differs a little.</p>
        </div>
      </div>
    </Dialog>
  );
}

/** Which of the cards to buy this time */
export function ChooseDialog({ lines, atPrice, onSave, onClose }: { lines: Line[]; /** Keys of the cards at the price the owner is waiting for */ atPrice: string[]; onSave: (out: ReadonlySet<string>) => void; onClose: () => void }) {
  const [out, setOut] = useState<ReadonlySet<string>>(() => new Set(lines.filter(l => l.at === "none").map(l => l.key))), n = lines.length - out.size, but = (keep: (k: string) => boolean) => setOut(new Set(lines.filter(l => !keep(l.key)).map(l => l.key)));
  return (
    <Dialog title="Choose what to buy" onClose={onClose} footer={<div className="flex justify-end"><button type="button" onClick={() => onSave(out)} className={primaryBtn}>Shop for {plural(n, "card")}</button></div>}>
      <div className="flex flex-wrap gap-2 mb-3">
        <button type="button" onClick={() => but(() => true)} className={`${neutralBtn} min-h-11`}>All</button><button type="button" onClick={() => but(() => false)} className={`${neutralBtn} min-h-11`}>None</button>
        {atPrice.length > 0 && <button type="button" onClick={() => but(k => atPrice.includes(k))} className={`${neutralBtn} min-h-11`}>At my price ({atPrice.length})</button>}
      </div>
      <ul className="divide-y divide-paper-100 dark:divide-paper-800">{lines.map(l => <li key={l.key}><label className="flex items-center gap-3 py-2 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5 shrink-0" checked={!out.has(l.key)} onChange={() => setOut(s => { const x = new Set(s); if (!x.delete(l.key)) x.add(l.key); return x; })} /><span className="min-w-0">{l.q > 1 && `${l.q}× `}{l.n}<span className={`block text-xs ${soft}`}>{lineSays(l)}</span></span></label></li>)}</ul>
    </Dialog>
  );
}

/** Which stores, in which order, and what will do */
export function RulesDialog({ rules, names, onSave, onClose }: { rules: BuyRules; names: StoreNames; onSave: (r: BuyRules) => void; onClose: () => void }) {
  const [r, setR] = useState(rules);
  const move = (i: number, by: number) => setR(o => { const l = [...o.order]; [l[i], l[i + by]] = [l[i + by], l[i]]; return { ...o, order: l }; });
  const none = r.order.every(s => r.off.includes(s));
  return (
    <Dialog title="Stores and conditions" onClose={onClose} footer={<div className="flex items-center justify-end gap-3">{none && <Problem>Pick at least one store.</Problem>}<button type="button" disabled={none} onClick={() => onSave(r)} className={primaryBtn}>Save</button></div>}>
      <div className="space-y-6">
        <section>
          <h3 className={labelCls}>Buy from, first choice first</h3>
          <ol className="divide-y divide-paper-100 dark:divide-paper-800 border-y border-paper-100 dark:border-paper-800">
            {r.order.map((s, i) => (
              <li key={s} className="flex items-center gap-2 py-1.5">
                <label className="flex-1 min-w-0 flex items-center gap-3 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5 shrink-0" checked={!r.off.includes(s)} onChange={e => setR(o => ({ ...o, off: e.target.checked ? o.off.filter(x => x !== s) : [...o.off, s] }))} /> <span className="font-medium">{names[s]}</span></label>
                <button type="button" disabled={!i} onClick={() => move(i, -1)} aria-label={`Move ${names[s]} up`} className={`${neutralBtn} !p-3`}><ArrowUp className="w-4 h-4" aria-hidden /></button>
                <button type="button" disabled={i === r.order.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${names[s]} down`} className={`${neutralBtn} !p-3`}><ArrowDown className="w-4 h-4" aria-hidden /></button>
              </li>
            ))}
          </ol>
        </section>
        <div>
          <label className={labelCls} htmlFor="ru-over">Skip a store for a card when it costs</label>
          <select id="ru-over" value={r.over ?? ""} onChange={e => setR(o => ({ ...o, over: e.target.value ? Number(e.target.value) : undefined }))} className={`${inputCls} min-h-11`}><option value="">Never skip: keep my order</option>{[10, 25, 50, 100].map(p => <option key={p} value={p}>{p}% more than TCGplayer</option>)}</select>
          <p className={`mt-1.5 text-sm ${soft}`}>Only when it is over 50 cents more, so cheap cards don&apos;t jump around.</p>
        </div>
        <div><WorstSelect id="ru-c" label="Condition, unless a card says otherwise" value={r.c} onPick={c => setR(o => ({ ...o, c }))} /></div>
      </div>
    </Dialog>
  );
}

/** Going through the cards on the local store's own site: which it has, and for how much */
export function LookDialog({ lines, shop, onFound, onClose }: { lines: Line[]; shop: Shop; onFound: (key: string, f: Line["found"]) => void; onClose: () => void }) {
  const [price, setPrice] = useState<Record<string, string>>({}), left = lines.filter(l => !l.found).length;
  return (
    <Dialog title={`What does ${shop.name} have?`} wide onClose={onClose} footer={<div className="flex items-center justify-between gap-3"><p className={`text-sm tabular-nums ${soft}`}>{left ? `${left} left to look up` : "All looked up"}</p><button type="button" onClick={onClose} className={primaryBtn}>Done</button></div>}>
      <p className={`mb-3 text-sm ${soft}`}>Each card opens in {shop.name}&apos;s own search. Say what you find: cards it has move to its order, and the rest go to your next store.</p>
      <ul className="divide-y divide-paper-100 dark:divide-paper-800">
        {lines.map(l => {
          const has = !!l.found?.q, typed = price[l.key] ?? (l.found?.usd === undefined ? "" : String(l.found.usd));
          return (
            <li key={l.key} className="py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <a href={lookLink(shop.domain, l.n)} target="_blank" rel="noopener noreferrer" className="group flex-1 basis-52 min-w-0 py-1"><span className={`font-medium ${pink} group-hover:underline underline-offset-2`}>{l.q > 1 && `${l.q}× `}{l.n} <ExternalLink className="inline w-3.5 h-3.5" aria-hidden /></span><span className={`block text-xs ${soft}`}>{lineSays(l)}</span></a>
                <div role="group" aria-label={l.n} className="flex gap-1.5">
                  <button type="button" aria-pressed={has} onClick={() => onFound(l.key, has ? undefined : { q: l.q })} className={`${has ? primaryBtn : neutralBtn} min-h-11 !px-3 text-sm`}><Check className="w-4 h-4" aria-hidden /> Has it</button>
                  <button type="button" aria-pressed={l.found?.q === 0} onClick={() => onFound(l.key, l.found?.q === 0 ? undefined : { q: 0 })} className={`${l.found?.q === 0 ? primaryBtn : neutralBtn} min-h-11 !px-3 text-sm`}><X className="w-4 h-4" aria-hidden /> No</button>
                </div>
              </div>
              {has && (
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                  {l.q > 1 && <label className="flex items-center gap-2">How many <input type="number" inputMode="numeric" min={1} max={l.q} value={l.found!.q || ""} onChange={e => onFound(l.key, { ...l.found!, q: Math.max(1, Math.min(l.q, Math.floor(Number(e.target.value)) || 1)) })} className={`${inputCls} !w-20 min-h-11`} /></label>}
                  <label className="flex items-center gap-2">Price each ($) <input inputMode="decimal" value={typed} placeholder="Optional" onChange={e => { setPrice(p => ({ ...p, [l.key]: e.target.value })); const usd = readPaid(e.target.value); if (usd !== null) onFound(l.key, { q: l.found!.q, ...(usd === undefined ? {} : { usd }) }); }} className={`${inputCls} !w-28 min-h-11`} /></label>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

/** After paying at the store: which of the cards were bought, and for how much in all */
export function OrderedDialog({ name, picks, onSave, onClose }: { name: string; picks: Buy[]; onSave: (picks: Buy[], paid?: number) => Promise<string | null>; onClose: () => void }) {
  const [out, setOut] = useState<ReadonlySet<Buy>>(new Set()), [paid, setPaid] = useState(""), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const mine = picks.filter(p => !out.has(p));
  const save = async () => { const n = readPaid(paid); if (n === null) return setError("Type what you paid as a number, like 42.50, or leave it empty."); setBusy(true); setError(await onSave(mine, n)); setBusy(false); };
  return (
    <Dialog title={`Ordered at ${name}`} onClose={onClose} footer={<div className="flex justify-end"><button type="button" disabled={busy || !mine.length} onClick={() => void save()} className={primaryBtn}><Check className="w-4 h-4" aria-hidden /> Save {plural(cardsOf(mine), "card")} as ordered</button></div>}>
      <div className="space-y-5">
        <div><label className={labelCls} htmlFor="od-paid">What you paid in all, with shipping ($)</label><input id="od-paid" inputMode="decimal" value={paid} onChange={e => { setPaid(e.target.value); setError(null); }} placeholder={`Optional. Planned: ${costOf(mine).toFixed(2)}`} className={`${inputCls} min-h-11`} /><p className={`mt-1.5 text-sm ${soft}`}>It is shared out over the cards, so your collection knows what each one cost.</p></div>
        {error && <Problem>{error}</Problem>}
        <fieldset><legend className={labelCls}>Untick any you didn&apos;t buy</legend>
          <ul className="divide-y divide-paper-100 dark:divide-paper-800">{picks.map((p, i) => <li key={i}><label className="flex items-center gap-3 py-2 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5 shrink-0" checked={!out.has(p)} onChange={() => setOut(s => { const n = new Set(s); if (!n.delete(p)) n.add(p); return n; })} /><span className="flex-1 min-w-0">{p.q > 1 && `${p.q}× `}{p.line.n}<span className={`block text-xs ${soft}`}>{offerSays(p.offer)}</span></span>{p.offer.usd !== undefined && <span className="tabular-nums">{formatPrice(p.offer.usd * p.q)}</span>}</label></li>)}</ul>
        </fieldset>
      </div>
    </Dialog>
  );
}

/** A package came: what was in it, and where the cards go */
export function CameDialog({ order, binders, onAdd, onScan, onCloseOrder, onClose }: {
  order: Order; binders: CollectionBinder[]; onAdd: (came: number[], to: string) => Promise<string | null>; onScan: (came: number[]) => Promise<string | null>; onCloseOrder: () => Promise<string | null>; onClose: () => void;
}) {
  const [came, setCame] = useState(() => order.lines.map(waiting)), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const mine = binders.filter(b => !isList(b)), [to, setTo] = useState(() => ((order.deck && deckBinder(mine, order.deck)) || mine.find(isPile))?.id ?? "");
  const n = came.reduce((a, b) => a + b, 0), run = async (go: () => Promise<string | null>) => { setBusy(true); setError(await go()); setBusy(false); };
  return (
    <Dialog title={`From ${order.name}`} onClose={onClose} footer={
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" disabled={busy} onClick={() => void run(onCloseOrder)} className={dangerBtn}>Stop waiting for the rest</button>
        <button type="button" disabled={busy || !n || !to} onClick={() => void run(() => onAdd(came, to))} className={primaryBtn}><PackageCheck className="w-4 h-4" aria-hidden /> Add {plural(n, "card")}</button>
      </div>
    }>
      <div className="space-y-5">
        <BinderField label="Put them in" binders={mine} value={to} onPick={setTo} />
        <fieldset><legend className={labelCls}>Untick any that didn&apos;t come</legend>
          <ul className="divide-y divide-paper-100 dark:divide-paper-800">
            {order.lines.map((l, i) => waiting(l) > 0 && (
              <li key={i} className="flex items-center gap-3 py-2 min-h-11">
                <label className="flex-1 min-w-0 flex items-center gap-3 cursor-pointer"><input type="checkbox" className="w-5 h-5 shrink-0" checked={came[i] > 0} onChange={e => setCame(c => c.map((x, k) => (k === i ? (e.target.checked ? waiting(l) : 0) : x)))} /><span className="min-w-0">{l.n}<span className={`block text-xs ${soft}`}>{offerSays({ ...l, store: order.store })}{l.usd !== undefined && `, ${formatPrice(l.usd)}`}</span></span></label>
                {waiting(l) > 1 && <label className="shrink-0 flex items-center gap-2 text-sm"><input type="number" inputMode="numeric" aria-label={`How many of ${l.n} came`} min={0} max={waiting(l)} value={came[i]} onChange={e => setCame(c => c.map((x, k) => (k === i ? Math.max(0, Math.min(waiting(l), Math.floor(Number(e.target.value)) || 0)) : x)))} className={`${inputCls} !w-16`} /> of {waiting(l)}</label>}
              </li>
            ))}
          </ul>
        </fieldset>
        {error && <Problem>{error}</Problem>}
        <div className={`pt-4 border-t border-paper-100 dark:border-paper-800 text-sm ${soft}`}>
          <p>Rather scan them in? Mark them as here, and nothing is added to your collection.</p>
          <button type="button" disabled={busy || !n} onClick={() => void run(() => onScan(came))} className={`${neutralBtn} min-h-11 mt-2`}>They&apos;re here, I&apos;ll scan them</button>
        </div>
      </div>
    </Dialog>
  );
}
