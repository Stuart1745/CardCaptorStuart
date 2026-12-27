"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Search, SlidersHorizontal } from "lucide-react";
import { formatPrice, scryfallGet } from "@/lib/cardPrices";
import { FORMATS, NO_QUERY, SORTS, TYPES, ownedCounts, ownedOf, readQuery, scryfallQuery, writeQuery, type Card, type CardQuery, type SetRow } from "@/lib/cardSearch";
import { ManaIcon } from "../ManaIcon";
import { inputCls, labelCls, neutralBtn } from "../formStyles";
import { Problem, cardImage, plural } from "../collection/ui";
import { useOwner } from "./useOwner";

const soft = "text-paper-600 dark:text-paper-300";
/** Cards drawn at once, and pages of 175 read in one go while looking for owned ones */
const STEP = 60, PAGES = 8;
interface Results { of: string; cards: Card[]; total: number; page: number; more: boolean }
/** The last search, so going back to it from a card shows the same place at once */
let last: { results: Results; shown: number } | null = null;

const EXAMPLES: [string, Partial<CardQuery>][] = [
  ["Black removal under $1", { q: "otag:removal", colors: "B", max: "1", format: "commander" }],
  ["Green ramp for Commander", { q: "otag:ramp", colors: "G", format: "commander" }],
  ["Legendary dragons", { q: "t:dragon", type: "Legendary" }],
  ["Game Changers", { q: "is:gamechanger" }],
];

