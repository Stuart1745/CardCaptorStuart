"use client";

// One pool: filling it, moving cards between the pool and the deck, the rounds, and putting it in the collection.

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Camera, ClipboardPaste, Eye, Minus, Plus, ScanLine, Sparkles, Trash2, Undo2, Wand2 } from "lucide-react";
import { pictureOf, tally, type BrewCard } from "@/lib/brew";
import { cardKey } from "@/lib/cardName";
import { cardPrice, formatPrice, pricePrintings, type PriceRows } from "@/lib/cardPrices";
import type { Card } from "@/lib/cardSearch";
import { isList } from "@/lib/collection";
import { parseDecklist } from "@/lib/decks";
import { BASIC_OF, COLORS, DECK_SIZE, LANDS, POOL_KINDS, basicsIn, byShade, colorsOf, count, deckByCost, deckOf, deckSize, foiled, forCollection, intoPool, landsIn, move, poolCards, recordText, suggestBasics, without, type Opened, type Round } from "@/lib/pools";
import { withAdvice } from "@/lib/poolAdvice";
import { adviseSide } from "@/lib/poolSide";
import { names } from "@/lib/poolWhy";
import { keepLast, lastSeen } from "@/lib/lastSeen";
import { track } from "@/lib/usage";
import { BinderField } from "../collection/BinderPicker";
import { StoreNotice } from "../collection/StoreNotice";
import { Dialog, Problem, plural, todayDate } from "../collection/ui";
import { useCollection, type CollectionApi } from "../collection/useCollection";
import { longDate } from "../collection/ValueChart";
import { dangerBtn, inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { PracticeHands } from "../hands/PracticeHands";
import { ManaIcon } from "../ManaIcon";
import { Choices, Cost, frontOf, good, panelCls, soft, warm } from "../brew/parts";
import { cardsByName, fromLines } from "../brew/cardsByName";
import { MatPhoto } from "./MatPhoto";
import { BuildList, clearPulled } from "./BuildList";
import { known, learn, useTexts } from "./known";
import { SetPick, useDraftSets } from "./SetPick";
import { CardStrength, PoolAdvice, useRatings } from "./PoolAdvice";
import { Colors } from "./PoolList";
import { dropPool, usePool, type PoolsApi } from "./usePools";

const ScanView = dynamic(() => import("../scan/ScanView").then(m => m.ScanView), { loading: () => <p role="status">Opening the scanner…</p> });
/** What Scryfall says about printings, kept while the site is open */

const NONE: BrewCard[] = [];
type Tab = "build" | "practice" | "games";
export function PoolView({ id, api, cards: cardsApi }: { id: string; api: PoolsApi; cards: CollectionApi }) {
  const { pool, step, state, change, undo, last, save, again } = usePool(api, id), router = useRouter();
  const [tab, setTab] = useState<Tab>("build"), [side, setSide] = useState<"pool" | "deck">("pool"), [only, setOnly] = useState<string[]>([]);
  const [mode, setMode] = useState<"photo" | "scan" | null>(null), [dialog, setDialog] = useState<"paste" | "keep" | "edit" | "delete" | null>(null), [open, setOpen] = useState<BrewCard | null>(null);
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null), [said, setSaid] = useState<string | null>(null);
  const sets = useDraftSets(), setName = sets?.find(s => s.code === pool?.picks[0]?.toUpperCase())?.name;
  const [lands, setLands] = useState<Partial<Record<keyof typeof BASIC_OF, Card>>>({});
  const [pulls, setPulls] = useState(0), [advice, setAdvice] = useState(false), { ratings, again: ratingsAgain } = useRatings(pool);
  const wantLands = !!pool && basicsIn(pool.basics) > 0;
  useEffect(() => { if (!wantLands) return; let gone = false; cardsByName(Object.values(BASIC_OF)).then(m => { if (!gone) setLands(Object.fromEntries(COLORS.flatMap(c => { const k = m.get(cardKey(BASIC_OF[c])); return k ? [[c, k]] : []; }))); }).catch(() => { /* their names will do */ }); return () => { gone = true; }; }, [wantLands]);
  const deck = useMemo(() => pool && deckOf(pool, lands), [pool, lands]);
  const [view, setView] = useState<"pictures" | "list">(() => lastSeen<"pictures" | "list">("pool-view") ?? "pictures");
  // Worked out again with every change, so it always fits the deck as it is
  const ready = !!pool && count(pool.cards, "main") >= 15, texts = useTexts(ready ? pool.cards : NONE);
  const bench = useMemo(() => (ready && pool && texts ? adviseSide(pool.cards.filter(c => c.board === "main"), pool.cards.filter(c => c.board === "sideboard"), ratings && typeof ratings !== "string" ? ratings : null, texts) : null), [ready, pool, texts, ratings]);

  if (step === "gone") return <div className="space-y-3"><p>This pool isn&apos;t there any more.</p><Link href="/decks/pools" className={neutralBtn}>Your pools</Link></div>;
  if (!pool || !deck) return step === "failed" ? <div className="space-y-3"><Problem>The pool couldn&apos;t be loaded. Check your connection.</Problem><button type="button" onClick={() => void again()} className={neutralBtn}>Try again</button></div> : <p role="status">Opening the pool…</p>;

  const add = async (opened: Opened[], how: string) => {
    setBusy(true); setProblem(null); setSaid(null);
    await learn(opened.map(o => o.id)).catch(() => { /* counted below */ });
    const { cards, lost } = poolCards(opened, known), n = count(cards);
    if (n) { change(p => ({ cards: intoPool(p.cards, cards) }), `adding ${plural(n, "card")}`); setSaid(`${plural(n, "card")} added to the pool.`); track("pool filled", { how, cards: n }); }
    // A whole pool at once is there to find a deck in
    if (how === "photo" && n + count(pool.cards) >= 60) { setTab("build"); setAdvice(true); }
    if (lost) setProblem(`${plural(lost, "card")} couldn't be looked up, so ${lost === 1 ? "it isn't" : "they aren't"} in the pool. Check your connection and add ${lost === 1 ? "it" : "them"} again.`);
    setBusy(false); setMode(null);
  };
  const total = count(pool.cards), size = deckSize(pool), nLands = landsIn(pool), t = tally(pool.cards), tall = Math.max(1, ...t.curve), colors = colorsOf(pool.cards);
  const tap = (c: BrewCard) => { change(p => ({ cards: move(p.cards, c) }), `moving ${frontOf(c.name)}`); setSaid(null); };
  const basic = (c: keyof typeof BASIC_OF, by: number) => change(p => ({ basics: { ...p.basics, [c]: Math.max(0, (p.basics[c] ?? 0) + by) } }), `changing ${BASIC_OF[c]}`);

  if (mode) return (
    <div className="space-y-4">
      <button type="button" onClick={() => setMode(null)} className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Back to the pool</button>
      <h1 className="text-2xl font-brand font-bold">{mode === "photo" ? "The whole pool in one picture" : "Scan the pool card by card"}</h1>
      {busy && <p role="status">Adding the cards…</p>}
      <div hidden={busy}>{mode === "photo" ? <MatPhoto each={pool.kind === "Prerelease" || pool.kind === "Sealed" ? 14 : null} onSend={api.photo} picks={pool.picks} onPicks={picks => change({ picks })} onDone={c => void add(c, "photo")} />
        : <ScanView api={cardsApi} into={{ pile: `pool-${pool.id}`, label: "the pool", ...(pool.picks[0] ? { set: { code: pool.picks[0], extras: false } } : {}), done: l => void add(l.map(c => ({ id: c.id, qty: c.q, foil: !!c.f })), "scan") }} />}</div>
    </div>
  );

  const tile = (c: BrewCard) => (
    <li key={`${c.printing}${c.foil ? "f" : ""}`} className="relative min-w-0">
      <button type="button" onClick={() => tap(c)} aria-label={`${c.name}${c.qty > 1 ? `, ${c.qty} of them` : ""}: ${c.board === "main" ? "take out of the deck" : "put in the deck"}`} className="block w-full aspect-[488/680] rounded-[4.5%/3.2%] overflow-hidden bg-paper-200 dark:bg-paper-800 ring-1 ring-paper-900/10 dark:ring-white/10 active:scale-95 transition-transform motion-reduce:transition-none">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={pictureOf(c.printing)} alt="" loading="lazy" className="w-full h-full object-cover" />
      </button>
      {c.qty > 1 && <span aria-hidden className="absolute left-1 bottom-1 px-1.5 rounded bg-paper-950/85 text-white text-sm font-bold tabular-nums">×{c.qty}</span>}
      {c.foil && <Sparkles aria-label="Foil" className="absolute left-1 top-1 w-5 h-5 p-0.5 rounded bg-paper-950/80 text-amber-300" />}
      <button type="button" onClick={() => setOpen(c)} aria-label={`Look at ${c.name}`} className="absolute right-0 bottom-0 p-1 rounded-tl-lg"><span className="block p-1.5 rounded-md bg-paper-950/80 text-white"><Eye className="w-4 h-4" aria-hidden /></span></button>
    </li>
  );
  const tiles = "grid grid-cols-4 sm:grid-cols-5 lg:grid-cols-4 xl:grid-cols-5 gap-2";
  const poolPane = (
    <section aria-label="Pool" className={`space-y-5 ${side === "pool" ? "" : "hidden lg:block"}`}>
      <div role="group" aria-label="Only cards these colors can cast" className="flex items-center gap-1.5">
        {COLORS.map(c => <button key={c} type="button" aria-pressed={only.includes(c)} aria-label={BASIC_OF[c]} onClick={() => setOnly(l => (l.includes(c) ? l.filter(x => x !== c) : [...l, c]))} className={`p-2 rounded-lg border-2 ${only.includes(c) ? "border-sakura-500 bg-sakura-100 dark:bg-sakura-900" : "border-transparent hover:bg-paper-100 dark:hover:bg-paper-800"}`}><ManaIcon symbol={c} size={24} /></button>)}
        {only.length > 0 && <button type="button" onClick={() => setOnly([])} className={quietBtn}>All</button>}
      </div>
      {byShade(pool.cards, only).map(g => <div key={g.shade}><h3 className="mb-2 font-semibold">{g.label} <span className={`font-normal tabular-nums ${soft}`}>{g.count}</span></h3><ul className={tiles}>{g.cards.map(tile)}</ul></div>)}
      {count(pool.cards, "sideboard") === 0 && <p className={soft}>Every card is in the deck.</p>}
    </section>
  );
  const deckPane = (
    <section aria-label="Deck" className={`space-y-5 ${side === "deck" ? "" : "hidden lg:block"}`}>
      {count(pool.cards, "main") > 0 && <div data-quiet className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[14rem]"><label htmlFor="deck-name" className={labelCls}>Deck name</label><input id="deck-name" key={pool.deck ?? ""} defaultValue={pool.deck ?? ""} maxLength={60} autoComplete="off" placeholder="Name your deck" onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={e => { const name = e.target.value.trim(); if (name !== (pool.deck ?? "")) change({ deck: name }, "naming the deck"); }} className={inputCls} /></div>
        <Choices label="Show the deck as" options={[["pictures", "Pictures"], ["list", "List"]] as const} value={view} onPick={v => { setView(v); keepLast("pool-view", v); }} className="min-h-11" />
      </div>}
      {view === "list" && <BuildList key={`${pool.id}${pulls}`} cards={pool.cards.filter(c => c.board === "main")} basics={pool.basics} side={bench} ticks={pool.id} />}
      <div className={`p-4 space-y-4 ${panelCls}`}>
        <div><h3 className="text-sm font-semibold mb-2">Basic lands <span className={`font-normal ${soft}`}>{nLands} lands in all, most decks run {LANDS}</span></h3>
          <ul className="flex flex-wrap gap-x-4 gap-y-2">{COLORS.map(c => (
            <li key={c} className="flex items-center"><button type="button" disabled={!pool.basics[c]} onClick={() => basic(c, -1)} aria-label={`One ${BASIC_OF[c]} less`} className="p-2.5 rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800 disabled:opacity-30"><Minus className="w-4 h-4" aria-hidden /></button><ManaIcon symbol={c} size={20} /><span className="w-7 text-center font-semibold tabular-nums">{pool.basics[c] ?? 0}</span><button type="button" onClick={() => basic(c, 1)} aria-label={`One ${BASIC_OF[c]} more`} className="p-2.5 rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800"><Plus className="w-4 h-4" aria-hidden /></button></li>
          ))}</ul>
          {size !== DECK_SIZE && count(pool.cards, "main") > 0 && count(pool.cards, "main") < DECK_SIZE && <button type="button" onClick={() => change(p => ({ basics: suggestBasics(p.cards) }), "filling up with basics")} className={`${neutralBtn} mt-2`}>Fill up to {DECK_SIZE} with basics</button>}
        </div>
        {t.curve.some(Boolean) && <div><h3 className="text-sm font-semibold mb-1.5">Mana curve <span className={`font-normal tabular-nums ${soft}`}>average {t.average.toFixed(1)}</span></h3>
          <ol className="grid grid-cols-8 gap-1 items-end h-20 text-xs tabular-nums text-center">{t.curve.map((n, i) => <li key={i} className="h-full flex flex-col justify-end"><span>{n || ""}</span><span className="block rounded-t bg-sakura-500" style={{ height: `${(n / tall) * 60}%` }} /><span className={soft}>{i}{i === 7 && "+"}</span></li>)}</ol></div>}
      </div>
      {view === "pictures" && deckByCost(pool.cards).map(g => <div key={g.label}><h3 className="mb-2 font-semibold">{g.label} <span className={`font-normal tabular-nums ${soft}`}>{g.count}</span></h3><ul className={tiles}>{g.cards.map(tile)}</ul></div>)}
      {count(pool.cards, "main") === 0 && <p className={soft}>Tap a card in the pool to put it in the deck. Tap it here to take it out.</p>}
      {view === "pictures" && bench && bench.groups.length > 0 && <div className="pt-5 border-t border-paper-200 dark:border-paper-800 space-y-4">
        <div><h3 className="text-lg font-brand font-bold">Suggested sideboard</h3><p className={`text-sm ${soft}`}>Keep these at hand between games. Tap one to bring it in{bench.out.length > 0 && <>, and take out one of your weakest: {names(bench.out)}</>}.</p></div>
        {bench.groups.map(g => <div key={g.when}><h4 className="mb-2 font-semibold">{g.when}</h4><ul className={tiles}>{g.cards.map(c => tile({ ...c, qty: 1 }))}</ul></div>)}
      </div>}
    </section>
  );

  return (
    <div className="space-y-5">
      <Link href="/decks/pools" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Event pools</Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h1 className="text-2xl font-brand font-bold break-words">{pool.name} {colors && <Colors of={colors} />}</h1>
          <p className={`text-sm ${soft}`}>{pool.deck && <><strong className="text-paper-900 dark:text-paper-50">{pool.deck}</strong> · </>}{setName && `${setName} · `}{pool.kind} · {longDate(pool.on)}{pool.rounds.length > 0 && <> · <strong className="tabular-nums">{recordText(pool.rounds)}</strong></>}{pool.eventId && <> · <Link href={`/events/${pool.eventId}`} className="font-semibold text-sakura-700 dark:text-sakura-300 hover:underline">The event</Link></>}</p></div>
        <div className="flex gap-2"><button type="button" onClick={() => setDialog("edit")} className={neutralBtn}>Details</button>{last && <button type="button" onClick={undo} aria-label={`Undo ${last}`} className={neutralBtn}><Undo2 className="w-4 h-4" aria-hidden /> Undo</button>}</div>
      </header>
      {state === "failed" && <div className="flex flex-wrap items-center gap-2"><p role="status" className={`text-sm ${warm}`}>Kept on this phone. It will be saved when there is a connection.</p><button type="button" onClick={() => void save()} className={quietBtn}>Save now</button></div>}
      {problem && <Problem>{problem}</Problem>}
      {said && <p role="status" className={`text-sm font-semibold ${good}`}>{said}</p>}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setMode("photo")} className={total ? neutralBtn : primaryBtn}><Camera className="w-4 h-4" aria-hidden /> {total ? "Another photo" : "Photo of the whole pool"}</button>
        <button type="button" onClick={() => setMode("scan")} className={neutralBtn}><ScanLine className="w-4 h-4" aria-hidden /> Scan cards</button>
        <button type="button" onClick={() => setDialog("paste")} className={neutralBtn}><ClipboardPaste className="w-4 h-4" aria-hidden /> Type or paste</button>
      </div>

      {total > 0 && <>
        <Choices label="Show" options={[["build", "Build"], ["practice", "Practice"], ["games", "Rounds"]] as const} value={tab} onPick={setTab} className="w-full sm:w-auto" />
        {tab === "build" && <>
          <div className="sticky top-0 md:top-16 z-20 -mx-4 px-4 py-2 md:mx-0 md:px-0 bg-paper-50/95 dark:bg-paper-950/95 flex items-center justify-between gap-3">
            <p className="tabular-nums"><strong className={`text-xl ${size === DECK_SIZE ? good : size > DECK_SIZE ? warm : ""}`}>{size}</strong><span className={soft}> of {DECK_SIZE} in the deck · {total} opened</span></p>
            <div className="lg:hidden"><Choices label="Side" options={[["pool", "Pool"], ["deck", "Deck"]] as const} value={side} onPick={setSide} /></div>
          </div>
          {advice ? <PoolAdvice pool={pool} ratings={ratings} again={ratingsAgain} onClose={() => setAdvice(false)} onUse={(a, name) => {
            // A name given by hand stays as long as the deck keeps its colors
            change(p => ({ cards: withAdvice(p.cards, a), basics: a.basics, deck: p.deck && [...colorsOf(p.cards)].filter(c => c === c.toUpperCase()).sort().join() === [...a.colors].sort().join() ? p.deck : name }), "building a suggested deck");
            clearPulled(pool.id); setPulls(n => n + 1); setAdvice(false); setSide("deck"); setSaid("The deck is built, and you can name it. Undo brings your own back."); track("pool advice used", { colors: a.colors.length, splash: a.splash?.length ?? 0, from: ratings && typeof ratings !== "string" ? ratings.from : "none" }); }} />
            : total >= 30 && <button type="button" onClick={() => { setAdvice(true); setSaid(null); }} className={count(pool.cards, "main") ? neutralBtn : primaryBtn}><Wand2 className="w-4 h-4" aria-hidden /> Suggest a deck</button>}
          <div className="grid lg:grid-cols-2 gap-8">{poolPane}{deckPane}</div>
          <div className={`p-4 flex flex-wrap items-center justify-between gap-3 ${panelCls}`}>
            {pool.kept ? <p className="text-sm">In your collection since {longDate(pool.kept.at)}, in <strong>{pool.kept.to}</strong>.</p> : <p className="text-sm">Keeping these cards? Put the whole pool in your collection when the event is over.</p>}
            <span className="flex flex-wrap gap-2"><Link href={`/decks/print?pool=${pool.id}`} className={neutralBtn}>Print the list</Link><button type="button" onClick={() => setDialog("keep")} className={pool.kept ? quietBtn : neutralBtn}>{pool.kept ? "Put them in again" : "Put in the collection"}</button></span>
          </div>
        </>}
        {tab === "practice" && (size >= 7 ? <PracticeHands deck={deck} /> : <p>Put some cards in the deck first, then draw a hand here.</p>)}
        {tab === "games" && <Rounds rounds={pool.rounds} note={pool.note ?? ""} onNote={note => change({ note })} onChange={(rounds, what) => { change({ rounds }, what); track("pool round", { rounds: rounds.length }); }} />}
      </>}

      {open && <Dialog title={frontOf(open.name)} onClose={() => setOpen(null)}>
        <div className="grid sm:grid-cols-2 gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pictureOf(open.printing, "large")} alt={open.name} className="w-full max-w-[20rem] mx-auto rounded-[4.5%/3.2%]" />
          <div className="flex flex-col gap-2 items-stretch">
            <p className="flex items-center gap-2">{open.type} <Cost text={open.cost} /></p>
            <CardStrength card={open} ratings={ratings} />
            <button type="button" onClick={() => { tap(open); setOpen(null); }} className={primaryBtn}>{open.board === "main" ? "Take out of the deck" : "Put in the deck"}</button>
            <button type="button" onClick={() => { change(p => ({ cards: foiled(p.cards, open) }), "changing the finish"); setOpen(null); }} className={neutralBtn}>{open.foil ? "It isn't foil" : "It's foil"}</button>
            <button type="button" onClick={() => { change(p => ({ cards: without(p.cards, open) }), `removing ${frontOf(open.name)}`); setOpen(null); }} className={quietBtn}><Trash2 className="w-4 h-4" aria-hidden /> {open.qty > 1 ? "Take one out of the pool" : "Take it out of the pool"}</button>
            <Link href={`/cards?q=${encodeURIComponent(frontOf(open.name))}`} className={quietBtn}>Card page</Link>
          </div>
        </div>
      </Dialog>}
      {dialog === "paste" && <Paste onClose={() => setDialog(null)} onAdd={(c, missed) => { change(p => ({ cards: intoPool(p.cards, c) }), `adding ${plural(count(c), "card")}`); setSaid(`${plural(count(c), "card")} added to the pool.`); setProblem(missed.length ? `Not found: ${missed.join(", ")}` : null); setDialog(null); track("pool filled", { how: "paste", cards: count(c) }); }} />}
      {dialog === "keep" && <Keep cards={pool.cards} again={!!pool.kept} api={cardsApi} onClose={() => setDialog(null)} onKept={to => { change({ kept: { at: todayDate(), to } }); track("pool kept", { cards: total }); }} />}
      {dialog === "edit" && <Dialog title="Details" onClose={() => setDialog(null)} footer={<div className="flex justify-between"><button type="button" onClick={() => setDialog("delete")} className={quietBtn}><Trash2 className="w-4 h-4" aria-hidden /> Delete the pool</button><button type="button" onClick={() => setDialog(null)} className={primaryBtn}>Done</button></div>}>
        <div className="space-y-4">
          <div><span className={labelCls}>Format</span><Choices label="Format" options={POOL_KINDS.map(k => [k, k] as const)} value={pool.kind} onPick={kind => change({ kind })} className="w-full" /></div>
          <SetPick sets={sets} value={pool.picks[0] ?? ""} onPick={code => change({ picks: code ? [code] : [] })} />
          <div><label htmlFor="pool-rename" className={labelCls}>Name</label><input id="pool-rename" defaultValue={pool.name} maxLength={80} onBlur={e => { const name = e.target.value.trim(); if (name && name !== pool.name) change({ name }); }} className={inputCls} /></div>
          <div><label htmlFor="pool-day" className={labelCls}>Day</label><input id="pool-day" type="date" value={pool.on} onChange={e => { if (e.target.value) change({ on: e.target.value }); }} className={inputCls} /></div>
        </div>
      </Dialog>}
      {dialog === "delete" && <Dialog title="Delete this pool?" onClose={() => setDialog(null)} footer={<div className="flex justify-end gap-2"><button type="button" onClick={() => setDialog(null)} className={neutralBtn}>Keep it</button><button type="button" disabled={busy} onClick={() => { setBusy(true); api.remove(pool.id).then(() => { dropPool(pool.id); router.replace("/decks/pools"); }).catch(() => { setBusy(false); setDialog(null); setProblem("The pool couldn't be deleted. Check your connection and try again."); }); }} className={dangerBtn}>Delete it</button></div>}><p>The list of {plural(total, "card")}, the deck and its rounds go. Cards already in your collection stay there.</p></Dialog>}
    </div>
  );
}

