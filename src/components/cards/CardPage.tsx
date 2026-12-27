"use client";

import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import { ArrowLeft, Check, ExternalLink, Heart, Loader2, Plus, RotateCw } from "lucide-react";
import { formatPrice, scryfallGet } from "@/lib/cardPrices";
import { copiesOf, facesOf, legalityOf, picturesOf, runs, type Card, type Legality } from "@/lib/cardSearch";
import { db } from "@/lib/firebase";
import type { Deck } from "@/lib/decks";
import { gameChangerCategory } from "@/lib/gameChangers";
import { MAX_WANTS, oracleOf, printsOf, type Want, type WantPrint } from "@/lib/wants";
import { neutralBtn, primaryBtn } from "../formStyles";
import { AddCardDialog } from "../collection/CardDialogs";
import { toPrinting } from "../collection/PrintingPicker";
import { StoreNotice } from "../collection/StoreNotice";
import { Problem, aboutCopy, cardImage, plural } from "../collection/ui";
import { WantDialog, finishName, search } from "../wants/WantDialog";
import { useWantsApi } from "../wants/useWantsApi";
import { Symbols } from "./Symbols";
import { useOwner } from "./useOwner";

const soft = "text-paper-600 dark:text-paper-300", link = "font-medium text-sakura-700 dark:text-sakura-300 hover:underline underline-offset-2";
const LEGAL: Record<Legality, [string, string]> = {
  legal: ["Legal", "text-emerald-700 dark:text-emerald-400"], banned: ["Banned", "text-rose-700 dark:text-rose-400"],
  restricted: ["One copy", "text-amber-800 dark:text-amber-300"], not_legal: ["Not legal", soft],
};
/** Printings drawn before "show all" */
const FEW = 12;

// Kept while the site is open: going from one printing to the next asks for these once
const prints = new Map<string, Promise<WantPrint[]>>();
let decks: Promise<Deck[]> | null = null;
const allPrints = (oracle: string) => {
  let p = prints.get(oracle);
  if (!p) { p = printsOf([oracle], search).then(m => m.get(oracle) ?? []); prints.set(oracle, p); p.catch(() => prints.delete(oracle)); }
  return p;
};
const allDecks = () => {
  if (!decks) { decks = db ? getDocs(collection(db, "decks")).then(s => s.docs.map(d => ({ ...d.data(), id: d.id }) as Deck)) : Promise.resolve([]); decks.catch(() => { decks = null; }); }
  return decks;
};

/** Load once for the page. `failed` when it couldn't be. */
function useLoaded<T>(get: (() => Promise<T>) | null, key: string): T | "failed" | null {
  const [v, setV] = useState<{ key: string; got: T | "failed" } | null>(null);
  const on = !!get;
  useEffect(() => {
    if (!get) return;
    let gone = false;
    get().then(got => { if (!gone) setV({ key, got }); }, () => { if (!gone) setV({ key, got: "failed" }); });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names what `get` loads
  }, [key, on]);
  return v?.key === key ? v.got : null;
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mt-8"><h2 className="text-xl font-brand font-bold mb-3">{title}</h2>{children}</section>
);

/** Everything about one card, from one of its printings. */
export function CardPage({ id, given }: { id: string; given?: Card }) {
  const asked = useLoaded(given ? null : () => scryfallGet<Card>(`/cards/${id}`).then(c => c ?? Promise.reject(new Error("no such card"))), id), card = given ?? asked;
  if (!card || card === "failed") return (
    <>
      <BackLink />
      <div className="mt-6">{card === "failed" ? <Problem>Scryfall didn&apos;t answer. Reload the page to try again.</Problem> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Getting the card…</p>}</div>
    </>
  );
  return <Loaded card={card} />;
}

const BackLink = () => <Link href="/cards" className="inline-flex items-center gap-1.5 py-1 text-sm font-medium hover:underline underline-offset-2"><ArrowLeft className="w-4 h-4" aria-hidden /> All cards</Link>;

