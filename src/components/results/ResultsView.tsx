"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronRight, Loader2 } from "lucide-react";
import type { BoxEv } from "@/lib/boxEv";
import { costOf, packsOf, worthOf, type Opening, type Pull } from "@/lib/boxResults";
import { knownPrintings, pricePrintings, printingPrice, type PriceRows } from "@/lib/cardPrices";
import { neutralBtn, quietBtn } from "../formStyles";
import { Problem, downCls, plural, signed, upCls, whole } from "../collection/ui";
import type { CollectionApi } from "../collection/useCollection";
import { BoxResults } from "./BoxResults";
import type { ResultBox, ResultsApi } from "./useResultsApi";

const soft = "text-paper-600 dark:text-paper-300";
/** An average pack and the sealed price; null while they're being looked up */
export interface About { ev: BoxEv | null; market: number | null }

/** What came out of the packs that were opened: one box (`?box=`), or all of them. */
export function ResultsView({ api, cards }: { api: ResultsApi; cards: CollectionApi }) {
  const id = useSearchParams().get("box");
  const [data, setData] = useState<{ boxes: ResultBox[]; openings: Opening[] } | null>(null), [error, setError] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => {
    let gone = false;
    api.load().then(d => { if (!gone) { setData(d); setError(false); } }, () => { if (!gone) setError(true); });
    return () => { gone = true; };
  }, [api, tries]);

  const box = data?.boxes.find(b => b.id === id);
  // Only what is on the page is looked up
  const shown = useMemo(() => (!data ? [] : box ? [box] : data.boxes.filter(b => data.openings.some(o => o.boxId === b.id))), [data, box]);
  const [about, setAbout] = useState<Record<string, About>>({}), asking = shown.filter(b => !(b.id in about)).map(b => b.id).join();
  useEffect(() => {
    if (!asking) return;
    let gone = false;
    for (const b of shown.filter(b => asking.split(",").includes(b.id))) void Promise.all([api.ev(b), api.market(b)]).then(([ev, market]) => { if (!gone) setAbout(a => ({ ...a, [b.id]: { ev, market: market ?? b.marketPrice ?? null } })); });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `asking` says which boxes
  }, [api, asking]);

  const [rows, setRows] = useState<PriceRows>({}), [priced, setPriced] = useState(false);
  const ids = useMemo(() => [...new Set((data?.openings ?? []).filter(o => !box || o.boxId === box.id).flatMap(o => o.cards.map(c => c.id)))].sort().join(), [data, box]);
  useEffect(() => {
    if (!data) return;
    const stop = new AbortController();
    void (async () => {
      setRows(r => ({ ...knownPrintings(), ...r }));
      const r = ids ? await pricePrintings(ids.split(","), undefined, stop.signal).catch(() => null) : null;
      if (stop.signal.aborted) return;
      if (r) setRows(now => ({ ...now, ...r.rows }));
      setPriced(true);
    })();
    return () => stop.abort();
  }, [data, ids]);
  const priceNow = (c: Pull) => printingPrice(rows[c.id], c.f);
  const loading = (text: string) => <p role="status" className={`flex items-center gap-2 ${soft}`}><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> {text}</p>;

  if (box && data) return (
    <BoxResults key={box.id} api={api} cards={cards} box={box} about={about[box.id] ?? null} openings={data.openings.filter(o => o.boxId === box.id)} priceNow={priceNow} pricing={!priced} addRows={r => setRows(now => ({ ...now, ...r }))}
      onChange={(openings, remaining) => setData(d => d && { boxes: d.boxes.map(b => (b.id === box.id ? { ...b, remaining } : b)), openings: [...d.openings.filter(o => o.boxId !== box.id), ...openings] })} />
  );

  const opened = shown.map(b => {
    const l = data!.openings.filter(o => o.boxId === b.id), a = about[b.id], w = worthOf(l, priceNow), c = costOf(l, { ...b, market: a?.market }), packs = packsOf(l);
    return { b, packs, worth: w.worth, ...c, average: a?.ev ? a.ev.perPack * packs : null, last: l.reduce((d, o) => (o.on > d ? o.on : d), "") };
  }).sort((a, b) => b.last.localeCompare(a.last));
  const known = opened.filter(o => o.cost !== null), sum = (of: (o: (typeof opened)[number]) => number) => known.reduce((n, o) => n + of(o), 0), ahead = sum(o => o.worth) - sum(o => o.cost!);
  const rest = data?.boxes.filter(b => !shown.includes(b)) ?? [];
  const list = "bg-white dark:bg-paper-900 rounded-2xl border border-paper-200 dark:border-paper-800 divide-y divide-paper-100 dark:divide-paper-800 overflow-hidden";
  const item = "group flex items-center gap-3 px-4 py-3", name = "block font-medium break-words group-hover:text-sakura-700 dark:group-hover:text-sakura-300";
  return (
    <>
      <Link href="/play-box" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Play Box</Link>
      <h1 className="text-3xl font-brand font-bold mb-5"><span className="washi">Box results</span></h1>
      {error && <div className="space-y-3"><Problem>Your box results couldn&apos;t be loaded. Check your connection and try again.</Problem><button type="button" onClick={() => setTries(n => n + 1)} className={neutralBtn}>Try again</button></div>}
      {!data && !error && loading("Loading your box results…")}
      {data && !opened.length && <p className="max-w-prose mb-6">Scan the cards from packs you open, and see what they&apos;re worth against what you paid. Pick the box they came from.</p>}
      {opened.length > 0 && (
        <>
          {!priced ? loading("Getting today's prices…") : known.length > 0 && (
            <p className="mb-5 text-lg tabular-nums">{plural(sum(o => o.packs), "pack")} opened: <strong>{whole(sum(o => o.worth))}</strong> of cards for {whole(sum(o => o.cost!))}, <strong className={ahead >= 0 ? upCls : downCls}>{whole(Math.abs(ahead))} {ahead >= 0 ? "ahead" : "behind"}</strong>.</p>
          )}
          <ul className={`${list} mb-8`}>{opened.map(o => (
            <li key={o.b.id}><Link href={`/play-box/results?box=${encodeURIComponent(o.b.id)}`} className={item}>
              <span className="flex-1 min-w-0"><span className={name}>{o.b.name}</span><span className={`block text-sm tabular-nums ${soft}`}>{plural(o.packs, "pack")}{o.cost !== null && `, ${whole(o.cost)} ${o.sealed ? "at today's sealed price" : "paid"}`}</span></span>
              <span className="shrink-0 text-right tabular-nums"><span className="block font-semibold">{whole(o.worth)}</span>{o.cost !== null && <span className={`block text-sm font-medium ${o.worth >= o.cost ? upCls : downCls}`}>{signed(o.worth - o.cost)}</span>}</span>
              <ChevronRight className={`w-4 h-4 shrink-0 ${soft}`} aria-hidden />
            </Link></li>
          ))}</ul>
        </>
      )}
      {rest.length > 0 && (
        <section>
          {opened.length > 0 && <h2 className="text-lg font-semibold mb-2">Nothing recorded yet</h2>}
          <ul className={list}>{rest.map(b => (
            <li key={b.id}><Link href={`/play-box/results?box=${encodeURIComponent(b.id)}`} className={item}>
              <span className="flex-1 min-w-0"><span className={name}>{b.name}</span><span className={`block text-sm ${soft}`}>{b.type}, {b.remaining} of {b.total} packs left</span></span>
              <ChevronRight className={`w-4 h-4 shrink-0 ${soft}`} aria-hidden />
            </Link></li>
          ))}</ul>
        </section>
      )}
    </>
  );
}