function Rounds({ rounds, note, onChange, onNote }: { rounds: Round[]; note: string; onChange: (r: Round[], what: string) => void; onNote: (n: string) => void }) {
  const [v, setV] = useState<Round>({ vs: "", won: 2, lost: 0, drawn: 0 });
  const step = (k: "won" | "lost" | "drawn", label: string) => (
    <div><label htmlFor={`round-${k}`} className={labelCls}>{label}</label><select id={`round-${k}`} value={v[k]} onChange={e => setV({ ...v, [k]: Number(e.target.value) })} className={inputCls}>{[0, 1, 2, 3].map(n => <option key={n}>{n}</option>)}</select></div>
  );
  return (
    <div data-quiet className="grid lg:grid-cols-2 gap-6 items-start">
      <div className="space-y-4">
        {rounds.length ? <ol className={`divide-y divide-paper-200 dark:divide-paper-800 ${panelCls}`}>{rounds.map((r, i) => (
          <li key={i} className="flex items-center justify-between gap-3 pl-4 pr-2 py-2"><span className="min-w-0 truncate">Round {i + 1}{r.vs && <span className={soft}> against {r.vs}</span>}</span><span className="flex items-center gap-2 shrink-0"><strong className={r.won > r.lost ? good : r.won < r.lost ? warm : ""}>{r.won > r.lost ? "Won" : r.won < r.lost ? "Lost" : "Drew"} <span className="tabular-nums">{r.won}-{r.lost}{r.drawn ? `-${r.drawn}` : ""}</span></strong><button type="button" onClick={() => onChange(rounds.filter((_, k) => k !== i), "removing a round")} aria-label={`Remove round ${i + 1}`} className="p-2.5 rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800"><Trash2 className="w-4 h-4" aria-hidden /></button></span></li>
        ))}</ol> : <p>No rounds yet.</p>}
        <form onSubmit={e => { e.preventDefault(); onChange([...rounds, { ...v, vs: v.vs.trim() }], "adding a round"); setV({ vs: "", won: 2, lost: 0, drawn: 0 }); }} className={`p-4 space-y-3 ${panelCls}`}>
          <h3 className="font-semibold">Round {rounds.length + 1}</h3>
          <div><label htmlFor="round-vs" className={labelCls}>Against</label><input id="round-vs" value={v.vs} maxLength={60} onChange={e => setV({ ...v, vs: e.target.value })} placeholder="Name or their colors, if you like" className={inputCls} /></div>
          <div className="grid grid-cols-3 gap-3">{step("won", "Games won")}{step("lost", "Lost")}{step("drawn", "Drawn")}</div>
          <button type="submit" className={primaryBtn}>Add the round</button>
        </form>
      </div>
      <div><label htmlFor="pool-note" className={labelCls}>Notes</label><textarea id="pool-note" rows={6} maxLength={2000} defaultValue={note} onBlur={e => { if (e.target.value !== note) onNote(e.target.value); }} placeholder="What worked, what you'd cut, prizes" className={inputCls} /></div>
    </div>
  );
}

