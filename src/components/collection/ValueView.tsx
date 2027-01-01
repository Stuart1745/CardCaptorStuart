"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, X } from "lucide-react";
import { cardPrice, formatPrice, knownPrintings } from "@/lib/cardPrices";
import { dayBefore, daysBetween, movers, ownedCards, priceKey, pricedBy, readHistory, startIndex, withTotals, worthOver, type Mover, type PriceHistory } from "@/lib/priceHistory";
import { isList, type CollectionCard } from "@/lib/collection";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { JumpPanel } from "./JumpPanel";
import { Problem, cardImage, downCls, plural, signed, todayDate, upCls, whole } from "./ui";
import { ValueChart, longDate, type Series } from "./ValueChart";
import { useCollection, type CollectionApi } from "./useCollection";

const RANGES = [["1 week", 7], ["1 month", 30], ["3 months", 91], ["1 year", 365], ["All", 0]] as const;
const BLUE = { stroke: "stroke-sky-700 dark:stroke-sky-500", key: "bg-sky-700 dark:bg-sky-500", dot: "fill-sky-700 dark:fill-sky-500" }, AMBER = { stroke: "stroke-amber-700 dark:stroke-amber-600", key: "bg-amber-700 dark:bg-amber-600", dot: "fill-amber-700 dark:fill-amber-600" };
const SHOWN = 10;

