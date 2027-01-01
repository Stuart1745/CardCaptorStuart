"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cardPrice, formatPrice, knownPrintings, pricePrintings, type PriceRows } from "@/lib/cardPrices";
import { isList } from "@/lib/collection";
import { keepLast, lastSeen } from "@/lib/lastSeen";
import { valueReport } from "@/lib/printLists";
import { track } from "@/lib/usage";
import { inputCls, labelCls, neutralBtn, quietBtn } from "../formStyles";
import { Blank, Paper } from "../print/Paper";
import { Problem, aboutCopy, plural } from "./ui";
import { useCollection, type CollectionApi } from "./useCollection";

const FROM = [1, 2, 5, 10, 20, 50], OWNER = "print-owner";
/** What the collection is worth, for an insurer: every card from a certain price by name, the rest by count, and each binder's total */
export function ReportView({ api }: { api: CollectionApi }) {
  const { binders, loadError, reload } = useCollection(api);
  const [rows, setRows] = useState<PriceRows>(knownPrintings), [step, setStep] = useState<{ done: number; total: number } | "done" | "part">({ done: 0, total: 0 }), [tries, setTries] = useState(0);
  const [from, setFrom] = useState(5), [paid, setPaid] = useState(false), [name, setName] = useState(""), [off, setOff] = useState<string[]>([]), [made, setMade] = useState<Date | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- read from this browser's storage
  useEffect(() => { setName(lastSeen<string>(OWNER) ?? ""); setMade(new Date()); }, []);
  const ids = useMemo(() => [...new Set((binders ?? []).filter(b => !isList(b)).flatMap(b => b.cards.map(c => c.id)))].sort().join(), [binders]);
  useEffect(() => {
    if (!ids) return;
    const stop = new AbortController();
    pricePrintings(ids.split(","), (done, total) => { if (!stop.signal.aborted) setStep({ done, total }); }, stop.signal).then(r => { if (stop.signal.aborted) return; setRows(was => ({ ...was, ...r.rows })); setStep(r.complete ? "done" : "part"); setMade(new Date()); }).catch(() => { if (!stop.signal.aborted) setStep("part"); });
    return () => stop.abort();
  }, [ids, tries]);
  const r = useMemo(() => binders && valueReport(binders.filter(b => !off.includes(b.id)), c => cardPrice(rows, c), from), [binders, rows, from, off]);
  useEffect(() => { const on = () => track("printed report", { from }); window.addEventListener("afterprint", on); return () => window.removeEventListener("afterprint", on); }, [from]);
  if (loadError && !binders) return <div className="space-y-2"><Problem>{loadError}</Problem><button type="button" onClick={() => void reload()} className={neutralBtn}>Try again</button></div>;
  if (!r || !binders) return <p role="status">Loading your collection…</p>;
  const when = made?.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }), own = binders.filter(b => !isList(b) && b.cards.length);
  const num = "text-right tabular-nums whitespace-nowrap", cell = "py-1 pr-3 align-top";
  return (
    <div data-quiet>
      <Paper controls={<>
        <Link href="/collection" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Collection</Link>
        <h1 className="text-2xl font-brand font-bold">Value report</h1>
        <p className="text-sm text-paper-600 dark:text-paper-300 max-w-prose">A record of what you own and what it would cost to replace, to keep with your papers or send to an insurer. Ask yours what they need: some want photos or receipts for dear cards too.</p>
        {step === "part" ? <div className="flex flex-wrap items-center gap-2"><Problem>Not every price could be refreshed, so some are older or missing.</Problem><button type="button" onClick={() => { setStep({ done: 0, total: 0 }); setTries(t => t + 1); }} className={neutralBtn}>Try again</button></div> : step !== "done" && <p role="status" className="text-sm">Getting today&apos;s prices{step.total > 0 && `: ${step.done} of ${step.total}`}… Wait for this before printing.</p>}
        <div className="grid sm:grid-cols-3 gap-3">
          <div><label htmlFor="r-name" className={labelCls}>Owner</label><input id="r-name" value={name} maxLength={80} onChange={e => { setName(e.target.value); keepLast(OWNER, e.target.value); }} placeholder="Stays in this browser" className={inputCls} /></div>
          <div><label htmlFor="r-from" className={labelCls}>Name every card worth</label><select id="r-from" value={from} onChange={e => setFrom(Number(e.target.value))} className={inputCls}>{FROM.map(n => <option key={n} value={n}>${n} or more</option>)}</select></div>
          <label className="flex items-center gap-2 sm:self-end min-h-11"><input type="checkbox" checked={paid} onChange={e => setPaid(e.target.checked)} className="w-5 h-5" /> Show what you paid</label>
        </div>
        <details><summary className="cursor-pointer font-semibold min-h-11 py-2">Binders in the report: {off.length ? `${own.length - own.filter(b => off.includes(b.id)).length} of ${own.length}` : "all"}</summary>
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3">{own.map(b => <li key={b.id}><label className="flex items-center gap-2 min-h-11"><input type="checkbox" checked={!off.includes(b.id)} onChange={() => setOff(l => (l.includes(b.id) ? l.filter(x => x !== b.id) : [...l, b.id]))} className="w-5 h-5" /> {b.binder}</label></li>)}</ul></details>
      </>}>
        <h2 className="text-lg font-bold">Trading card collection: value report</h2>
        <div className="mt-3 grid sm:grid-cols-2 print:grid-cols-2 gap-x-8 gap-y-2"><Blank label="Owner" value={name} /><Blank label="Date" value={when} /></div>
        <dl className="mt-5 grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-4">
          <div><dt>Replacement value</dt><dd className="text-xl font-bold tabular-nums">{formatPrice(r.worth)}</dd></div><div><dt>Cards</dt><dd className="text-xl font-bold tabular-nums">{r.cards.toLocaleString("en-US")}</dd></div>
          <div><dt>Named below</dt><dd className="text-xl font-bold tabular-nums">{r.rows.reduce((n, x) => n + x.qty, 0).toLocaleString("en-US")}</dd></div>{paid && <div><dt>Paid</dt><dd className="text-xl font-bold tabular-nums">{formatPrice(r.paid)}</dd>{r.paidFor < r.cards && <dd className="text-xs">noted for {r.paidFor.toLocaleString("en-US")} cards</dd>}</div>}
        </dl>
        <p className="mt-3 text-xs">Values are TCGplayer market prices for each printing and finish on the date above, as published by Scryfall, for near mint copies in US dollars. They aren&apos;t lowered for the condition noted beside a card.{r.unpriced > 0 && ` ${plural(r.unpriced, "card")} without a known price ${r.unpriced === 1 ? "is" : "are"} counted at nothing.`} Proxies and wish lists are left out.</p>
        <h3 className="mt-6 font-bold border-b-2 border-black">By binder</h3>
        <table className="w-full"><thead><tr className="text-left text-xs"><th className={cell}>Binder</th><th className={`${cell} ${num}`}>Cards</th><th className={`py-1 align-top ${num}`}>Value</th></tr></thead><tbody>{r.binders.map(b => <tr key={b.name} className="border-t border-neutral-300 break-inside-avoid"><td className={cell}>{b.name}</td><td className={`${cell} ${num}`}>{b.cards.toLocaleString("en-US")}</td><td className={`py-1 align-top ${num}`}>{formatPrice(b.worth)}</td></tr>)}</tbody></table>
        <h3 className="mt-6 font-bold border-b-2 border-black">Cards worth {formatPrice(from)} or more each</h3>
        {/* The heading row repeats on every printed page */}
        <table className="w-full"><thead><tr className="text-left text-xs"><th className={cell}>Card</th><th className={`${cell} ${num}`}>Copies</th>{paid && <th className={`${cell} ${num}`}>Paid each</th>}<th className={`${cell} ${num}`}>Each</th><th className={`py-1 align-top ${num}`}>Value</th></tr></thead>
          <tbody>{r.rows.map(x => { const c = x.card, about = [`${c.sn} #${c.cn}`, c.f && (c.f === "foil" ? "Foil" : "Etched foil"), aboutCopy(c)].filter(Boolean).join(", "); return (
            <tr key={[c.id, c.f, c.c, c.l].join()} className="border-t border-neutral-300 break-inside-avoid"><td className={cell}><span className="font-semibold">{c.n}</span> <span className="block text-xs">{about}. In {x.binders.join(", ")}</span></td><td className={`${cell} ${num}`}>{x.qty}</td>{paid && <td className={`${cell} ${num}`}>{x.paid === undefined ? "" : formatPrice(x.paid)}</td>}<td className={`${cell} ${num}`}>{formatPrice(x.each)}</td><td className={`py-1 align-top ${num}`}>{formatPrice(x.total)}</td></tr>); })}
            <tr className="border-t-2 border-black font-semibold"><td className={cell}>{plural(r.small.cards, "other card")} worth less than {formatPrice(from)} each</td><td className={`${cell} ${num}`}>{r.small.cards.toLocaleString("en-US")}</td>{paid && <td />}<td /><td className={`py-1 align-top ${num}`}>{formatPrice(r.small.worth)}</td></tr>
            {r.unpriced > 0 && <tr className="border-t border-neutral-300 font-semibold"><td className={cell}>{plural(r.unpriced, "card")} without a known price</td><td className={`${cell} ${num}`}>{r.unpriced.toLocaleString("en-US")}</td>{paid && <td />}<td /><td className={`py-1 align-top ${num}`}>{formatPrice(0)}</td></tr>}
            <tr className="border-t-2 border-black font-bold"><td className={cell}>Everything</td><td className={`${cell} ${num}`}>{r.cards.toLocaleString("en-US")}</td>{paid && <td />}<td /><td className={`py-1 align-top ${num}`}>{formatPrice(r.worth)}</td></tr></tbody></table>
      </Paper>
    </div>
  );
}