function Paste({ onAdd, onClose }: { onAdd: (c: BrewCard[], missed: string[]) => void; onClose: () => void }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const go = async () => {
    const lines = parseDecklist(text);
    if (!lines.length) return setError("Type one card on each line, like: 1 Lightning Bolt");
    setBusy(true); setError(null);
    try { const { cards, missed } = await fromLines(lines, null); if (cards.length) return onAdd(cards, missed); setError("None of those cards were found. Check their names."); } catch { setError("The cards couldn't be looked up. Check your connection and try again."); }
    setBusy(false);
  };
  return <Dialog title="Type or paste cards" onClose={onClose} footer={<div className="flex justify-end"><button type="button" disabled={busy || !text.trim()} onClick={() => void go()} className={primaryBtn}>{busy ? "Looking them up…" : "Add to the pool"}</button></div>}>
    <label htmlFor="pool-paste" className={labelCls}>One card on each line</label>
    <textarea id="pool-paste" rows={10} value={text} onChange={e => setText(e.target.value)} placeholder={"Lightning Bolt\n2 Giant Growth\n1 Plains (HOB) 272"} className={inputCls} />
    {error && <Problem>{error}</Problem>}
  </Dialog>;
}

function Keep({ cards, again, api, onKept, onClose }: { cards: BrewCard[]; again: boolean; api: CollectionApi; onKept: (to: string) => void; onClose: () => void }) {
  const store = useCollection(api), { binders, change, notice } = store, [to, setTo] = useState(""), [rows, setRows] = useState<PriceRows | null>(null), [ready, setReady] = useState(false), [error, setError] = useState<string | null>(null), [done, setDone] = useState<string | null>(null);
  const ids = [...new Set(cards.map(c => c.printing))].join();
  useEffect(() => { let gone = false; void Promise.all([learn(ids.split(",")).catch(() => {}), pricePrintings(ids.split(",")).then(r => { if (!gone) setRows(r.rows); }).catch(() => {})]).then(() => { if (!gone) setReady(true); }); return () => { gone = true; }; }, [ids]);
  const mine = ready ? forCollection(cards, known, todayDate(), c => cardPrice(rows, { id: c.printing, ...(c.foil ? { f: "foil" as const } : {}) })) : [], n = mine.reduce((s, c) => s + c.q, 0), worth = mine.reduce((s, c) => s + (c.p ?? 0) * c.q, 0);
  const go = () => { const b = binders?.find(x => x.id === to); if (!b) return; const e = change([{ op: "add", to, cards: mine }], `Put ${plural(n, "card")} in ${b.binder}`); if (e) setError(e); else setDone(b.binder); };
  // Only noted on the pool once the collection hasn't refused it
  const refused = !!notice?.bad && !notice.late, close = () => { if (done && !refused) onKept(done); onClose(); };
  return <Dialog title="Put the pool in your collection" onClose={close} footer={<div className="flex justify-end">{done ? <button type="button" onClick={close} className={primaryBtn}>Done</button> : <button type="button" disabled={!to || !n} onClick={go} className={primaryBtn}>Put in {n ? plural(n, "card") : "the cards"}</button>}</div>}>
    <div className="space-y-4">
      {done && !refused ? <p role="status" className={`font-semibold ${good}`}>{plural(n, "card")} put in {done}.</p> : <>
        {again && <p className={warm}>These cards were put in before. Doing it again adds them a second time.</p>}
        {ready ? <p>{plural(n, "card")} worth {formatPrice(worth)} today, without the basics you added from the land box. Today&apos;s price is kept as what they cost you.</p> : <p role="status">Looking up today&apos;s prices…</p>}
        {ready && n < count(cards) && <Problem>{plural(count(cards) - n, "card")} couldn&apos;t be looked up and would be left out. Close this and try again with a connection.</Problem>}
        {binders && <BinderField label="Binder" binders={binders.filter(b => !isList(b))} value={to} onPick={setTo} />}
        {error && <Problem>{error}</Problem>}
      </>}
      {!done && <StoreNotice store={store} />}{done && refused && <Problem>That wasn&apos;t saved: {notice!.text}</Problem>}
    </div>
  </Dialog>;
}