/** What the collection was worth over time, and which cards moved it. */
export function ValueView({ api }: { api: CollectionApi }) {
  const { binders, loadError, reload } = useCollection(api);
  const [history, setHistory] = useState<PriceHistory | null | "none">(null), [error, setError] = useState<string | null>(null), [starting, setStarting] = useState(false);
  const [days, setDays] = useState<number>(365), [how, setHow] = useState<"grew" | "same">("grew");
  const [binder, setBinder] = useState(useSearchParams().get("binder") ?? "");
  /** One card's price in place of the whole collection */
  const [one, setOne] = useState<Mover | null>(null), [more, setMore] = useState(false);

  const everyCard = useMemo(() => (binders ? ownedCards(binders) : null), [binders]);
  const load = useCallback(async () => {
    if (!everyCard || !api.history) return;
    setError(null);
    try { const docs = await api.history.load(); setHistory(docs ? await readHistory(docs.index, docs.grids, new Set(everyCard.map(priceKey))) : "none"); }
    catch { setError("Your price history couldn't be loaded. Check your connection and try again."); }
  }, [api, everyCard]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the database
  useEffect(() => { void load(); }, [load]);
  const start = async () => {
    setStarting(true); setError(null);
    try { await api.history!.start(); await load(); } catch (e) { setError(e instanceof Error ? e.message : "That didn't work. Try again in a minute."); }
    setStarting(false);
  };

  const chosen = binders?.find(b => b.id === binder && !isList(b));
  const cards = useMemo(() => (chosen ? ownedCards([chosen]) : everyCard ?? []), [chosen, everyCard]);
  const view = useMemo(() => {
    if (!history || history === "none" || !cards.length) return null;
    const known = knownPrintings(), now = (c: CollectionCard) => cardPrice(known, c), last = history.dates[history.dates.length - 1];
    const from = days ? dayBefore(last, days) : history.dates[0], at = startIndex(history.dates, from);
    const all = worthOver(cards, history, how, now, at), points = (how === "grew" && !chosen ? withTotals(all, history.totals) : all).slice(at);
    const late = cards.filter(c => !pricedBy(history, c, at));
    const recorded = chosen ? undefined : Object.keys(history.totals).sort()[0];
    return { recorded, from: history.dates[at], last, at, points, moved: movers(cards, history, from), late: how === "same" ? late.reduce((n, c) => n + c.q, 0) : 0 };
  }, [history, cards, chosen, days, how]);

  if (loadError && !binders) return <div className="space-y-3"><Problem>{loadError}</Problem><button type="button" onClick={() => void reload()} className={neutralBtn}>Try again</button></div>;
  const waiting = !error && (!binders || history === null);
  const row = one && history && history !== "none" ? history.prices.get(one.key)?.slice(view!.at) : undefined;
  const series: Series[] = !view ? [] : row ? [{ name: "One copy", ...BLUE, values: [...row] }]
    : [{ name: "Worth", ...BLUE, values: view.points.map(p => p.worth) }, ...(how === "grew" ? [{ name: "Paid", ...AMBER, values: view.points.map(p => p.paid) }] : [])];
  const dates = view?.points.map(p => p.date) ?? [], values = series[0]?.values ?? [], first = values[0] ?? 0, end = values[values.length - 1] ?? 0, change = end - first, show = row ? formatPrice : whole;
  // How much of the change is new cards, and how much is prices
  const added = view && !row && how === "grew" ? view.points[view.points.length - 1].paid - view.points[0].paid : 0;
  const stale = view ? daysBetween(view.last, todayDate()) : 0;

  const list = (title: string, all: Mover[]) => (
    <section className="min-w-0">
      <h3 className="font-semibold mb-1">{title}</h3>
      {all.length === 0 ? <p className="text-sm text-paper-600 dark:text-paper-300">No card moved by 25¢ or more.</p> : (
        <ul className="divide-y divide-paper-200 dark:divide-paper-800">
          {all.slice(0, more ? 50 : SHOWN).map(m => (
            <li key={m.key}>
              <button type="button" onClick={() => { setOne(m); document.getElementById("value-chart")?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }} className="w-full flex items-start gap-3 px-2 -mx-2 py-2.5 text-left rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={cardImage(m.card.id, "small")} alt="" loading="lazy" className="w-9 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words">{m.card.n}</span>
                  <span className="block text-xs text-paper-600 dark:text-paper-300">{m.card.s.toUpperCase()} #{m.card.cn}{m.card.f && `, ${m.card.f}`}{m.q > 1 && `, ${m.q} copies`}</span>
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  <span className={`block font-semibold ${m.to > m.from ? upCls : downCls}`}>{signed((m.to - m.from) * m.q, formatPrice)}</span>
                  <span className="block text-xs text-paper-600 dark:text-paper-300">{formatPrice(m.from)} to {formatPrice(m.to)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <>
      <Link href={chosen ? `/collection?binder=${encodeURIComponent(chosen.id)}` : "/collection"} className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> {chosen?.binder ?? "Collection"}</Link>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 mb-5"><h1 className="text-3xl font-brand font-bold"><span className="washi">Value over time</span></h1><div className="flex flex-wrap gap-2">{!chosen && api.costs && <Link href="/collection/groups" className={neutralBtn}>Profit by group</Link>}{!chosen && <Link href="/collection/report" className={neutralBtn}>Value report to print</Link>}</div></div>
      {error && <div className="mb-5 space-y-3"><Problem>{error}</Problem>{history !== "none" && <button type="button" onClick={() => void load()} className={neutralBtn}>Try again</button>}</div>}
      {waiting && <p role="status" className="flex items-center gap-2 text-paper-600 dark:text-paper-300"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading past prices…</p>}
      {history === "none" && (
        <div className="max-w-xl space-y-4">
          <p>No prices have been recorded yet. Once this is on, the site notes what each of your cards costs every day.</p>
          <button type="button" onClick={() => void start()} disabled={starting} className={primaryBtn}>{starting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} {starting ? "Recording today's prices, about a minute…" : "Start recording prices"}</button>
        </div>
      )}
      {history && history !== "none" && !cards.length && <p>There are no cards here to value yet.</p>}
      {view && (
        <>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3 mb-6">
            <div role="group" aria-label="Time" className="flex flex-wrap gap-1.5">
              {RANGES.map(([label, d]) => <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={`px-2.5 sm:px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${days === d ? "border-sakura-600 dark:border-sakura-400 bg-sakura-50 dark:bg-sakura-950 text-sakura-800 dark:text-sakura-200" : "border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 hover:border-sakura-300 dark:hover:border-sakura-700"}`}>{label}</button>)}
            </div>
            <div className="flex w-full sm:w-auto gap-3">
            <div className="min-w-0 flex-1 sm:w-56"><label className={labelCls} htmlFor="value-of">Cards</label>
              <select id="value-of" value={chosen?.id ?? ""} onChange={e => { setBinder(e.target.value); setOne(null); }} className={inputCls}>
                <option value="">Whole collection</option>
                {(["binder", "deck"] as const).map(k => { const l = binders!.filter(b => !isList(b) && (b.kind === "deck") === (k === "deck")); return l.length > 0 && <optgroup key={k} label={k === "deck" ? "Decks" : "Binders"}>{l.map(b => <option key={b.id} value={b.id}>{b.binder}</option>)}</optgroup>; })}
              </select>
            </div>
            <div className="min-w-0 flex-1 sm:w-56"><label className={labelCls} htmlFor="value-how">Show</label>
              <select id="value-how" value={how} onChange={e => { setHow(e.target.value as "grew" | "same"); setOne(null); }} className={inputCls}>
                <option value="grew">As I added cards</option>
                <option value="same">Prices only</option>
              </select>
            </div>
            </div>
          </div>

          <figure id="value-chart" className="scroll-mt-24 rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 p-4 md:p-6 mb-8">
            <figcaption className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 mb-3">
              <div className="min-w-0">
                <h2 className="font-semibold break-words">{one && row ? `${one.card.n}, ${one.card.s.toUpperCase()} #${one.card.cn}${one.card.f ? `, ${one.card.f}` : ""}` : chosen?.binder ?? "Whole collection"}</h2>
                <p className="tabular-nums"><span className="text-2xl font-bold">{show(end)}</span>{" "}
                  <span className={`font-semibold ${change >= 0 ? upCls : downCls}`}>{signed(change, show)}</span>
                  <span className="text-sm text-paper-600 dark:text-paper-300"> since {longDate(view.from)}</span></p>
                {added >= 1 && <p className="text-sm text-paper-700 dark:text-paper-200 tabular-nums">You added {whole(added)} of cards, and prices did the rest: <span className={`font-semibold ${change - added >= 0 ? upCls : downCls}`}>{signed(change - added)}</span></p>}
              </div>
              {one ? <button type="button" onClick={() => setOne(null)} className={neutralBtn}><X className="w-4 h-4" aria-hidden /> Back to {chosen?.binder ?? "everything"}</button>
                : series.length > 1 && <ul className="flex gap-4 text-sm">{series.map(s => <li key={s.name} className="flex items-center gap-2"><span aria-hidden className={`w-4 h-0.5 ${s.key}`} />{s.name}</li>)}</ul>}
            </figcaption>
            <ValueChart key={`${days}-${one?.key ?? binder}`} dates={dates} series={series} format={show} label={one ? `Price of ${one.card.n}` : "What the cards were worth"} />
            <div className="mt-3 text-sm text-paper-600 dark:text-paper-300 space-y-1 max-w-prose">
              {!one && <p>{how === "grew" ? `Counts each card from the day you added it. Cards you sold or traded away${view.recorded ? ` before ${longDate(view.recorded)}` : ""} aren't in it.` : "Counts the cards you own now the whole way, so only prices move the line."}{view.late > 0 && ` Leaves out ${plural(view.late, "card")} with no price yet on ${longDate(view.from)}, mostly newer sets.`}</p>}
              {stale > 1 && <p>The last recorded prices are from {longDate(view.last)}.</p>}
              <p>TCGplayer market prices. Older ones are from <a href="https://tcgcsv.com" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">TCGCSV</a>, one day a week.</p>
            </div>
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer py-1.5 font-semibold w-fit">See the numbers</summary>
              <div className="mt-2 max-h-72 overflow-auto">
                <table className="w-full max-w-md tabular-nums">
                  <thead><tr className="text-left"><th scope="col" className="py-1 pr-4 font-semibold">Date</th>{series.map(s => <th key={s.name} scope="col" className="py-1 pr-4 font-semibold text-right">{s.name}</th>)}</tr></thead>
                  <tbody>{dates.map((d, i) => ({ d, i })).reverse().map(({ d, i }) => <tr key={d} className="border-t border-paper-100 dark:border-paper-800"><th scope="row" className="py-1 pr-4 text-left font-normal">{longDate(d)}</th>{series.map(s => <td key={s.name} className="py-1 pr-4 text-right">{show(s.values[i])}</td>)}</tr>)}</tbody>
                </table>
              </div>
            </details>
          </figure>

          <h2 className="text-lg font-semibold mb-1">Biggest moves since {longDate(view.from)}</h2>
          <p className="text-sm text-paper-600 dark:text-paper-300 mb-4">Tap a card to see its price over time.</p>
          <div className="grid md:grid-cols-2 gap-x-10 gap-y-8">{list("Up", view.moved.up)}{list("Down", view.moved.down)}</div>
          {!more && Math.max(view.moved.up.length, view.moved.down.length) > SHOWN && <button type="button" onClick={() => setMore(true)} className={`${neutralBtn} mt-4`}>Show more</button>}
          <JumpPanel />
        </>
      )}
    </>
  );
}
