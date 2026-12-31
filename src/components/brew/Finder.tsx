"use client";

import React, { useEffect, useRef, useState } from "react";
import { Loader2, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { DOES, FIND_FORMATS, FIND_SORTS, KEYWORDS, RARITIES, TYPES, filtersOn, findPath, findQuery, startFind, stockOf, type Brew, type Find, type Shelf } from "@/lib/brew";
import { cardKey } from "@/lib/cardName";
import { scryfallGet } from "@/lib/cardPrices";
import type { Card } from "@/lib/cardSearch";
import { ManaIcon } from "../ManaIcon";
import { inputCls, labelCls, neutralBtn } from "../formStyles";
import { Problem, plural } from "../collection/ui";
import { CardLook } from "./CardLook";
import { learn, priceOf } from "./cardsByName";
import { Choices, Tile, panelCls, soft, tilesCls } from "./parts";

const STEP = 24, PAGES = 8;
interface Results { of: string; cards: Card[]; total: number; page: number; more: boolean; /** What was in the deck when it was asked */ had: string[] }
/** Filters and results of the deck that is open, so going to another tab and back doesn't lose them */
export interface Search { find: Find | null; results: Results | null; shown: number }
export const NO_SEARCH: Search = { find: null, results: null, shown: STEP };

const chip = (on: boolean) => `min-h-10 px-3 rounded-full border text-sm font-medium transition-colors ${on ? "border-sakura-600 bg-sakura-100 dark:bg-sakura-950 dark:border-sakura-400" : "border-paper-300 dark:border-paper-700"}`;
const flip = (l: string[], v: string) => (l.includes(v) ? l.filter(x => x !== v) : [...l, v]);

/** Find cards to add. It starts at what the commander can have, and every filter can be changed. */
export function Finder({ deck, shelf, search, onSearch, onAdd }: { deck: Brew; shelf: Shelf | null; search: Search; onSearch: (s: (was: Search) => Search) => void; onAdd: (c: Card, maybe?: boolean) => void }) {
  const base = startFind(deck), f = search.find ?? base, [filters, setFilters] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [open, setOpen] = useState<Card | null>(null), [tries, setTries] = useState(0);
  const typing = useRef<ReturnType<typeof setTimeout>>(undefined), box = useRef<HTMLInputElement>(null);
  const key = `${findPath(f, 1)}|${f.mine}`, now = search.results?.of === key ? search.results : null, there = new Set(deck.cards.filter(c => c.board !== "sideboard").map(c => cardKey(c.name)));
  const set = (p: Partial<Find>) => { clearTimeout(typing.current); setError(null); onSearch(s => ({ ...s, find: { ...(s.find ?? base), q: box.current?.value ?? f.q, ...p } })); };
  const later = (p: () => Partial<Find>) => { clearTimeout(typing.current); typing.current = setTimeout(() => set(p()), 450); };
  useEffect(() => () => clearTimeout(typing.current), []);

  // Cards that are free can be few and far between, so a search for them reads on until there are enough
  const read = async (from: Results | null, signal?: AbortSignal): Promise<Results> => {
    const r: Results = from ? { ...from, cards: [...from.cards] } : { of: key, cards: [], total: 0, page: 0, more: true, had: [...there] }, start = r.cards.length;
    for (let n = 0; r.more && n < (f.mine ? PAGES : 1) && r.cards.length < start + STEP; n++) {
      const got = await scryfallGet<{ data: Card[]; has_more: boolean; total_cards: number }>(findPath(f, r.page + 1), signal);
      r.page++; r.more = !!got?.has_more; r.total = got?.total_cards ?? r.total;
      learn(got?.data ?? []);
      r.cards.push(...(got?.data ?? []).filter(c => !f.mine || stockOf(shelf, c.name)?.free));
    }
    return r;
  };
  const failed = (e: unknown) => setError(String(e).includes("answered 4") ? "Scryfall didn't understand that search. Check what you typed, or use fewer filters." : "Scryfall didn't answer. Try again in a moment.");
  const waiting = f.mine && !shelf;
  useEffect(() => {
    if (waiting || now) return;
    const stop = new AbortController();
    void (async () => {
      setBusy(true); setError(null);
      try { const r = await read(null, stop.signal); if (!stop.signal.aborted) onSearch(s => ({ ...s, results: r, shown: STEP })); }
      catch (e) { if (!stop.signal.aborted) failed(e); }
      finally { if (!stop.signal.aborted) setBusy(false); }
    })();
    return () => stop.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is everything the search depends on
  }, [key, waiting, tries]);
  const more = async () => {
    if (!now) return;
    if (search.shown < list.length) return onSearch(s => ({ ...s, shown: s.shown + STEP }));
    setBusy(true); setError(null);
    try { const r = await read(now); onSearch(s => ({ ...s, results: r, shown: s.shown + STEP })); } catch (e) { failed(e); } finally { setBusy(false); }
  };

  // A card added from here stays in its place, marked, so the ones after it don't move under a finger
  const had = new Set(now?.had), list = (now?.cards ?? []).filter(c => !f.fresh || !had.has(cardKey(c.name))), on = filtersOn(f, base);
  const span = (k: "mv" | "power" | "tough" | "usd" | "year", label: string, low = "Any", high = "Any") => (
    <fieldset className="min-w-0">
      <legend className={labelCls}>{label}</legend>
      <div className="flex items-center gap-2">
        {([0, 1] as const).map(i => <input key={`${i}${f[k][i]}`} inputMode="decimal" aria-label={`${label}, ${i ? "at most" : "at least"}`} defaultValue={f[k][i]} placeholder={i ? high : low} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
          onBlur={e => { const v = e.target.value.trim(); if (v !== f[k][i]) set({ [k]: i ? [f[k][0], v] : [v, f[k][1]] }); }} className={`${inputCls} min-w-0`} />).flatMap((x, i) => (i ? [<span key="to" aria-hidden>to</span>, x] : [x]))}
      </div>
    </fieldset>
  );
  const chips = (label: string, options: readonly (readonly [string, string])[], value: string[], put: (l: string[]) => void) => (
    <fieldset><legend className={labelCls}>{label}</legend><div className="flex flex-wrap gap-1.5">{options.map(([v, l]) => <button key={v} type="button" aria-pressed={value.includes(v)} onClick={() => put(flip(value, v))} className={chip(value.includes(v))}>{l}</button>)}</div></fieldset>
  );
  const colors = (value: string, put: (s: string) => void, none: boolean) => (
    <div className="flex flex-wrap gap-1.5">
      {[..."WUBRG"].map(c => <button key={c} type="button" aria-pressed={value.includes(c)} onClick={() => put(value.includes(c) ? value.replace(c, "") : [..."WUBRG"].filter(x => x === c || value.includes(x)).join(""))} className={`p-1.5 rounded-lg border ${value.includes(c) ? "border-sakura-600 bg-sakura-100 dark:bg-sakura-950 dark:border-sakura-400" : "border-paper-300 dark:border-paper-700 opacity-60"}`}><ManaIcon symbol={c} size={26} /></button>)}
      {none && <button type="button" aria-pressed={value === "C"} onClick={() => put(value === "C" ? "" : "C")} className={chip(value === "C")}>Colorless</button>}
    </div>
  );
  const typed = (k: "sub" | "set", label: string, hint: string) => <div><label className={labelCls} htmlFor={`fi-${k}`}>{label}</label><input key={f[k]} id={`fi-${k}`} defaultValue={f[k]} placeholder={hint} autoComplete="off" onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={e => { if (e.target.value.trim() !== f[k]) set({ [k]: e.target.value.trim() }); }} className={inputCls} /></div>;

  return (
    <>
      <form role="search" onSubmit={e => { e.preventDefault(); set({}); box.current?.blur(); }} className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-paper-500" aria-hidden />
          <input ref={box} type="search" enterKeyHint="search" autoComplete="off" aria-label="Card name" defaultValue={f.q} placeholder="Card name" onChange={() => later(() => ({}))} className={`${inputCls} !pl-9 h-11`} />
        </div>
        <button type="button" aria-expanded={filters} onClick={() => setFilters(v => !v)} className={neutralBtn}><SlidersHorizontal className="w-4 h-4" aria-hidden /> Filters{on > 0 && ` (${on})`}</button>
      </form>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
        <label className="flex items-center gap-2 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={f.mine} onChange={e => set({ mine: e.target.checked })} /> Only cards I have free</label>
        <label className="flex items-center gap-2 ml-auto"><span className="sr-only">Order</span><select value={f.sort} onChange={e => set({ sort: e.target.value as Find["sort"], flip: false })} className={`${inputCls} min-h-11 w-auto`}>{Object.entries(FIND_SORTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      </div>
      {filters && (
        <div className={`mt-3 p-4 space-y-5 ${panelCls}`}>
          <fieldset>
            <legend className={labelCls}>Fits in these colors</legend>
            <div className="flex flex-wrap items-center gap-2">{colors(f.ci ?? "", s => set({ ci: s }), false)}<button type="button" aria-pressed={f.ci === null} onClick={() => set({ ci: f.ci === null ? base.ci ?? "" : null })} className={chip(f.ci === null)}>Any</button></div>
            <p className={`mt-1.5 text-xs ${soft}`}>{f.ci === null ? "Cards of any color identity." : `${f.ci === base.ci ? "Your commander's colors. " : ""}${f.ci ? "" : "Only colorless cards."}`}</p>
          </fieldset>
          <fieldset>
            <legend className={labelCls}>The card&apos;s own colors</legend>
            <div className="flex flex-wrap items-center gap-2">{colors(f.colors, s => set({ colors: s }), true)}{f.colors.length > 1 && <Choices label="How the colors count" options={[["any", "Any of"], ["all", "All of"], ["is", "Exactly"]] as const} value={f.how} onPick={how => set({ how })} />}</div>
          </fieldset>
          {chips("What it does", DOES, f.does, does => set({ does }))}
          <div><label className={labelCls} htmlFor="fi-text">Says on the card</label><input key={f.text} id="fi-text" defaultValue={f.text} placeholder="draw a card, whenever ~ attacks" autoComplete="off" onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={e => { if (e.target.value.trim() !== f.text) set({ text: e.target.value.trim() }); }} className={inputCls} /><p className={`mt-1.5 text-xs ${soft}`}>Commas between things it has to say. ~ stands for the card&apos;s name.</p></div>
          <fieldset><legend className={labelCls}>Type</legend><div className="flex flex-wrap gap-1.5">{TYPES.map(t => <button key={t} type="button" aria-pressed={f.types.includes(t)} onClick={() => set({ types: flip(f.types, t) })} className={chip(f.types.includes(t))}>{t}</button>)}<button type="button" aria-pressed={f.legendary} onClick={() => set({ legendary: !f.legendary })} className={chip(f.legendary)}>Legendary</button></div></fieldset>
          <div className="grid grid-cols-2 gap-4">
            {typed("sub", "Subtype", "Goblin, Aura")}{typed("set", "Set codes", "fdn, cmm")}
            {span("mv", "Mana value")}{span("usd", "Price ($)")}{span("power", "Power")}{span("tough", "Toughness")}{span("year", "Printed in", "Year", "Year")}
            <div><label className={labelCls} htmlFor="fi-format">Legal in</label><select id="fi-format" value={f.format} onChange={e => set({ format: e.target.value })} className={inputCls}><option value="">Any format</option>{Object.entries(FIND_FORMATS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          </div>
          {chips("Rarity", Object.entries(RARITIES), f.rarity, rarity => set({ rarity }))}
          {chips("Keywords, all that you pick", KEYWORDS.map(k => [k, k] as const), f.keywords, keywords => set({ keywords }))}
          <fieldset><legend className={labelCls}>Game Changers</legend><Choices label="Game Changers" options={[["", "Show"], ["not", "Leave out"], ["only", "Only these"]] as const} value={f.changers} onPick={changers => set({ changers })} /></fieldset>
          <div className="flex flex-wrap items-center gap-x-6">
            <label className="flex items-center gap-2 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={f.fresh} onChange={e => set({ fresh: e.target.checked })} /> Hide what is in the deck</label>
            <label className="flex items-center gap-2 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={f.flip} onChange={e => set({ flip: e.target.checked })} /> Turn the order around</label>
          </div>
          <button type="button" disabled={!on} onClick={() => set({ ...base, sort: f.sort })} className={neutralBtn}><RotateCcw className="w-4 h-4" aria-hidden /> Back to the start</button>
          <p className={`text-xs ${soft} break-words`}>As Scryfall reads it: {findQuery(f)}</p>
        </div>
      )}
      <p role="status" className={`mt-3 min-h-6 text-sm tabular-nums ${soft}`}>
        {busy || waiting || (!now && !error) ? <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Searching…</span>
          : now && (f.mine ? (list.length ? `${plural(list.length, "card")} you have free${now.more ? " so far" : ""}` : now.more ? "None of yours yet" : "You have no free card like that.") : now.total ? plural(now.total, "card") : "No card matches all of that.")}
      </p>
      {error && <div className="flex flex-wrap items-center gap-3"><Problem>{error}</Problem><button type="button" onClick={() => setTries(n => n + 1)} className={neutralBtn}>Try again</button></div>}
      {now && (
        <>
          <ul className={`mt-2 ${tilesCls}`}>{list.slice(0, search.shown).map(c => <Tile key={c.id} name={c.name} id={(f.set ? undefined : stockOf(shelf, c.name)?.copy?.id) ?? c.id} price={priceOf(c)} shelf={shelf} inDeck={there.has(cardKey(c.name))} onAdd={() => onAdd(c)} onOpen={() => setOpen(c)} />)}</ul>
          {(search.shown < list.length || now.more) && <div className="mt-6 flex justify-center"><button type="button" disabled={busy} onClick={() => void more()} className={neutralBtn}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} {f.mine && now.more && search.shown >= list.length ? "Keep looking" : "Show more"}</button></div>}
        </>
      )}
      {open && <CardLook name={open.name} card={open} shelf={shelf} inDeck={there.has(cardKey(open.name))} onAdd={() => { onAdd(open); setOpen(null); }} onMaybe={() => { onAdd(open, true); setOpen(null); }} onClose={() => setOpen(null)} />}
    </>
  );
}
