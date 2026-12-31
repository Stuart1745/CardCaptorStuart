"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Papa from "papaparse";
import { ArrowLeft, ArrowLeftRight, BellPlus, ShoppingCart, ChartLine, ChevronRight, Copy, Crown, Download, FolderInput, FolderPlus, HandCoins, Heart, Inbox, Layers, Lightbulb, Loader2, Pencil, Plus, ScanLine, Search, SlidersHorizontal, Trash2, Upload } from "lucide-react";
import { CONDITIONS, CONDITION_LABEL, LANGUAGES, countOf, isList, newBinderId, paidOf, rowKey, toLines, toManaBoxRows, type CardPick, type CollectionBinder, type CollectionCard } from "@/lib/collection";
import { isPile, stapleBinder, tradeBinder } from "@/lib/putAway";
import { tradeOps } from "@/lib/sell";
import { knownRules } from "./putAwayApi";
import { CARD_TYPES, formatPrice, knownPrintings, pricePrintings, scryfallGet, type PriceRows } from "@/lib/cardPrices";
import type { PriceKind } from "@/lib/storePrices";
import { dangerBtn, inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { FloatingPreview } from "../FloatingPreview";
import { ManaBoxImporter } from "../ManaBoxImporter";
import { AppChanges } from "./AppChanges";
import { Backups } from "./Backups";
import { AddCardDialog, CardDialog } from "./CardDialogs";
import { BinderField, BinderPicker } from "./BinderPicker";
import { BulkDialog, Dialog, MARKS, Problem, aboutCopy, cardImage, downCls, plural, signed, upCls, whole } from "./ui";
import { PasteList } from "./PasteList";
import { OfflineNote, StoreNotice } from "./StoreNotice";
import { StoreRatesDialog } from "./StoreRatesDialog";
import { useStorePrices } from "./useStorePrices";
import { useCollection, type CollectionApi } from "./useCollection";

type Item = CollectionCard & { from: string; binder: string; rk: string; key: string };
const SORTS = {
  value: "Most valuable", added: "Recently added", name: "Name", set: "Set and number", color: "Color", type: "Card type", rarity: "Rarity",
  paid: "Most paid", gain: "Biggest gain", loss: "Biggest loss",
} as const;
type Sort = keyof typeof SORTS;
const COLORS = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", M: "Multicolor", C: "Colorless" } as const;
const RARITIES = { M: "Mythic", R: "Rare", U: "Uncommon", C: "Common", S: "Special", B: "Bonus" } as const;
const NO_FILTERS = { finish: "", color: "", type: "", rarity: "", set: "", condition: "", language: "", mark: "", over: "", under: "" };

const PAGE = 60;
const selectCls = "py-2 px-3 rounded-lg border border-paper-200 dark:border-paper-700 bg-white dark:bg-paper-900 text-paper-900 dark:text-paper-100 max-w-full";

export function CollectionView({ api }: { api: CollectionApi | null }) {
  const store = useCollection(api);
  const { binders, change, notice, setNotice, saving } = store;
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  /** A binder's ID, "all" for every card, or nothing for the list of binders */
  const open = params.get("binder");
  const current = binders?.find(b => b.id === open);
  const go = (id: string | null) => { setPicked(new Set()); setShown(PAGE); setQuery(""); router.push(id ? `${path}?binder=${encodeURIComponent(id)}` : path); };

  // --- Prices: the last known ones at once, then today's ---
  const [rows, setRows] = useState<PriceRows | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [incomplete, setIncomplete] = useState(false);
  const [retry, setRetry] = useState(0);
  const ids = useMemo(() => [...new Set((binders ?? []).flatMap(b => b.cards.map(c => c.id)))].sort().join(), [binders]);
  useEffect(() => {
    if (!ids) return;
    const stop = new AbortController(), list = ids.split(",");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from this browser's storage
    setRows(knownPrintings());
    pricePrintings(list, (done, total) => { if (!stop.signal.aborted) setProgress(done < total ? { done, total } : null); }, stop.signal)
      .then(r => { if (!stop.signal.aborted) { setRows(r.rows); setIncomplete(!r.complete); setProgress(null); } })
      .catch(() => { if (!stop.signal.aborted) { setIncomplete(true); setProgress(null); } });
    return () => stop.abort();
  }, [ids, retry]);
  const stores = useStorePrices(api, ids, rows), { by } = stores;
  /** Which price the cards are shown at */
  const [kindOfPrice, setPrice] = useState<PriceKind>("market");
  const priceOf = useCallback((c: CollectionCard) => by(kindOfPrice, c), [by, kindOfPrice]);
  const atMarket = kindOfPrice === "market";
  /** Enough is priced to show a total: everything has been heard of at least once */
  const priced = !!rows && (!progress || ids.split(",").every(id => id in rows));

  // --- What is shown ---
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState<Sort>("value");
  const [shown, setShown] = useState(PAGE);
  /** One line for each card, all its printings together */
  const [together, setTogether] = useState(false);
  /** Names of the cards a Scryfall search found, to look for by rules text, mana value and so on */
  const [found, setFound] = useState<{ q: string; names: Set<string> } | null>(null);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const ask = async (q: string) => {
    setAskError(null);
    if (!q.trim()) return setFound(null);
    setAsking(true);
    try {
      const names = new Set<string>();
      for (let page = 1; page <= 12; page++) {
        const r = await scryfallGet<{ data: { name: string }[]; has_more: boolean }>(`/cards/search?unique=cards&page=${page}&q=${encodeURIComponent(q)}`);
        for (const c of r?.data ?? []) names.add(c.name);
        if (!r?.has_more) break;
        if (page === 12) setAskError("That matches more than 2,100 cards, so only the first ones are looked for. Narrow it down to be sure.");
      }
      setFound({ q, names }); setShown(PAGE);
    } catch { setAskError("Scryfall couldn't answer that. Check the search and try again."); }
    finally { setAsking(false); }
  };
  const filterCount = Object.values(filters).filter(Boolean).length + (found ? 1 : 0);
  const setFilter = (f: Partial<typeof NO_FILTERS>) => { setFilters(v => ({ ...v, ...f })); setShown(PAGE); };
  const listing = !!current || open === "all" || !!query.trim() || filterCount > 0;

  const items = useMemo<Item[]>(() => (current ? [current] : (binders ?? []).filter(b => !isList(b))).flatMap(b =>
    b.cards.map(c => { const rk = rowKey(c); return { ...c, from: b.id, binder: b.binder, rk, key: `${b.id}/${rk}` }; })), [binders, current]);

  const filtered = useMemo(() => {
    if (!listing) return [];
    const q = query.trim().toLowerCase(), f = filters;
    const price = (c: CollectionCard) => priceOf(c) ?? 0;
    const color = (c: CollectionCard) => { const s = rows?.[c.id]?.[3] ?? ""; return s.length > 1 ? "M" : s || "C"; };
    const type = (c: CollectionCard) => rows?.[c.id]?.[4] ?? "Other";
    const list = items.filter(c =>
      (!f.finish || (f.finish === "foil") === !!c.f) && (!f.color || color(c) === f.color) && (!f.type || type(c) === f.type) && (!f.rarity || c.r === f.rarity)
      && (!f.set || c.s === f.set) && (!f.condition || (c.c ?? "near_mint") === f.condition) && (!f.language || (c.l ?? "en") === f.language) && (!f.mark || !!c[f.mark as keyof typeof MARKS]) && (!found || found.names.has(c.n))
      && (!f.over || price(c) >= Number(f.over)) && (!f.under || price(c) < Number(f.under))
      && (!q || c.n.toLowerCase().includes(q) || c.s === q || c.sn.toLowerCase().includes(q)));
    const val = (c: CollectionCard) => price(c) * c.q, gain = (c: CollectionCard) => val(c) - (c.p ?? 0) * c.q;
    const order = (keys: string[], k: string) => { const i = keys.indexOf(k); return i < 0 ? 99 : i; };
    const number = (c: CollectionCard) => parseInt(c.cn.replace(/^\D+/, ""), 10) || 0;
    const by: Record<Sort, (a: Item, b: Item) => number> = {
      value: (a, b) => val(b) - val(a), paid: (a, b) => (b.p ?? 0) * b.q - (a.p ?? 0) * a.q, gain: (a, b) => gain(b) - gain(a), loss: (a, b) => gain(a) - gain(b),
      name: () => 0, added: (a, b) => b.a.localeCompare(a.a), set: (a, b) => a.sn.localeCompare(b.sn) || number(a) - number(b),
      color: (a, b) => order(Object.keys(COLORS), color(a)) - order(Object.keys(COLORS), color(b)),
      type: (a, b) => order([...CARD_TYPES], type(a)) - order([...CARD_TYPES], type(b)),
      rarity: (a, b) => order(["M", "R", "S", "B", "U", "C"], a.r) - order(["M", "R", "S", "B", "U", "C"], b.r),
    };
    return list.sort((a, b) => by[sort](a, b) || a.n.localeCompare(b.n));
  }, [items, listing, query, filters, sort, rows, found, priceOf]);
  const names = useMemo(() => {
    if (!together) return [];
    const by = new Map<string, Item[]>();
    for (const c of filtered) by.set(c.n, [...(by.get(c.n) ?? []), c]);
    return [...by];
  }, [together, filtered]);
  const sets = useMemo(() => Object.fromEntries([...new Map(items.map(c => [c.s, c.sn]))].sort((a, b) => a[1].localeCompare(b[1]))), [items]);

  const worth = (cards: CollectionCard[], kind = kindOfPrice) => cards.reduce((n, c) => n + (by(kind, c) ?? 0) * c.q, 0);
  const inView: CollectionCard[] = listing ? filtered : items;
  const totals = { cards: countOf(inView), printings: inView.length, paid: paidOf(inView), market: worth(inView, "market") };

  // --- Choosing cards ---
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const chosen = useMemo(() => items.filter(c => picked.has(c.key)), [items, picked]);
  const toggle = (key: string) => setPicked(p => { const n = new Set(p); if (!n.delete(key)) n.add(key); return n; });
  const allPicked = filtered.length > 0 && filtered.every(c => picked.has(c.key));
  const picks = (): CardPick[] => chosen.map(c => ({ from: c.from, key: c.rk, q: c.q }));

  const [dialog, setDialog] = useState<"add" | "move" | "new" | "rename" | "delete" | "import" | "change" | "rates" | null>(null);
  const [copied, setCopied] = useState(false);
  const copy = async (cards: CollectionCard[]) => { try { await navigator.clipboard.writeText(toLines(cards)); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setNotice({ text: "This browser didn't allow copying.", bad: true }); } };
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"binder" | "deck" | "list">("binder");
  const [deleteTo, setDeleteTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; anchor: DOMRect } | null>(null);
  const show = (d: typeof dialog) => { setError(null); setText(d === "rename" ? current?.binder ?? "" : ""); setDeleteTo(""); setNotice(null); setDialog(d); };
  const edited = editing ? items.find(c => c.key === editing) : undefined;

  const move = (to: string, name: string, create: boolean) => {
    const e = change([...(create ? [{ op: "create" as const, id: to, name }] : []), { op: "move", picks: picks().filter(p => p.from !== to), to }], `Moved ${plural(countOf(chosen), "card")} to ${name}`);
    if (!e) { setPicked(new Set()); setDialog(null); }
    return e;
  };
  /** Only ever what the owner selected */
  const forTrade = () => {
    const { ops, name } = tradeOps(picks(), binders!, knownRules());
    if (!ops.length) setPicked(new Set());
    else if (!change(ops, `Moved ${plural(countOf(chosen.filter(c => c.from !== tradeBinder(binders!, knownRules())?.id)), "card")} to ${name}`)) setPicked(new Set());
  };
  const exportCsv = (list: CollectionBinder[], name: string) => {
    const url = URL.createObjectURL(new Blob([Papa.unparse(toManaBoxRows(list))], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: `${name}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  useEffect(() => {
    if (!notice || notice.bad) return;
    const t = setTimeout(() => setNotice(null), 12_000);
    return () => clearTimeout(t);
  }, [notice, setNotice]);

  if (store.loadError && !binders) return (
    <div role="alert" className="space-y-3"><Problem>{store.loadError}</Problem><button type="button" onClick={() => void store.reload()} className={neutralBtn}>Try again</button></div>
  );
  if (!binders) return <p className="flex items-center gap-2 text-paper-600 dark:text-paper-300"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading your collection…</p>;

  const empty = binders.length === 0;
  const groups = [["Binders", binders.filter(b => b.kind !== "deck" && !isList(b))], ["Decks", binders.filter(b => b.kind === "deck")], ["Lists", binders.filter(isList)]] as const;
  const wanted = !!current && isList(current);
  /** Cards waiting to be put away: in this binder, or in any when the binders are shown */
  const sorting = (current ? [current] : open ? [] : binders).find(b => isPile(b) && b.cards.length > 0);
  const have = wanted ? new Set(binders.filter(b => !isList(b)).flatMap(b => b.cards.map(c => c.n))) : null;
  const storeName = stores.rates?.name || "Your store";
  const otherPrices: { kind: PriceKind; label: string; ready: boolean }[] = [
    { kind: "kingdom", label: "Card Kingdom sells for", ready: !!stores.kingdom },
    ...(wanted ? [] : [{ kind: "kingdomPays" as const, label: "Card Kingdom pays", ready: !!stores.kingdom }, ...(stores.rates ? [{ kind: "cash" as const, label: `${storeName}, cash`, ready: priced }, { kind: "credit" as const, label: `${storeName}, credit`, ready: priced }] : [])]),
  ];
  const labelOf = (k: PriceKind) => otherPrices.find(p => p.kind === k)?.label ?? "TCGplayer market";
  const unknown = atMarket ? 0 : countOf(inView.filter(c => priceOf(c) === null));
  const change1 = totals.market - totals.paid;

  return (
    <>
      <OfflineNote store={store} />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 mb-5">
        <div className="min-w-0">
          {open && <button type="button" onClick={() => go(null)} className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> All binders</button>}
          <h1 className="text-3xl font-brand font-bold text-paper-900 dark:text-paper-50 break-words"><span className="washi">{current?.binder ?? (open === "all" ? "Every card" : "Collection")}</span></h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/scan" className={primaryBtn}><ScanLine className="w-4 h-4" aria-hidden /> Scan</Link>
          <button type="button" onClick={() => show("add")} className={neutralBtn}><Plus className="w-4 h-4" aria-hidden /> Add card</button>
          {current ? (
            <>
              {isList(current) && current.cards.length > 0 && <Link href={`${path}/wants?list=${encodeURIComponent(current.id)}`} className={neutralBtn}><BellPlus className="w-4 h-4" aria-hidden /> Watch prices</Link>}
              {isList(current) && current.cards.length > 0 && <Link href={`${path}/order?list=${encodeURIComponent(current.id)}`} className={neutralBtn}><ShoppingCart className="w-4 h-4" aria-hidden /> Order them</Link>}
              {!isList(current) && <Link href={`${path}/value?binder=${encodeURIComponent(current.id)}`} className={neutralBtn}><ChartLine className="w-4 h-4" aria-hidden /> Value</Link>}
              <button type="button" onClick={() => show("rename")} className={neutralBtn}><Pencil className="w-4 h-4" aria-hidden /> Rename</button>
              <button type="button" onClick={() => exportCsv([current], current.binder)} className={neutralBtn}><Download className="w-4 h-4" aria-hidden /> Export</button>
              <button type="button" onClick={() => show("delete")} className={dangerBtn}><Trash2 className="w-4 h-4" aria-hidden /> Delete</button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => show("new")} className={neutralBtn}><FolderPlus className="w-4 h-4" aria-hidden /> New</button>
              <Link href={`${path}/wants`} className={neutralBtn}><Heart className="w-4 h-4" aria-hidden /> Want list</Link>
              <Link href={`${path}/order`} className={neutralBtn}><ShoppingCart className="w-4 h-4" aria-hidden /> Order cards</Link>
              <button type="button" onClick={() => show("import")} className={neutralBtn}><Upload className="w-4 h-4" aria-hidden /> Import</button>
              {!empty && <>
                <button type="button" onClick={() => exportCsv(binders, "collection")} className={neutralBtn}><Download className="w-4 h-4" aria-hidden /> Export</button>
                <Link href={`${path}/value`} className={neutralBtn}><ChartLine className="w-4 h-4" aria-hidden /> Value</Link>
                <Link href={`${path}/sets`} className={neutralBtn}><Layers className="w-4 h-4" aria-hidden /> Sets</Link>
                <Link href={`${path}/trade`} className={neutralBtn}><ArrowLeftRight className="w-4 h-4" aria-hidden /> Trade</Link>
                <Link href={`${path}/sell`} className={neutralBtn}><HandCoins className="w-4 h-4" aria-hidden /> Trade binder</Link>
                <Link href={`${path}/staples`} className={neutralBtn}><Crown className="w-4 h-4" aria-hidden /> Staples</Link>
                <Link href="/decks/build" className={neutralBtn}><Lightbulb className="w-4 h-4" aria-hidden /> What can I build?</Link>
              </>}
            </>
          )}
        </div>
      </div>

      {open && open !== "all" && !current && <p className="mb-6 text-paper-600 dark:text-paper-300">That binder isn&apos;t here anymore.</p>}

      {empty ? (
        <div className="max-w-2xl space-y-3">
          <p className="text-paper-700 dark:text-paper-200">Bring your cards over from ManaBox, or start with a new binder.</p>
          <ManaBoxImporter binders={binders} change={change} onDone={() => {}} />
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-px rounded-xl overflow-hidden border border-paper-200 dark:border-paper-800 bg-paper-200 dark:bg-paper-800 mb-5">
            {(wanted ? [
              ["Costs today", priced ? whole(totals.market) : "Pricing…", ""],
              ["Cards", totals.cards.toLocaleString("en-US"), ""],
              ["Already have", `${new Set(items.filter(c => have!.has(c.n)).map(c => c.n)).size} of ${new Set(items.map(c => c.n)).size}`, ""],
              ["Still to buy", priced ? whole(worth(items.filter(c => !have!.has(c.n)), "market")) : "Pricing…", ""],
            ] as const : [
              ["Worth today", priced ? whole(totals.market) : "Pricing…", ""],
              ["Paid", whole(totals.paid), ""],
              ["Up or down", priced ? signed(change1) : "—", priced ? (change1 >= 0 ? upCls : downCls) : ""],
              ["Cards", totals.cards.toLocaleString("en-US"), ""],
            ] as const).map(([label, value, color]) => (
              <div key={label} className="bg-white dark:bg-paper-900 px-4 py-3">
                <dt className="text-xs font-medium text-paper-600 dark:text-paper-300">{label}</dt>
                <dd className={`text-2xl font-bold tabular-nums ${color}`}>{value}</dd>
              </div>
            ))}
          </dl>

          {!open && api?.appChanges && <AppChanges api={api.appChanges} onUndone={store.reload} />}

          {api?.kingdom && (
            <section aria-label="Other prices" className="mb-5">
              <div className="flex flex-wrap gap-2">
                {otherPrices.map(({ kind: k, label, ready }) => (
                  <button key={k} type="button" aria-pressed={kindOfPrice === k} disabled={!ready} onClick={() => { setPrice(p => (p === k ? "market" : k)); setShown(PAGE); }}
                    className={`flex-1 basis-[calc(50%-0.25rem)] sm:basis-40 px-4 py-2.5 rounded-xl text-left border transition-colors ${kindOfPrice === k ? "border-sakura-600 dark:border-sakura-400 bg-sakura-50 dark:bg-sakura-950" : "border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 enabled:hover:border-sakura-300 dark:enabled:hover:border-sakura-700"}`}>
                    <span className="block text-xs font-medium text-paper-600 dark:text-paper-300">{label}</span>
                    <span className="block text-lg font-bold tabular-nums">{ready ? whole(worth(inView, k)) : stores.failed && k !== "cash" && k !== "credit" ? "—" : "Pricing…"}</span>
                  </button>
                ))}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 text-xs text-paper-600 dark:text-paper-300">
                {/* In place of the hint, so the cards below stay where they are */}
                <p role="status">{progress ? <span className="tabular-nums">Pricing {progress.done.toLocaleString("en-US")} of {plural(progress.total, "printing")}…</span> : atMarket ? "Tap a price to see every card at it." : <>Cards are shown at: {labelOf(kindOfPrice)}.{unknown > 0 && ` ${plural(unknown, "card")} without a price count as $0.`} <button type="button" onClick={() => setPrice("market")} className="py-1.5 font-semibold underline underline-offset-2">Back to market</button></>}</p>
                {!wanted && api.rates && <button type="button" onClick={() => show("rates")} className="py-1.5 font-semibold underline underline-offset-2">{stores.rates ? `Edit ${stores.rates.name || "store"} rates` : `Add what ${stores.saved?.name || "your local store"} pays`}</button>}
                {stores.failed && <button type="button" onClick={stores.again} className="py-1.5 font-semibold underline underline-offset-2">Card Kingdom didn&apos;t answer. Try again</button>}
              </div>
            </section>
          )}

          {progress && !api?.kingdom && (
            <div role="status" className="mb-5 text-xs text-paper-600 dark:text-paper-300 tabular-nums">
              <span className="block h-1.5 mb-1 rounded-full bg-paper-200 dark:bg-paper-800 overflow-hidden"><span className="block h-full bg-sakura-400" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></span>
              Getting today&apos;s prices: {progress.done.toLocaleString("en-US")} of {plural(progress.total, "printing")}
            </div>
          )}
          {incomplete && (
            <p role="status" className="mb-5 text-sm text-amber-800 dark:text-amber-300">
              Scryfall stopped answering before every card was priced, so some prices are old or missing.{" "}
              <button type="button" onClick={() => { setIncomplete(false); setRetry(n => n + 1); }} className="font-semibold underline underline-offset-2">Finish pricing</button>
            </p>
          )}

          {current && current === stapleBinder(binders, undefined) && (
            <Link href={`${path}/staples`} className="flex items-center gap-3 mb-5 px-4 py-3 rounded-2xl border border-sakura-300 dark:border-sakura-700 bg-sakura-50 dark:bg-sakura-950 hover:border-sakura-600 dark:hover:border-sakura-400 transition-colors">
              <Crown className="w-7 h-7 shrink-0 text-sakura-700 dark:text-sakura-300" strokeWidth={1.75} aria-hidden />
              <span className="flex-1 min-w-0"><span className="block font-semibold">Staples you have and are looking for</span><span className="block text-sm text-paper-700 dark:text-paper-200">The most-played Commander cards, checked against every binder</span></span>
              <ChevronRight className="w-5 h-5 shrink-0" aria-hidden />
            </Link>
          )}
          {sorting && (
            <Link href={`${path}/put-away?from=${encodeURIComponent(sorting.id)}`} className="flex items-center gap-3 mb-5 px-4 py-3 rounded-2xl border border-sakura-300 dark:border-sakura-700 bg-sakura-50 dark:bg-sakura-950 hover:border-sakura-600 dark:hover:border-sakura-400 transition-colors">
              <Inbox className="w-7 h-7 shrink-0 text-sakura-700 dark:text-sakura-300" strokeWidth={1.75} aria-hidden />
              <span className="flex-1 min-w-0"><span className="block font-semibold">Put away {plural(countOf(sorting.cards), "card")}</span><span className="block text-sm text-paper-700 dark:text-paper-200">See which binder each one in {sorting.binder} goes in</span></span>
              <ChevronRight className="w-5 h-5 shrink-0" aria-hidden />
            </Link>
          )}

          <div className="flex flex-wrap items-center gap-2 mb-3">
            <label className="relative flex-1 min-w-[14rem]">
              <span className="sr-only">Search cards</span>
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-paper-500" aria-hidden />
              <input type="search" value={query} onChange={e => { setQuery(e.target.value); setShown(PAGE); }} placeholder={current ? `Search ${current.binder}` : "Search every binder: card, set name or code"}
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-paper-200 dark:border-paper-700 bg-white dark:bg-paper-900 text-paper-900 dark:text-paper-100 placeholder:text-paper-500 dark:placeholder:text-paper-400" />
            </label>
            <button type="button" aria-expanded={showFilters} onClick={() => setShowFilters(v => !v)} className={neutralBtn}>
              <SlidersHorizontal className="w-4 h-4" aria-hidden /> Filters{filterCount > 0 ? ` (${filterCount})` : ""}
            </button>
            {listing && (
              <select aria-label="Sort by" value={sort} onChange={e => { setSort(e.target.value as Sort); setShown(PAGE); }} className={selectCls}>
                {Object.entries(SORTS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </select>
            )}
          </div>
          {showFilters && (
            <div className="flex flex-wrap items-center gap-2 mb-4">
              {([["color", "Any color", COLORS], ["type", "Any type", Object.fromEntries([...CARD_TYPES, "Other"].map(t => [t, t]))], ["rarity", "Any rarity", RARITIES], ["finish", "Any finish", { foil: "Foil", normal: "Not foil" }],
                ["set", "Any set", sets], ["condition", "Any condition", Object.fromEntries(CONDITIONS.map(c => [c, CONDITION_LABEL[c]]))], ["language", "Any language", LANGUAGES], ["mark", "Any mark", MARKS]] as const).map(([k, any, options]) => (
                <select key={k} aria-label={any.replace("Any ", "")} value={filters[k]} onChange={e => setFilter({ [k]: e.target.value })} className={`${selectCls} max-w-44`}>
                  <option value="">{any}</option>
                  {Object.entries(options).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </select>
              ))}
              {([["over", "$ or more"], ["under", "Under $"]] as const).map(([k, label]) => (
                <input key={k} type="number" inputMode="decimal" min={0} step="any" aria-label={k === "over" ? "Worth at least, in dollars" : "Worth less than, in dollars"} placeholder={label} value={filters[k]} onChange={e => setFilter({ [k]: e.target.value })} className={`${selectCls} w-28 placeholder:text-paper-500`} />
              ))}
              {filterCount > 0 && <button type="button" onClick={() => { setFilter(NO_FILTERS); setFound(null); setAskError(null); }} className={quietBtn}>Clear</button>}
              <form className="basis-full flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); void ask(String(new FormData(e.currentTarget).get("ask") ?? "")); }}>
                <div className="flex-1 min-w-56 max-w-xl">
                  <label className={labelCls} htmlFor="ask">Scryfall search: rules text, mana value, legality</label>
                  <input id="ask" name="ask" type="search" key={found ? "on" : "off"} defaultValue={found?.q ?? ""} placeholder="o:draw mv<=2 legal:commander" autoCapitalize="none" className={inputCls} />
                </div>
                <button type="submit" disabled={asking} className={neutralBtn}>{asking && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Find</button>
                {askError && <div className="basis-full"><Problem>{askError}</Problem></div>}
              </form>
            </div>
          )}

          {!listing ? (
            <div className="space-y-8 mt-5">
              {groups.map(([title, list]) => list.length > 0 && (
                <section key={title}>
                  <div className="flex items-baseline justify-between gap-3 mb-3">
                    <h2 className="text-lg font-semibold">{title}</h2>
                    {title === "Binders" && <button type="button" onClick={() => go("all")} className="py-1 text-sm font-semibold text-sakura-700 dark:text-sakura-300 hover:underline underline-offset-2">See every card</button>}
                  </div>
                  <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {list.map(b => <BinderTile key={b.id} binder={b} price={priced ? priceOf : null} gain={atMarket} onOpen={() => go(b.id)} />)}
                  </ul>
                </section>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-10 text-center text-paper-600 dark:text-paper-300">{items.length === 0 ? "This binder is empty. Add a card, or move some here from another binder." : "No cards match."}</p>
          ) : (
            <div className="bg-white dark:bg-paper-900 rounded-2xl border border-paper-200 dark:border-paper-800 shadow-sm overflow-hidden">
              <div className="flex items-center justify-between gap-3 pl-1 pr-4 border-b border-paper-100 dark:border-paper-800 text-sm">
                <label className="flex items-center cursor-pointer">
                  <span className="p-3"><input type="checkbox" className="block w-5 h-5" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(filtered.map(c => c.key)))} /></span>
                  {allPicked ? "All selected" : `Select all ${filtered.length.toLocaleString("en-US")}`}
                </label>
                <button type="button" aria-pressed={together} onClick={() => { setTogether(v => !v); setShown(PAGE); }} className={quietBtn}>{together ? "Show each printing" : "Group printings"}</button>
              </div>
              <ul className="divide-y divide-paper-100 dark:divide-paper-800">
                {together ? names.slice(0, shown).map(([n, list]) => {
                  const all = list.every(c => picked.has(c.key));
                  return (
                    <li key={n} className="flex items-center pl-1">
                      <label className="p-3 cursor-pointer"><input type="checkbox" className="block w-5 h-5" checked={all} onChange={() => setPicked(p => { const s = new Set(p); for (const c of list) if (all) s.delete(c.key); else s.add(c.key); return s; })} aria-label={`Select every ${n}`} /></label>
                      <button type="button" onClick={() => { setTogether(false); setQuery(n); }} className="group flex-1 min-w-0 flex items-center gap-3 py-2 pr-4 text-left">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={cardImage(list[0].id, "small")} alt="" loading="lazy" className="w-10 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
                        <span className="flex-1 min-w-0">
                          <span className="block font-medium truncate group-hover:text-sakura-700 dark:group-hover:text-sakura-300">{countOf(list) > 1 && <span className="tabular-nums">{countOf(list)}× </span>}{n}</span>
                          <span className="block text-xs text-paper-600 dark:text-paper-300 truncate">{[...new Set(list.map(c => c.s.toUpperCase()))].join(", ")}</span>
                        </span>
                        <span className="shrink-0 tabular-nums text-sm font-semibold">{formatPrice(worth(list))}</span>
                      </button>
                    </li>
                  );
                }) : filtered.slice(0, shown).map(c => {
                  const now = priceOf(c), up = atMarket && now !== null && c.p !== undefined ? (now - c.p) * c.q : null;
                  return (
                    <li key={c.key} className={`flex items-center pl-1 ${picked.has(c.key) ? "bg-sakura-50 dark:bg-sakura-950/40" : ""}`}>
                      <label className="p-3 cursor-pointer"><input type="checkbox" className="block w-5 h-5" checked={picked.has(c.key)} onChange={() => toggle(c.key)} aria-label={`Select ${c.n}`} /></label>
                      <button type="button" onClick={() => { setPreview(null); setNotice(null); setEditing(c.key); }} className="group flex-1 min-w-0 flex items-center gap-3 py-2 pr-4 text-left">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={cardImage(c.id, "small")} alt="" loading="lazy" className="w-10 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800"
                          onMouseEnter={e => { if (window.matchMedia("(hover: hover)").matches) setPreview({ id: c.id, anchor: e.currentTarget.getBoundingClientRect() }); }} onMouseLeave={() => setPreview(null)} />
                        <span className="flex-1 min-w-0">
                          <span className="block font-medium truncate group-hover:text-sakura-700 dark:group-hover:text-sakura-300">{c.q > 1 && <span className="tabular-nums">{c.q}× </span>}{c.n}</span>
                          <span className="block text-xs text-paper-600 dark:text-paper-300 truncate">
                            {c.f && <span className="mr-1.5 font-semibold text-sakura-700 dark:text-sakura-300">{c.f === "etched" ? "Etched" : "Foil"}</span>}
                            {c.s.toUpperCase()} #{c.cn}{aboutCopy(c) && `, ${aboutCopy(c)}`}{wanted && have!.has(c.n) && ", already in your collection"}{!current && <>, in {c.binder}</>}
                          </span>
                        </span>
                        <span className="shrink-0 text-right tabular-nums text-sm">
                          <span className="block font-semibold">{now !== null ? formatPrice(now * c.q) : "—"}</span>
                          {up !== null && Math.abs(up) >= 0.01 && <span className={`block text-xs ${up > 0 ? upCls : downCls}`}>{signed(up, formatPrice)}</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {(together ? names : filtered).length > shown && (
                <div className="p-2 border-t border-paper-100 dark:border-paper-800 text-center">
                  <button type="button" onClick={() => setShown(n => n + PAGE * 2)} className="p-2 text-sm font-semibold text-sakura-700 dark:text-sakura-300 hover:underline underline-offset-2">Show more ({((together ? names : filtered).length - shown).toLocaleString("en-US")} left)</button>
                </div>
              )}
            </div>
          )}
          <p className="mt-4 text-xs text-paper-600 dark:text-paper-300">
            Worth is the TCGplayer market price of each exact printing and finish, from Scryfall, refreshed daily. Condition and language aren&apos;t taken into account, and proxies count as $0.
            {api?.kingdom && <> <a href="https://www.cardkingdom.com" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Card Kingdom</a>&apos;s prices are for near mint cards, refreshed twice a day; what it pays is cash, and $0 for cards it isn&apos;t buying.</>}
            {stores.rates && <> {storeName}&apos;s offers are worked out from the rates you filled in, so the counter may say otherwise.</>}
          </p>
        </>
      )}
      {/* With an empty collection too: that may be the slip to take back */}
      {!open && api?.backups && <div className="mt-4"><Backups api={api.backups} onBack={store.reload} /></div>}

      {/* Selected cards, and what just happened */}
      {(chosen.length > 0 || notice || saving) && (
        <div className="sticky bottom-3 z-40 mt-6 space-y-2">
          <StoreNotice store={store} />
          {chosen.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl shadow-lg border border-paper-200 dark:border-paper-700 bg-white dark:bg-paper-900">
              <p className="text-sm tabular-nums"><span className="font-semibold">{plural(countOf(chosen), "card")}</span>{priced && `, ${formatPrice(worth(chosen))}`}</p>
              <div className="flex flex-wrap gap-1">
                <button type="button" onClick={() => setPicked(new Set())} className={quietBtn}>Clear</button>
                <button type="button" onClick={() => { if (!change([{ op: "remove", picks: picks() }], `Removed ${plural(countOf(chosen), "card")}`)) setPicked(new Set()); }} className={dangerBtn}>Remove</button>
                <button type="button" onClick={() => void copy(chosen)} className={quietBtn}><Copy className="w-4 h-4" aria-hidden /> {copied ? "Copied" : "Copy"}</button>
                <button type="button" onClick={() => show("change")} className={quietBtn}><Pencil className="w-4 h-4" aria-hidden /> Edit</button>
                {!(current && (isList(current) || current.id === tradeBinder(binders, knownRules())?.id)) && <button type="button" onClick={forTrade} className={quietBtn}><HandCoins className="w-4 h-4" aria-hidden /> Trade</button>}
                <button type="button" onClick={() => show("move")} className={primaryBtn}><FolderInput className="w-4 h-4" aria-hidden /> Move</button>
              </div>
            </div>
          )}
        </div>
      )}

      {dialog === "add" && <AddCardDialog binders={binders} binderId={current?.id} change={change} onClose={() => setDialog(null)} />}
      {dialog === "rates" && <StoreRatesDialog rates={stores.saved} onSave={stores.saveRates} onClose={() => setDialog(null)} />}
      {dialog === "change" && <BulkDialog title={`Edit ${plural(countOf(chosen), "card")}`} onClose={() => setDialog(null)} onSave={set => {
        const e = change([{ op: "change", picks: picks(), set }], `Changed ${plural(countOf(chosen), "card")}`);
        if (!e) { setPicked(new Set()); setDialog(null); }
        return e;
      }} />}
      {dialog === "move" && (
        <Dialog title={`Move ${plural(countOf(chosen), "card")} to`} onClose={() => setDialog(null)}>
          <BinderPicker cards={chosen} binders={binders.filter(b => b.id !== current?.id)} onPick={id => move(id, binders.find(b => b.id === id)!.binder, false)} onNew={name => move(newBinderId(name, binders.map(b => b.id)), name.trim(), true)} />
        </Dialog>
      )}
      {(dialog === "new" || dialog === "rename") && (
        <Dialog title={dialog === "new" ? "New" : `Rename ${current?.binder ?? ""}`} onClose={() => setDialog(null)}>
          <form className="space-y-4" onSubmit={e => {
            e.preventDefault();
            const making = dialog !== "rename", id = making ? newBinderId(text, binders.map(b => b.id)) : current!.id;
            const problem = making ? change([{ op: "create", id, name: text, kind }], `Made ${text.trim()}`) : change([{ op: "rename", id, name: text }], `Renamed to ${text.trim()}`);
            setError(problem);
            if (!problem) { setDialog(null); if (making) go(id); }
          }}>
            {dialog === "new" && (
              <fieldset className="space-y-1">
                <legend className="sr-only">What to make</legend>
                {([["binder", "Binder", "cards you own"], ["deck", "Deck", "cards you own, sleeved up together"], ["list", "List", "cards you want; not counted in what your collection is worth"]] as const).map(([v, label, what]) => (
                  <label key={v} className="flex items-start gap-3 py-1.5 cursor-pointer"><input type="radio" name="kind" className="w-5 h-5 mt-0.5 shrink-0" checked={kind === v} onChange={() => setKind(v)} /><span><span className="font-medium">{label}</span>: <span className="text-paper-600 dark:text-paper-300">{what}</span></span></label>
                ))}
              </fieldset>
            )}
            <div><label className={labelCls} htmlFor="binder-name">Name</label><input id="binder-name" autoFocus value={text} onChange={e => setText(e.target.value)} maxLength={80} className={inputCls} /></div>
            {error && <Problem>{error}</Problem>}
            <button type="submit" disabled={!text.trim()} className={primaryBtn}>{dialog === "rename" ? "Rename" : "Create"}</button>
          </form>
        </Dialog>
      )}
      {dialog === "delete" && current && (
        <Dialog title={`Delete ${current.binder}?`} onClose={() => setDialog(null)}>
          <div className="space-y-4">
            {current.cards.length > 0 && (
              <BinderField label={`Its ${plural(countOf(current.cards), "card")}`} title="Where do its cards go?" placeholder="Choose what happens to them" binders={binders.filter(b => b.id !== current.id)} cards={current.cards} value={deleteTo} onPick={setDeleteTo}
                extra={[{ value: "*", label: "Remove them from the collection too" }]} />
            )}
            {error && <Problem>{error}</Problem>}
            <button type="button" disabled={current.cards.length > 0 && !deleteTo} className={primaryBtn} onClick={() => {
              const to = deleteTo && deleteTo !== "*" ? deleteTo : null;
              const problem = change([{ op: "delete", id: current.id, moveTo: to }], `Deleted ${current.binder}`);
              if (problem) setError(problem); else { setDialog(null); go(null); }
            }}>{deleteTo && deleteTo !== "*" ? "Move cards and delete" : "Delete binder"}</button>
          </div>
        </Dialog>
      )}
      {dialog === "import" && <Dialog title="Import" onClose={() => setDialog(null)}><ManaBoxImporter binders={binders} change={change} onDone={() => setDialog(null)} /><PasteList binders={binders} change={change} onDone={() => setDialog(null)} /></Dialog>}
      {edited && <CardDialog key={edited.key} card={binders.find(b => b.id === edited.from)!.cards.find(c => rowKey(c) === edited.rk)!} binder={binders.find(b => b.id === edited.from)!} binders={binders} price={by("market", edited)} others={otherPrices.map(p => ({ label: p.label, price: by(p.kind, edited) }))} change={change} onClose={() => setEditing(null)} />}
      {preview && (
        <FloatingPreview anchor={preview.anchor} maxWidth={280} interactive={false} side="right">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cardImage(preview.id, "large")} alt="" className="w-full rounded-[4.5%/3.2%] shadow-2xl ring-1 ring-black/10" />
        </FloatingPreview>
      )}
    </>
  );
}

/** A binder in the list: its most valuable card, how many cards, and what they're worth. */
function BinderTile({ binder: b, price: priceOf, gain, onOpen }: { binder: CollectionBinder; price: ((c: CollectionCard) => number | null) | null; gain: boolean; onOpen: () => void }) {
  let market = 0, top: { id: string; price: number } | null = null;
  for (const c of b.cards) {
    const price = priceOf?.(c) ?? 0;
    market += price * c.q;
    if (!top || price > top.price) top = { id: c.id, price };
  }
  const paid = paidOf(b.cards);
  return (
    <li>
      <button type="button" onClick={onOpen} className="group w-full h-full flex items-center gap-4 p-3 rounded-2xl text-left border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 hover:border-sakura-300 dark:hover:border-sakura-700 transition-colors">
        {top ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cardImage(top.id, "small")} alt="" loading="lazy" className="w-14 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
        ) : <span className="w-14 shrink-0 aspect-[488/680] rounded-md border border-dashed border-paper-300 dark:border-paper-700" />}
        <span className="min-w-0 flex-1">
          <span className="block font-semibold break-words group-hover:text-sakura-700 dark:group-hover:text-sakura-300">{b.binder}</span>
          <span className="block text-sm text-paper-600 dark:text-paper-300 tabular-nums">{plural(countOf(b.cards), "card")}</span>
        </span>
        {priceOf && (
          <span className="shrink-0 text-right tabular-nums">
            <span className="block text-lg font-bold">{whole(market)}</span>
            {gain && paid > 0 && !isList(b) && <span className={`block text-xs ${market >= paid ? upCls : downCls}`}>{signed(market - paid)}</span>}
          </span>
        )}
      </button>
    </li>
  );
}