let sets: Promise<{ soon: SetRow[]; out: SetRow[] }> | null = null;
/** The next sets and the latest ones, each a tap from its cards */
function Sets({ path }: { path: string }) {
  const [got, setGot] = useState<{ soon: SetRow[]; out: SetRow[]; now: number } | null>(null);
  useEffect(() => {
    let gone = false;
    sets ??= fetch("/api/sets?browse=1").then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
    // The search works without them, so a failure isn't worth a message
    sets.then(s => { if (!gone) setGot({ ...s, now: Date.now() }); }, () => { sets = null; });
    return () => { gone = true; };
  }, []);
  if (!got) return null;
  const away = (on: string) => { const d = Math.ceil((Date.parse(`${on}T12:00:00`) - got.now) / 864e5); return d <= 1 ? "tomorrow" : d < 21 ? `in ${d} days` : d < 60 ? `in ${Math.round(d / 7)} weeks` : `in ${Math.round(d / 30.4)} months`; };
  const list = (title: string, rows: SetRow[], soon: boolean) => rows.length > 0 && (
    <section className="mt-8">
      <h2 className="text-xl font-brand font-bold">{title}</h2>
      <ul className="mt-2 divide-y divide-paper-200 dark:divide-paper-800">
        {rows.map(s => {
          const when = new Date(`${s.on}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
          const text = <><span className="font-medium">{s.name}</span><span className={`block text-sm tabular-nums ${soft}`}>{when}{soon && `, ${away(s.on)}`}{soon ? `. ${s.cards ? `${plural(s.cards, "card")} shown so far` : "No cards shown yet"}` : ""}</span></>;
          return <li key={s.code}>{s.cards ? <Link href={`${path}?${writeQuery({ ...NO_QUERY, q: `set:${s.code}`, sort: "set" })}`} prefetch={false} className="block py-2.5 -mx-2 px-2 rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800">{text}</Link> : <div className="py-2.5">{text}</div>}</li>;
        })}
      </ul>
      {soon && <p className={`mt-2 text-sm ${soft}`}>Prereleases are usually the weekend before. Your store has its own dates.</p>}
    </section>
  );
  return <>{list("Coming out", got.soon, true)}{list("Latest sets", got.out, false)}</>;
}

/** Find any card, by name, by what it says or by what it costs. */
export function CardSearch() {
  const router = useRouter(), path = usePathname(), params = useSearchParams(), { mine, store } = useOwner();
  const asked = readQuery(params), query = { ...asked, mine: asked.mine && mine }, search = scryfallQuery(query), key = `${search}|${query.sort}|${query.mine}`;
  const owned = useMemo(() => (store.binders ? ownedCounts(store.binders) : null), [store.binders]);
  const [results, setResults] = useState<Results | null>(last?.results ?? null), [shown, setShown] = useState(last?.shown ?? STEP);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [filters, setFilters] = useState(false);
  const typing = useRef<ReturnType<typeof setTimeout>>(undefined), box = useRef<HTMLInputElement>(null);
  const now = results?.of === key ? results : null;

  const set = (c: Partial<CardQuery>) => {
    clearTimeout(typing.current); setError(null);
    const q = writeQuery({ ...asked, q: box.current?.value ?? asked.q, ...c });
    router.replace(q ? `${path}?${q}` : path, { scroll: false });
  };
  useEffect(() => () => clearTimeout(typing.current), []);
  // An example or the Back button changes the search too; what is being typed is left alone
  useEffect(() => { if (box.current && document.activeElement !== box.current) box.current.value = asked.q; }, [asked.q]);

  // Owned cards can be few and far between, so a search for them reads on until there are enough
  const read = async (from: Results | null, signal?: AbortSignal): Promise<Results> => {
    const r: Results = from ? { ...from, cards: [...from.cards] } : { of: key, cards: [], total: 0, page: 0, more: true }, start = r.cards.length;
    for (let n = 0; r.more && n < (query.mine ? PAGES : 1) && r.cards.length < start + STEP; n++) {
      const got = await scryfallGet<{ data: Card[]; has_more: boolean; total_cards: number }>(`/cards/search?unique=cards&order=${query.sort}${query.sort === "usd" ? "&dir=desc" : ""}&page=${r.page + 1}&q=${encodeURIComponent(search!)}`, signal);
      r.page++; r.more = !!got?.has_more; r.total = got?.total_cards ?? r.total;
      r.cards.push(...(got?.data ?? []).filter(c => !query.mine || ownedOf(owned, c.name)));
    }
    return r;
  };
  const show = (r: Results, n: number) => { last = { results: r, shown: n }; setResults(r); setShown(n); };
  const failed = (e: unknown) => setError(String(e).includes("answered 4") ? "Scryfall didn't understand that search. Check the spelling, or try fewer words." : "Scryfall didn't answer. Try again in a moment.");

  const waiting = query.mine && !owned;
  useEffect(() => {
    if (!search || waiting || last?.results.of === key) return;
    const stop = new AbortController();
    void (async () => {
      setBusy(true); setError(null);
      try { const r = await read(null, stop.signal); if (!stop.signal.aborted) show(r, STEP); }
      catch (e) { if (!stop.signal.aborted) failed(e); }
      finally { if (!stop.signal.aborted) setBusy(false); }
    })();
    return () => stop.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is everything the search depends on
  }, [key, waiting]);

  const more = async () => {
    if (!now) return;
    if (shown < now.cards.length) return show(now, shown + STEP);
    setBusy(true); setError(null);
    try { show(await read(now), shown + STEP); } catch (e) { failed(e); } finally { setBusy(false); }
  };

  const count = [query.colors, query.type, query.format, query.max, query.mine].filter(Boolean).length;
  const pick = (k: "type" | "format" | "sort", label: string, options: [string, string][], any?: string) => (
    <div>
      <label className={labelCls} htmlFor={`cards-${k}`}>{label}</label>
      <select id={`cards-${k}`} value={query[k]} onChange={e => set({ [k]: e.target.value })} className={inputCls}>{any && <option value="">{any}</option>}{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </div>
  );
  const flip = (c: string) => set({ colors: c === "C" ? (query.colors === "C" ? "" : "C") : query.colors.includes(c) ? query.colors.replace(c, "") : query.colors.replace("C", "") + c });

  return (
    <>
      <h1 className="text-3xl font-brand font-bold"><span className="washi">Cards</span></h1>
      <form role="search" onSubmit={e => { e.preventDefault(); set({}); box.current?.blur(); }} className="mt-6 flex gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-paper-500" aria-hidden />
          <input ref={box} type="search" enterKeyHint="search" autoComplete="off" aria-label="Card name or search" defaultValue={asked.q} placeholder="Card name, or a search like t:elf o:draw"
            onChange={() => { clearTimeout(typing.current); typing.current = setTimeout(() => set({}), 450); }} className={`${inputCls} pl-9 h-11`} />
        </div>
        <button type="button" aria-expanded={filters} onClick={() => setFilters(v => !v)} className={neutralBtn}><SlidersHorizontal className="w-4 h-4" aria-hidden /> Filters{count > 0 && ` (${count})`}</button>
      </form>
      {filters && (
        <div className="mt-4 p-4 rounded-xl bg-white dark:bg-paper-900 border border-paper-200 dark:border-paper-800 space-y-4">
          <fieldset>
            <legend className={labelCls}>Fits in these colors</legend>
            <div className="flex flex-wrap gap-2">
              {[..."WUBRG"].map(c => <button key={c} type="button" aria-pressed={query.colors.includes(c)} onClick={() => flip(c)} className={`p-2 rounded-lg border ${query.colors.includes(c) ? "border-sakura-600 bg-sakura-100 dark:bg-sakura-950 dark:border-sakura-400" : "border-paper-200 dark:border-paper-700"}`}><ManaIcon symbol={c} size={26} /></button>)}
              <button type="button" aria-pressed={query.colors === "C"} onClick={() => flip("C")} className={`px-3 rounded-lg border text-sm font-medium ${query.colors === "C" ? "border-sakura-600 bg-sakura-100 dark:bg-sakura-950 dark:border-sakura-400" : "border-paper-200 dark:border-paper-700"}`}>Colorless</button>
            </div>
          </fieldset>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {pick("type", "Type", TYPES.map(t => [t, t]), "Any")}
            {pick("format", "Legal in", Object.entries(FORMATS), "Any format")}
            <div><label className={labelCls} htmlFor="cards-max">Costs at most ($)</label><input key={query.max} id="cards-max" inputMode="decimal" defaultValue={query.max} placeholder="Any price" onBlur={e => { if (e.target.value.trim() !== query.max) set({ max: e.target.value.trim() }); }} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} className={inputCls} /></div>
            {pick("sort", "Order", Object.entries(SORTS))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-6">
            {mine && <label className="flex items-center gap-2 py-2 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={query.mine} onChange={e => set({ mine: e.target.checked })} /> Only cards I own</label>}
            {count > 0 && <button type="button" onClick={() => set({ ...NO_QUERY, q: asked.q, sort: asked.sort })} className={neutralBtn}>Clear filters</button>}
          </div>
        </div>
      )}

      {!search ? (
        <div className="mt-8 max-w-prose">
          <p>Type part of a name, or use <a href="https://scryfall.com/docs/syntax" target="_blank" rel="noopener noreferrer" className="font-medium text-sakura-700 dark:text-sakura-300 underline underline-offset-2">Scryfall&apos;s search words</a> to look for what a card does.</p>
          <div className="mt-4 flex flex-wrap gap-2">{EXAMPLES.map(([label, c]) => <Link key={label} href={`${path}?${writeQuery({ ...NO_QUERY, ...c })}`} className={neutralBtn}>{label}</Link>)}</div>
          <Sets path={path} />
        </div>
      ) : (
        <div className="mt-6">
          <p role="status" className={`min-h-6 text-sm ${soft}`}>
            {busy || waiting || (!now && !error) ? <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Searching…</span>
              : now && (query.mine ? (now.cards.length ? `${plural(now.cards.length, "card")} you own${now.more ? " so far" : ""}` : now.more ? "None of yours yet" : "You don't own a card like that.") : now.total ? plural(now.total, "card") : "No card matches that.")}
          </p>
          {error && <div className="mt-2"><Problem>{error}</Problem></div>}
          {now && (
            <>
              <ul className="mt-3 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-3 gap-y-5">
                {now.cards.slice(0, shown).map(c => {
                  const price = c.prices.usd ?? c.prices.usd_foil ?? c.prices.usd_etched, have = ownedOf(owned, c.name);
                  return (
                    <li key={c.id}>
                      <Link href={`/cards/${c.id}`} prefetch={false} className="group block">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={cardImage(c.id, "normal")} alt="" loading="lazy" className="w-full aspect-[488/680] rounded-[4.5%/3.2%] bg-paper-200 dark:bg-paper-800 ring-1 ring-paper-900/10 dark:ring-white/10 group-hover:ring-2 group-hover:ring-sakura-500" />
                        <span className="mt-2 block text-sm font-medium leading-snug">{c.name}</span>
                        <span className={`block text-xs tabular-nums ${soft}`}>{price ? formatPrice(parseFloat(price)) : "No price"}{have > 0 && <span className="font-semibold text-emerald-700 dark:text-emerald-400"> · You own {have}</span>}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {(shown < now.cards.length || now.more) && <div className="mt-8 flex justify-center"><button type="button" disabled={busy} onClick={() => void more()} className={neutralBtn}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} {query.mine && shown >= now.cards.length ? "Look further" : "Show more"}</button></div>}
            </>
          )}
        </div>
      )}
    </>
  );
}