function Loaded({ card }: { card: Card }) {
  const { mine, store } = useOwner(), wantsApi = useWantsApi(), oracle = oracleOf(card), { binders, change } = store;
  const list = useLoaded(() => allPrints(oracle), oracle), rulings = useLoaded(() => scryfallGet<{ data: { published_at: string; comment: string }[] }>(`/cards/${card.id}/rulings`), card.id), hub = useLoaded(allDecks, "decks");
  const [wants, setWants] = useState<Want[] | null>(null), [open, setOpen] = useState<"add" | "want" | null>(null);
  const [back, setBack] = useState(false), [all, setAll] = useState(false), [order, setOrder] = useState<"new" | "cheap">("new");
  useEffect(() => {
    if (!wantsApi) return;
    let gone = false;
    wantsApi.load().then(w => { if (!gone) setWants(w); }, () => {});
    return () => { gone = true; };
  }, [wantsApi]);

  const pictures = picturesOf(card), faces = facesOf(card), legal = legalityOf(card), changer = gameChangerCategory(card.name);
  const copies = useMemo(() => (binders ? copiesOf(binders, card.name, card.id) : null), [binders, card]);
  const owned = (copies ?? []).filter(c => !c.card.proxy).reduce((n, c) => n + c.card.q, 0);
  const have = useMemo(() => { const m = new Map<string, number>(); for (const c of copies ?? []) if (!c.card.proxy) m.set(c.card.id, (m.get(c.card.id) ?? 0) + c.card.q); return m; }, [copies]);
  const wanted = wants?.find(w => w.o === oracle), inDecks = Array.isArray(hub) ? hub.filter(d => runs(d, card.name)).sort((a, b) => a.name.localeCompare(b.name)) : [];
  const prices = ([["Normal", card.prices.usd, card.tcgplayer_id], ["Foil", card.prices.usd_foil, card.tcgplayer_id], ["Etched foil", card.prices.usd_etched, card.tcgplayer_etched_id ?? card.tcgplayer_id]] as const).flatMap(([n, p, t]) => (p ? [{ n, p: parseFloat(p), t }] : []));
  const least = (p: WantPrint) => Math.min(...[p.prices.usd, p.prices.usd_foil, p.prices.usd_etched].flatMap(x => (x ? [parseFloat(x)] : [])), Infinity);
  const sorted = Array.isArray(list) ? (order === "cheap" ? [...list].sort((a, b) => least(a) - least(b)) : list) : [], printing = toPrinting({ ...card, card_faces: undefined });
  const tokens = [...new Map((card.all_parts ?? []).filter(p => p.component === "token" || p.component.startsWith("meld")).filter(p => p.id !== card.id).map(p => [p.name, p])).values()];

  return (
    <>
      <BackLink />
      <div className="mt-4 md:grid md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] md:gap-10">
        <div className="max-w-64 mx-auto md:max-w-none md:mx-0 w-full">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pictures[back ? 1 : 0] ?? cardImage(card.id, "large")} alt={faces[back ? 1 : 0]?.name ?? card.name} className="w-full aspect-[488/680] rounded-[4.5%/3.2%] shadow-md bg-paper-200 dark:bg-paper-800" />
          {pictures.length > 1 && <div className="mt-3 flex justify-center"><button type="button" onClick={() => setBack(v => !v)} className={neutralBtn}><RotateCw className="w-4 h-4" aria-hidden /> {back ? "See the front" : "See the back"}</button></div>}
          <p className={`mt-3 text-center text-sm ${soft}`}>{card.set_name}, {card.set.toUpperCase()} #{card.collector_number}{card.artist && <span className="block">Art by {card.artist}</span>}</p>
        </div>

        <div className="mt-6 md:mt-0 min-w-0">
          <h1 className="text-3xl font-brand font-bold leading-tight text-balance">{card.name}</h1>
          <div className="mt-4 space-y-5">
            {faces.map((f, i) => (
              <div key={i}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <p className="font-semibold">{faces.length > 1 && <span>{f.name}: </span>}{f.type_line ?? card.type_line}</p>
                  {f.mana_cost && <p aria-label={`Costs ${f.mana_cost}`}><Symbols text={f.mana_cost} size="1.4rem" /></p>}
                </div>
                {f.oracle_text && <div className="mt-2 max-w-prose space-y-2 leading-relaxed">{f.oracle_text.split("\n").map((l, n) => <p key={n}><Symbols text={l} /></p>)}</div>}
                {f.power !== undefined && <p className="mt-2 font-bold tabular-nums">{f.power}/{f.toughness}</p>}
                {f.loyalty && <p className="mt-2 font-bold">Loyalty {f.loyalty}</p>}
                {f.defense && <p className="mt-2 font-bold">Defense {f.defense}</p>}
              </div>
            ))}
          </div>
          {changer && <p className="mt-4"><Link href="/brackets" className={link}>Game Changer</Link> in Commander ({changer.toLowerCase()})</p>}
          {card.reserved && <p className="mt-4">On the Reserved List: it won&apos;t be printed again.</p>}

          <Section title="This printing">
            {prices.length ? (
              <dl className="flex flex-wrap gap-x-8 gap-y-3">{prices.map(p => <div key={p.n}><dt className={`text-sm ${soft}`}>{p.n}</dt><dd className="text-xl font-bold tabular-nums">{formatPrice(p.p)}</dd>{p.t && <dd><a href={`https://www.tcgplayer.com/product/${p.t}`} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1.5 py-1 text-sm ${link}`}>TCGplayer <ExternalLink className="w-3.5 h-3.5" aria-hidden /></a></dd>}</div>)}</dl>
            ) : <p>No price today.</p>}
            <p className="mt-2 text-sm"><a href={card.scryfall_uri} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1.5 py-1 ${link}`}>See it on Scryfall <ExternalLink className="w-3.5 h-3.5" aria-hidden /></a></p>
          </Section>

          {mine && (
            <Section title={copies ? (owned ? `You own ${owned}` : "You don't own this") : "Your copies"}>
              {!copies ? (store.loadError ? <Problem>{store.loadError}</Problem> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Looking through your collection…</p>) : copies.length > 0 && (
                <ul className="mb-4 divide-y divide-paper-100 dark:divide-paper-800">
                  {copies.map(({ binder, card: c }, i) => (
                    <li key={i} className="py-2 flex flex-wrap justify-between gap-x-4">
                      <Link href={`/collection?binder=${encodeURIComponent(binder.id)}`} className={link}>{c.q > 1 && `${c.q} in `}{binder.binder}</Link>
                      <span className={`text-sm tabular-nums ${soft}`}>{[`${c.s.toUpperCase()} #${c.cn}`, finishName(c.f), aboutCopy(c)].filter(Boolean).join(", ")}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={!binders} onClick={() => setOpen("add")} className={primaryBtn}><Plus className="w-4 h-4" aria-hidden /> Add to collection</button>
                {wanted ? <Link href="/collection/wants" className={neutralBtn}><Check className="w-4 h-4" aria-hidden /> On your want list{wanted.target !== undefined && ` at ${formatPrice(wanted.target)}`}</Link>
                  : <button type="button" disabled={!wants || !oracle} onClick={() => setOpen("want")} className={neutralBtn}><Heart className="w-4 h-4" aria-hidden /> Add to want list</button>}
              </div>
            </Section>
          )}

          <Section title="Where it's legal">
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3">{legal.map(l => <div key={l.format}><dt className="text-sm font-medium">{l.format}</dt><dd className={`text-sm font-semibold ${LEGAL[l.status][1]}`}>{LEGAL[l.status][0]}</dd></div>)}</dl>
          </Section>

          {inDecks.length > 0 && <Section title={inDecks.length === 1 ? "In a deck here" : `In ${inDecks.length} decks here`}><ul className="flex flex-wrap gap-x-5 gap-y-1">{inDecks.map(d => <li key={d.id}><Link href={`/decks/${d.id}`} className={`inline-block py-1 ${link}`}>{d.name}</Link></li>)}</ul></Section>}
          {tokens.length > 0 && <Section title="Goes with"><ul className="flex flex-wrap gap-x-5 gap-y-1">{tokens.map(t => <li key={t.id}><Link href={`/cards/${t.id}`} prefetch={false} className={`inline-block py-1 ${link}`}>{t.name}</Link></li>)}</ul></Section>}

          <Section title="Rulings">
            {rulings === "failed" ? <Problem>The rulings couldn&apos;t be loaded. Reload the page to try again.</Problem>
              : !rulings ? <p className={soft}>Loading…</p>
              : !rulings.data.length ? <p className={soft}>None published.</p>
              : <ul className="max-w-prose space-y-4">{[...rulings.data].sort((a, b) => b.published_at.localeCompare(a.published_at)).map((r, i) => <li key={i}><p><Symbols text={r.comment} /></p><p className={`mt-0.5 text-sm ${soft}`}>{new Date(`${r.published_at}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</p></li>)}</ul>}
          </Section>
        </div>
      </div>

      <section className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-xl font-brand font-bold">{sorted.length ? plural(sorted.length, "printing") : "Printings"}</h2>
          {sorted.length > 1 && <div className="flex gap-2">{([["new", "Newest"], ["cheap", "Cheapest"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={order === k} onClick={() => setOrder(k)} className={order === k ? primaryBtn : neutralBtn}>{l}</button>)}</div>}
        </div>
        {list === "failed" ? <Problem>The printings couldn&apos;t be loaded. Reload the page to try again.</Problem> : !list ? <p className={soft}>Loading…</p> : (
          <>
            <ul className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-x-3 gap-y-5">
              {(all ? sorted : sorted.slice(0, FEW)).map(p => {
                const cost = least(p), here = p.id === card.id, n = have.get(p.id);
                return (
                  <li key={p.id}>
                    <Link href={`/cards/${p.id}`} prefetch={false} aria-current={here ? "page" : undefined} className="group block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={cardImage(p.id, "normal")} alt="" loading="lazy" className={`w-full aspect-[488/680] rounded-[4.5%/3.2%] bg-paper-200 dark:bg-paper-800 group-hover:ring-2 group-hover:ring-sakura-500 ${here ? "ring-4 ring-sakura-600 dark:ring-sakura-400" : "ring-1 ring-paper-900/10 dark:ring-white/10"}`} />
                      <span className="mt-2 block text-sm font-medium leading-snug">{p.set_name}</span>
                      <span className={`block text-xs tabular-nums ${soft}`}>{p.set.toUpperCase()} #{p.collector_number}, {p.released_at.slice(0, 4)}, {cost < Infinity ? formatPrice(cost) : "no price"}{n && <span className="font-semibold text-emerald-700 dark:text-emerald-400"> · You own {n}</span>}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {!all && sorted.length > FEW && <div className="mt-6 flex justify-center"><button type="button" onClick={() => setAll(true)} className={neutralBtn}>Show all {sorted.length}</button></div>}
          </>
        )}
      </section>

      {mine && <div className="fixed inset-x-4 bottom-4 z-40"><StoreNotice store={store} /></div>}
      {open === "add" && binders && <AddCardDialog binders={binders} binderId={binders.find(b => b.kind !== "deck" && b.kind !== "list")?.id} change={change} start={{ printing, q: 1, f: printing.finishes.includes("nonfoil") ? undefined : printing.finishes.includes("foil") ? "foil" : "etched" }} onAdded={() => setOpen(null)} onClose={() => setOpen(null)} />}
      {open === "want" && wants && wantsApi && <WantDialog start={{ n: card.name, o: oracle, img: card.id }} onClose={() => setOpen(null)} onSave={async w => {
        if (wants.length >= MAX_WANTS) return `The want list is full at ${MAX_WANTS} cards.`;
        try { await wantsApi.save([w]); } catch { return "That couldn't be saved. Check your connection and try again."; }
        setWants([...wants, w]); setOpen(null);
        return null;
      }} />}
    </>
  );
}
