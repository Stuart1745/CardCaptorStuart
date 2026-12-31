"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ExternalLink, ListPlus, Loader2, Plus, ShoppingCart } from "lucide-react";
import { formatPrice } from "@/lib/cardPrices";
import { countOf, isList } from "@/lib/collection";
import { onTheWay, worstSays, type Order } from "@/lib/shopping";
import type { Shop } from "@/lib/storeStock";
import { MAX_WANTS, atTarget, byCloseness, priced, printsOf, sameWhich, utcDay, whichSays, type Want, type WantPrint } from "@/lib/wants";
import { neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { AddCardDialog } from "../collection/CardDialogs";
import { toPrinting } from "../collection/PrintingPicker";
import { StoreNotice } from "../collection/StoreNotice";
import { Problem, cardImage, plural, whole } from "../collection/ui";
import { longDate } from "../collection/ValueChart";
import { useCollection, type CollectionApi } from "../collection/useCollection";
import { AlertsPanel } from "./AlertsPanel";
import { FromListDialog } from "./FromListDialog";
import { ShopPanel } from "./ShopPanel";
import { WantDialog, finishName, search } from "./WantDialog";
import type { WantsApi } from "./useWantsApi";

const soft = "text-paper-600 dark:text-paper-300";
type Open = { kind: "add" } | { kind: "list" } | { kind: "edit"; want: Want } | { kind: "got"; want: Want; print: WantPrint; f?: "foil" | "etched" };

/** Cards to buy, what they cost today, and the price to wait for. */
export function WantsView({ api, cards, orders }: { api: WantsApi; cards: CollectionApi; /** What was ordered */ orders?: () => Promise<Order[]> }) {
  const store = useCollection(cards), { binders, change } = store, from = useSearchParams().get("list");
  const [wants, setWants] = useState<Want[] | null>(null), [error, setError] = useState<string | null>(null), [open, setOpen] = useState<Open | null>(null);
  const [shop, setShop] = useState<Shop | null>();
  const [said, setSaid] = useState<{ text: string; back?: Want } | null>(null), [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { return await api.load(); } catch { setError("Your want list couldn't be loaded. Check your connection and try again."); return null; }
  }, [api]);
  useEffect(() => {
    let gone = false;
    void (async () => {
      const l = await load();
      if (gone || !l) return;
      setWants(l);
      // Priced every morning on the server. Only what that missed is asked for here.
      const day = utcDay(), yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), old = l.filter(w => !w.on || w.on < yesterday);
      if (!old.length) return;
      const prints = await printsOf(old.map(w => w.o), search).catch(() => null);
      // Shown, not saved: the alert for them is still to come
      if (prints && !gone) setWants(now => now && now.map(w => (old.includes(w) && prints.has(w.o) ? { ...priced(w, prints.get(w.o)!, day).want, hit: w.hit } : w)));
    })();
    return () => { gone = true; };
  }, [load]);
  useEffect(() => {
    let gone = false;
    // Without it the list still works, so a failure isn't worth a message
    api.shop.load().then(s => { if (!gone) setShop(s); }, () => {});
    return () => { gone = true; };
  }, [api]);
  const [coming, setComing] = useState<ReadonlyMap<string, number>>(new Map());
  useEffect(() => {
    let gone = false;
    void orders?.().then(l => { if (!gone) setComing(onTheWay(l).want); }, () => {});
    return () => { gone = true; };
  }, [orders]);
  // Opened from a list in the collection: straight to adding it
  const lists = binders?.filter(isList) ?? [], fromList = from && lists.some(l => l.id === from) ? from : null;
  const [asked, setAsked] = useState(false);
  if (fromList && wants && !asked) { setAsked(true); setOpen({ kind: "list" }); }
  const close = () => { setOpen(null); if (from) window.history.replaceState(null, "", window.location.pathname); };

  const owned = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of binders ?? []) if (!isList(b)) for (const c of b.cards) m.set(c.n, (m.get(c.n) ?? 0) + (c.proxy ? 0 : c.q));
    return m;
  }, [binders]);
  const sorted = useMemo(() => [...(wants ?? [])].sort(byCloseness), [wants]);
  const cost = (l: Want[]) => l.reduce((n, w) => n + (w.now?.usd ?? 0) * w.q, 0), [seen] = useState(() => Date.now());
  /** In stock at the store that is watched, as of the last three days */
  const shelved = (w: Want) => !!shop && w.shop?.usd !== undefined && seen - Date.parse(w.shop.at) < 3 * 86_400_000;
  const inShop = sorted.filter(shelved), there = sorted.filter(w => atTarget(w) && !shelved(w)), rest = sorted.filter(w => !atTarget(w) && !shelved(w)), met = sorted.filter(atTarget).length;
  const checked = sorted.reduce((d, w) => (w.on && w.on > d ? w.on : d), "");

  const lookedAt = sorted.reduce((d, w) => (w.shop && w.shop.at > d ? w.shop.at : d), "");

  const put = (l: Want[]) => setWants(now => [...(now ?? []).filter(w => !l.some(x => x.id === w.id)), ...l]);
  const save = async (l: Want[], text: string): Promise<string | null> => {
    try { await api.save(l); } catch { return "That couldn't be saved. Check your connection and try again."; }
    put(l); setSaid({ text }); setProblem(null); close();
    return null;
  };
  const saveOne = async (w: Want) => {
    const twin = wants!.find(x => x.id !== w.id && x.o === w.o && sameWhich(x, w) && x.f === w.f);
    if (twin) return `${w.n} is on your want list already. Change that one instead.`;
    const isNew = !wants!.some(x => x.id === w.id);
    if (isNew && wants!.length >= MAX_WANTS) return `The want list holds ${MAX_WANTS} cards. Take some off first.`;
    return save([w], isNew ? `Added ${w.n}.` : `Changed ${w.n}.`);
  };
  const remove = async (w: Want, text = `Took ${w.n} off your want list.`) => {
    try { await api.remove(w.id); } catch { setProblem(`${w.n} couldn't be taken off your want list. Try again.`); return close(); }
    setWants(now => (now ?? []).filter(x => x.id !== w.id)); setSaid({ text, back: w }); setProblem(null); close();
  };
  const got = (w: Want, q: number) => (q >= w.q ? void remove(w) : void save([{ ...w, q: w.q - q }], `${plural(w.q - q, "copy", "copies")} of ${w.n} still to get.`).then(e => { if (e) { setProblem(e); close(); } }));

  const row = (w: Want) => {
    const have = owned.get(w.n) ?? 0, f = w.f === "foil" ? "foil only" : w.f === "normal" ? "normal only" : "";
    return (
      <li key={w.id}>
        <button type="button" onClick={() => { setSaid(null); setOpen({ kind: "edit", want: w }); }} className="group w-full flex items-center gap-3 px-3 sm:px-4 py-2.5 text-left">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cardImage(w.only?.id ?? w.now?.id ?? w.img, "small")} alt="" loading="lazy" className="w-12 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
          <span className="flex-1 min-w-0">
            <span className="block font-medium break-words group-hover:text-sakura-700 dark:group-hover:text-sakura-300">{w.q > 1 && <span className="tabular-nums">{w.q}× </span>}{w.n}</span>
            <span className={`block text-xs ${soft}`}>
              {[w.only ? whichSays(w) : w.some || w.not ? `${whichSays(w)}${w.now ? `. Cheapest: ${w.now.sn}` : ""}`.replace(/^./, x => x.toUpperCase()) : w.now ? `Cheapest: ${w.now.sn}` : "Any printing", f || (w.now?.f && finishName(w.now.f)), w.c && worstSays(w.c), coming.has(w.id) && `${coming.get(w.id)}\u00a0on\u00a0the\u00a0way`, have > 0 && `you\u00a0own\u00a0${have}`].filter(Boolean).join(", ")}
            </span>
          </span>
          <span className="shrink-0 text-right tabular-nums">
            <span className="block font-semibold">{w.now ? formatPrice(w.now.usd) : "—"}</span>
            <span className={`block text-xs ${soft}`}>{w.target === undefined ? "No alert" : `Your price ${formatPrice(w.target)}`}</span>
          </span>
        </button>
        {shelved(w) && (
          <a href={w.shop!.u} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 -mt-1 pl-[4.5rem] sm:pl-[4.75rem] pr-3 pb-2.5 pt-1 text-sm font-medium text-sakura-700 dark:text-sakura-300 hover:underline underline-offset-2">
            <span className="min-w-0"><span className="tabular-nums">{formatPrice(w.shop!.usd!)}</span> at {shop!.name} <span className={`font-normal ${soft}`}>({w.shop!.t})</span></span> <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden />
          </a>
        )}
      </li>
    );
  };
  const section = (title: string, l: Want[]) => l.length > 0 && (
    <section className="mb-8">
      <h2 className="text-lg font-semibold mb-2">{title}</h2>
      <ul className="bg-white dark:bg-paper-900 rounded-2xl border border-paper-200 dark:border-paper-800 divide-y divide-paper-100 dark:divide-paper-800 overflow-hidden">{l.map(row)}</ul>
    </section>
  );

  return (
    <>
      <Link href="/collection" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Collection</Link>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h1 className="text-3xl font-brand font-bold"><span className="washi">Want list</span></h1>
        {wants && (
          <div className="flex flex-wrap gap-2">
            {lists.some(l => l.cards.length > 0) && <button type="button" onClick={() => setOpen({ kind: "list" })} className={neutralBtn}><ListPlus className="w-4 h-4" aria-hidden /> Add from a list</button>}
            {wants.length > 0 && <Link href="/collection/order?wants" className={neutralBtn}><ShoppingCart className="w-4 h-4" aria-hidden /> Order cards</Link>}
            <button type="button" onClick={() => { setSaid(null); setOpen({ kind: "add" }); }} className={primaryBtn}><Plus className="w-4 h-4" aria-hidden /> Add a card</button>
          </div>
        )}
      </div>
      <AlertsPanel api={api.devices} />
      {shop !== undefined && wants && <ShopPanel api={api.shop} shop={shop} onShop={setShop} inStock={inShop.length} checked={shop ? lookedAt : ""} onChecked={async () => { const l = await load(); if (l) setWants(l); }} />}
      {error && <div className="space-y-3"><Problem>{error}</Problem><button type="button" onClick={() => void load().then(l => l && setWants(l))} className={neutralBtn}>Try again</button></div>}
      {!wants && !error && <p role="status" className={`flex items-center gap-2 ${soft}`}><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading your want list…</p>}
      {problem && <div className="mb-5"><Problem>{problem}</Problem></div>}
      {said && <p role="status" className="mb-5 flex flex-wrap items-center gap-3">{said.text} {said.back && <button type="button" onClick={() => void save([said.back!], `${said.back!.n} is back on your want list.`).then(e => { if (e) setProblem(e); })} className={neutralBtn}>Undo</button>}</p>}
      {wants?.length === 0 && <p className="max-w-prose">Nothing here yet. Add a card you want and the price you&apos;d pay for it. Its price is checked every morning, and you get an alert when it&apos;s low enough.</p>}
      {wants && wants.length > 0 && (
        <>
          <p className="mb-5 tabular-nums">{plural(countOf(wants), "card")} for {whole(cost(wants))} at today&apos;s cheapest prices{met > 0 && `, ${met} at your price`}.</p>
          {shop && section(`In stock at ${shop.name}`, inShop)}
          {section("At your price", there)}
          {section(there.length || inShop.length ? "Still waiting" : "Waiting", rest)}
          <p className={`text-xs max-w-prose ${soft}`}>
            Prices are TCGplayer&apos;s market price from Scryfall{checked && `, last checked ${longDate(checked)}`}: what copies have been selling for, so a listing can be a little more or less. &ldquo;Any printing&rdquo; leaves out cards that can&apos;t be played, like World Championship decks, and other languages.
          </p>
        </>
      )}
      {(store.notice || store.saving) && <div className="sticky bottom-3 z-40 mt-6"><StoreNotice store={store} /></div>}

      {open?.kind === "add" && <WantDialog onSave={saveOne} onClose={close} />}
      {open?.kind === "edit" && <WantDialog key={open.want.id} was={open.want} onSave={saveOne} onRemove={() => void remove(open.want)} onGot={binders ? (print, f) => setOpen({ kind: "got", want: open.want, print, f }) : undefined} onClose={close} />}
      {open?.kind === "list" && binders && <FromListDialog binders={binders} start={fromList} wants={wants ?? []} onAdd={save} onClose={close} />}
      {open?.kind === "got" && binders && <AddCardDialog binders={binders.filter(b => !isList(b))} change={change} start={{ printing: toPrinting(open.print), q: open.want.q, f: open.f }} onAdded={q => got(open.want, q)} onClose={close} />}
    </>
  );
}
