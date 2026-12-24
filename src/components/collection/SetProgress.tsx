"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ListPlus, Loader2 } from "lucide-react";
import { isList, newBinderId, type CollectionCard } from "@/lib/collection";
import { formatPrice, scryfallGet } from "@/lib/cardPrices";
import { inputCls, labelCls, primaryBtn, quietBtn } from "../formStyles";
import { priceOfPrinting, toPrinting, type Printing, type ScryPrint } from "./PrintingPicker";
import { StoreNotice } from "./StoreNotice";
import { BinderOptions, Problem, cardImage, plural, todayDate } from "./ui";
import { useCollection, type CollectionApi } from "./useCollection";

interface ScrySet { code: string; name: string; card_count: number; digital: boolean; released_at: string }
const RARITIES = [["M", "Mythic"], ["R", "Rare"], ["U", "Uncommon"], ["C", "Common"], ["S", "Special"], ["B", "Bonus"]] as const;
const finishOf = (p: Printing) => (p.finishes.includes("nonfoil") ? undefined : p.finishes.includes("foil") ? "foil" as const : "etched" as const);

/** How much of each set the owner has, and what the rest would cost. */
export function SetProgress({ api }: { api: CollectionApi | null }) {
  const store = useCollection(api), { binders, change } = store;
  const router = useRouter(), path = usePathname(), code = useSearchParams().get("set");
  const [sets, setSets] = useState<ScrySet[] | null>(null);
  const [search, setSearch] = useState("");
  const [prints, setPrints] = useState<{ code: string; list: Printing[] } | null>(null);
  const [every, setEvery] = useState(false);
  const [show, setShow] = useState<"all" | "missing" | "have">("all");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { void scryfallGet<{ data: ScrySet[] }>("/sets").then(r => setSets((r?.data ?? []).filter(s => !s.digital && s.card_count > 0))).catch(() => setError("Scryfall didn't answer. Reload to try again.")); }, []);
  useEffect(() => {
    if (!code) return;
    const stop = new AbortController();
    void (async () => {
      const list: Printing[] = [];
      for (let page = 1; ; page++) {
        const r = await scryfallGet<{ data: ScryPrint[]; has_more: boolean }>(`/cards/search?unique=prints&order=set&page=${page}&q=${encodeURIComponent(`e:${code} game:paper`)}`, stop.signal);
        list.push(...(r?.data ?? []).map(toPrinting));
        if (!r?.has_more) break;
      }
      setPrints({ code, list });
    })().catch(() => { if (!stop.signal.aborted) setError("Scryfall didn't answer. Reload to try again."); });
    return () => stop.abort();
  }, [code]);

  /** Copies owned of each printing, and how many different ones in each set */
  const owned = useMemo(() => {
    const ids = new Map<string, number>(), bySet = new Map<string, Set<string>>();
    for (const b of binders ?? []) if (!isList(b)) for (const c of b.cards) {
      if (c.proxy) continue;
      ids.set(c.id, (ids.get(c.id) ?? 0) + c.q);
      if (!bySet.has(c.s)) bySet.set(c.s, new Set());
      bySet.get(c.s)!.add(c.id);
    }
    return { ids, bySet };
  }, [binders]);

  /** The set's cards: one for each name (any version counts), or every version by itself */
  const cards = useMemo(() => {
    if (!prints || prints.code !== code) return null;
    const groups = new Map<string, Printing[]>();
    for (const p of prints.list) { const k = every ? p.id : p.n; groups.set(k, [...(groups.get(k) ?? []), p]); }
    return [...groups.values()].map(list => {
      const have = list.reduce((n, p) => n + (owned.ids.get(p.id) ?? 0), 0), price = (p: Printing) => priceOfPrinting(p, finishOf(p));
      // The version to show, and to buy: one that's owned, else the cheapest
      const p = list.find(x => owned.ids.has(x.id)) ?? [...list].sort((a, b) => (price(a) ?? 1e9) - (price(b) ?? 1e9))[0];
      return { p, have, price: price(p) };
    });
  }, [prints, code, every, owned]);

  if (error && !sets) return <Problem>{error}</Problem>;
  if (!binders || !sets) return store.loadError ? <Problem>{store.loadError}</Problem> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading…</p>;

  if (!code) {
    const q = search.trim().toLowerCase(), list = sets.map(s => ({ ...s, have: owned.bySet.get(s.code)?.size ?? 0 }))
      .filter(s => (q ? s.code === q || s.name.toLowerCase().includes(q) : s.have > 0)).sort((a, b) => b.have / b.card_count - a.have / a.card_count || b.released_at.localeCompare(a.released_at));
    return (
      <>
        <Link href="/collection" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Collection</Link>
        <h1 className="text-3xl font-brand font-bold mb-5"><span className="washi">Sets</span></h1>
        <input type="search" aria-label="Find any set" value={search} onChange={e => setSearch(e.target.value)} placeholder="Find any set by name or code" className={`${inputCls} max-w-md mb-4`} />
        <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {list.slice(0, 150).map(s => (
            <li key={s.code}>
              <button type="button" onClick={() => router.push(`${path}?set=${s.code}`)} className="w-full h-full p-4 rounded-2xl text-left border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 hover:border-sakura-300 dark:hover:border-sakura-700">
                <span className="flex justify-between gap-3"><span className="font-semibold min-w-0 break-words">{s.name}</span><span className="shrink-0 tabular-nums">{Math.floor((s.have / s.card_count) * 100)}%</span></span>
                <span className="block text-sm text-paper-600 dark:text-paper-300 tabular-nums">{s.have} of {plural(s.card_count, "printing")}</span>
                <span className="block h-1.5 mt-2 rounded-full bg-paper-200 dark:bg-paper-800 overflow-hidden"><span className="block h-full bg-sakura-400" style={{ width: `${Math.min(100, (s.have / s.card_count) * 100)}%` }} /></span>
              </button>
            </li>
          ))}
        </ul>
        {!list.length && <p className="text-paper-600 dark:text-paper-300">No set matches.</p>}
      </>
    );
  }

  const got = cards?.filter(c => c.have) ?? [], missing = cards?.filter(c => !c.have) ?? [], cost = missing.reduce((n, c) => n + (c.price ?? 0), 0);
  const shown = show === "missing" ? missing : show === "have" ? got : cards ?? [];
  const target = binders.find(b => b.id === to), setName = sets.find(s => s.code === code)?.name ?? code.toUpperCase(), listName = `${setName}: missing`.slice(0, 80);
  const add = () => {
    const same = !to && binders.find(b => b.binder.toLowerCase() === listName.toLowerCase()), id = to || (same ? same.id : newBinderId(listName, binders.map(b => b.id))), wanted = !target || isList(target);
    const rows = missing.map(({ p, price }): CollectionCard => ({ id: p.id, n: p.n, s: p.s, sn: p.sn, cn: p.cn, r: p.r, q: 1, a: todayDate(), f: finishOf(p), p: wanted ? undefined : price }));
    setError(change([...(same ? [{ op: "delete" as const, id, moveTo: null }] : []), ...(to ? [] : [{ op: "create" as const, id, name: listName, kind: "list" as const }]), { op: "add", to: id, cards: rows }], `Added ${plural(rows.length, "card")} to ${target?.binder ?? listName}`));
  };
  return (
    <>
      <button type="button" onClick={() => router.push(path)} className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> All sets</button>
      <h1 className="text-3xl font-brand font-bold mb-5 break-words"><span className="washi">{setName}</span></h1>
      {!cards ? (error ? <Problem>{error}</Problem> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Getting the set list…</p>) : (
        <>
          <p className="text-lg font-semibold">You have {got.length} of {plural(cards.length, every ? "printing" : "card")} ({cards.length ? Math.floor((got.length / cards.length) * 100) : 0}%).</p>
          {missing.length > 0 && <p>The {missing.length} missing cost about {formatPrice(cost)} today, at the cheapest {every ? "finish" : "version"}.</p>}
          <p className="mt-1 text-sm text-paper-600 dark:text-paper-300">{RARITIES.map(([r, label]) => { const of = cards.filter(c => c.p.r === r); return of.length ? `${label} ${of.filter(c => c.have).length} of ${of.length}` : null; }).filter(Boolean).join(", ")}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 my-4">
            <div role="group" aria-label="Show" className="inline-flex rounded-lg border border-paper-200 dark:border-paper-700 p-0.5 bg-paper-50 dark:bg-paper-800">
              {([["all", "All"], ["missing", "Missing"], ["have", "Have"]] as const).map(([v, label]) => <button key={v} type="button" aria-pressed={show === v} onClick={() => setShow(v)} className={`px-3 py-1.5 text-sm font-medium rounded-md ${show === v ? "bg-white dark:bg-paper-900 shadow-sm" : "text-paper-600 dark:text-paper-300"}`}>{label}</button>)}
            </div>
            <label className="flex items-center gap-2 py-2 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={every} onChange={e => setEvery(e.target.checked)} /> Count every version of a card</label>
          </div>
          {missing.length > 0 && (
            <div className="flex flex-wrap items-end gap-3 mb-5">
              <div className="min-w-56"><label className={labelCls} htmlFor="set-to">Add the missing cards to</label><select id="set-to" value={to} onChange={e => setTo(e.target.value)} className={inputCls}><option value="">A list: {listName}</option><BinderOptions binders={binders} /></select></div>
              <button type="button" onClick={add} className={primaryBtn}><ListPlus className="w-4 h-4" aria-hidden /> Add {missing.length}</button>
            </div>
          )}
          {error && <Problem>{error}</Problem>}
          <ul className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-7 gap-3">
            {shown.map(({ p, have, price }) => (
              <li key={p.id} className="min-w-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={cardImage(p.id, "small")} alt="" loading="lazy" className={`w-full aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800 ${have ? "" : "opacity-40 grayscale"}`} />
                <p className="mt-1 text-sm font-medium truncate">{p.n}</p>
                <p className="text-xs text-paper-600 dark:text-paper-300 tabular-nums">#{p.cn}, {have ? `have ${have}` : price !== undefined ? formatPrice(price) : "no price"}</p>
              </li>
            ))}
          </ul>
          <div className="sticky bottom-3 z-40 mt-6"><StoreNotice store={store} /></div>
        </>
      )}
    </>
  );
}
