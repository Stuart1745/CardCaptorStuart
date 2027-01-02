"use client";

// One pool: filling it, moving cards between the pool and the deck, the rounds, and putting it in the collection.

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Camera, ClipboardPaste, Eye, FolderPlus, Minus, Plus, ScanLine, Sparkles, Trash2, Undo2, Wand2 } from "lucide-react";
import { pictureOf, type BrewCard } from "@/lib/brew";
import { cardKey } from "@/lib/cardName";
import { formatPrice } from "@/lib/cardPrices";
import type { Card } from "@/lib/cardSearch";
import { isList, newBinderId } from "@/lib/collection";
import { parseDecklist } from "@/lib/decks";
import { BASIC_OF, COLORS, DECK_SIZE, LANDS, POOL_KINDS, basicsIn, byShade, colorsOf, costKey, costsOf, count, deckByCost, deckOf, deckSize, foiled, forCollection, intoDeck, intoPool, landsIn, move, outOfDeck, poolCards, recordText, suggestBasics, turn, without, type Opened } from "@/lib/pools";
import { withAdvice } from "@/lib/poolAdvice";
import { forecast } from "@/lib/poolForecast";
import { adviseSide } from "@/lib/poolSide";
import { names, type Texts } from "@/lib/poolWhy";
import type { SetCard } from "@/lib/setCards";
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
import { known, learn, useArchetypes, useSetCards, useTexts } from "./known";
import { SetPick, useDraftSets } from "./SetPick";
import { Curve, Mix } from "./Curve";
import { Forecast } from "./Forecast";
import { KitCost, usePoolPrices, worthOf } from "./KitCost";
import { CardStrength, PoolAdvice, setOf, useRatings } from "./PoolAdvice";
import { Colors } from "./PoolList";
import { PoolLines } from "./PoolLines";
import { Primer } from "./Primer";
import { Rounds } from "./Rounds";
import { dropPool, usePool, type PoolsApi } from "./usePools";

const ScanView = dynamic(() => import("../scan/ScanView").then(m => m.ScanView), { loading: () => <p role="status">Opening the scanner…</p> });
/** What Scryfall says about printings, kept while the site is open */

const NONE: BrewCard[] = [], NO_CARDS: SetCard[] = [], NO_TEXTS: Texts = new Map();
type Tab = "build" | "primer" | "practice" | "games";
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
  const rated = ratings && typeof ratings !== "string" ? ratings : null, themes = useArchetypes(pool ? setOf(pool) : ""), setCards = useSetCards(pool && (tab === "primer" || tab === "games" || advice) ? setOf(pool) : "");
  const [main, rest] = useMemo(() => [(pool?.cards ?? NONE).filter(c => c.board === "main").map(card => ({ card, qty: card.qty })), (pool?.cards ?? NONE).filter(c => c.board === "sideboard")], [pool]);
  const [into, setInto] = useState<Into>("pool"), [others, setOthers] = useState<BrewCard[]>(NONE), kind = pool?.kind ?? "Other";
  const hope = useMemo(() => (ready && pool ? forecast(pool.cards.filter(c => c.board === "main"), rated, texts, kind) : null), [ready, pool, rated, texts, kind]);
  const bench = useMemo(() => (ready && pool && texts ? adviseSide(pool.cards.filter(c => c.board === "main"), pool.cards.filter(c => c.board === "sideboard"), rated, texts) : null), [ready, pool, texts, rated]);

  if (step === "gone") return <div className="space-y-3"><p>This pool isn&apos;t there any more.</p><Link href="/decks/pools" className={neutralBtn}>Your pools</Link></div>;
  if (!pool || !deck) return step === "failed" ? <div className="space-y-3"><Problem>The pool couldn&apos;t be loaded. Check your connection.</Problem><button type="button" onClick={() => void again()} className={neutralBtn}>Try again</button></div> : <p role="status">Opening the pool…</p>;

  const fill = (cards: BrewCard[], where: Into, how: string) => {
    const n = count(cards); track(where === "deck" ? "deck scanned" : "pool filled", { how, cards: n });
    if (where === "pool") { change(p => ({ cards: intoPool(p.cards, cards) }), `adding ${plural(n, "card")}`); return setSaid(`${plural(n, "card")} added to the pool.`); }
    const d = intoDeck(pool, cards), size = deckSize(d);
    change({ cards: d.cards, basics: d.basics }, "scanning the deck"); clearPulled(pool.id); setPulls(k => k + 1); setOthers(d.others); setTab("build"); setSide("deck"); setAdvice(false);
    setSaid(`Your deck is in, ${plural(size, "card")}.${d.fresh && count(pool.cards) ? ` ${plural(d.fresh, "card")} ${d.fresh === 1 ? "wasn't" : "weren't"} in the pool yet, so ${d.fresh === 1 ? "it was" : "they were"} added there too.` : ""}${size < DECK_SIZE ? " Add the basic lands below if you didn't scan them." : ""}`);
  };
  const add = async (opened: Opened[], how: string) => {
    setBusy(true); setProblem(null); setSaid(null);
    await learn(opened.map(o => o.id)).catch(() => { /* counted below */ });
    const { cards, lost } = poolCards(opened, known), n = count(cards);
    if (n) fill(cards, into, how);
    // A whole pool at once is there to find a deck in
    if (into === "pool" && how === "photo" && n + count(pool.cards) >= 60) { setTab("build"); setAdvice(true); }
    if (lost) setProblem(`${plural(lost, "card")} couldn't be looked up, so ${lost === 1 ? "it isn't" : "they aren't"} in the pool. Check your connection and add ${lost === 1 ? "it" : "them"} again.`);
    setBusy(false); setMode(null);
  };
  const total = count(pool.cards), size = deckSize(pool), nLands = landsIn(pool), colors = colorsOf(pool.cards);
  const tap = (c: BrewCard) => { change(p => ({ cards: move(p.cards, c) }), `moving ${frontOf(c.name)}`); setSaid(null); };
  // From a list, where every printing of a card is one line
  const look = (name: string, board: BrewCard["board"]) => { const own = pool.cards.filter(c => frontOf(c.name) === name); setOpen(own.find(c => c.board === board) ?? own[0] ?? null); };
  const basic = (c: keyof typeof BASIC_OF, by: number) => change(p => ({ basics: { ...p.basics, [c]: Math.max(0, (p.basics[c] ?? 0) + by) } }), `changing ${BASIC_OF[c]}`);

  if (mode) return (
    <div className="space-y-4">
      <button type="button" onClick={() => setMode(null)} className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Back to the pool</button>
      <h1 className="text-2xl font-brand font-bold">{mode === "photo" ? `The whole ${into} in one picture` : `Scan the ${into} card by card`}</h1>
      {busy && <p role="status">Adding the cards…</p>}
      <div hidden={busy} className="space-y-4"><IntoChoice value={into} onPick={setInto} deck={size > 0} />{mode === "photo" ? <MatPhoto key={into} into={into} each={into === "deck" ? null : pool.kind === "Prerelease" || pool.kind === "Sealed" ? 14 : null} lone={into === "pool" && pool.kind === "Prerelease"} onSend={api.photo} picks={pool.picks} onPicks={picks => change({ picks })} onDone={c => void add(c, "photo")} />
        : <ScanView key={into} api={cardsApi} into={{ pile: `pool-${pool.id}${into === "deck" ? "-deck" : ""}`, label: `the ${into}`, ...(pool.picks[0] ? { set: { code: pool.picks[0], extras: false } } : {}), done: l => void add(l.map(c => ({ id: c.id, qty: c.q, foil: !!c.f })), "scan") }} />}</div>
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
      {view === "list" ? <PoolLines cards={pool.cards} only={only} onLook={name => look(name, "sideboard")} onTurn={name => { change(p => ({ cards: turn(p.cards, name) }), `moving ${name}`); setSaid(null); }} />
        : byShade(pool.cards, only).map(g => <div key={g.shade}><h3 className="mb-2 font-semibold">{g.label} <span className={`font-normal tabular-nums ${soft}`}>{g.count}</span></h3><ul className={tiles}>{g.cards.map(tile)}</ul></div>)}
      {view === "pictures" && count(pool.cards, "sideboard") === 0 && <p className={soft}>Every card is in the deck.</p>}
    </section>
  );
  const deckPane = (
    <section aria-label="Deck" className={`space-y-5 ${side === "deck" ? "" : "hidden lg:block"}`}>
      {count(pool.cards, "main") > 0 && <div data-quiet>
        <div><label htmlFor="deck-name" className={labelCls}>Deck name</label><input id="deck-name" key={pool.deck ?? ""} defaultValue={pool.deck ?? ""} maxLength={60} autoComplete="off" placeholder="Name your deck" onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={e => { const name = e.target.value.trim(); if (name !== (pool.deck ?? "")) change({ deck: name }, "naming the deck"); }} className={inputCls} /></div>
      </div>}
      {view === "list" && <BuildList key={`${pool.id}${pulls}`} cards={pool.cards.filter(c => c.board === "main")} basics={pool.basics} side={bench} ticks={pool.id} onLook={look} />}
      <div className={`p-4 space-y-4 ${panelCls}`}>
        <div><h3 className="text-sm font-semibold mb-2">Basic lands <span className={`font-normal ${soft}`}>{nLands} lands in all, most decks run {LANDS}</span></h3>
          <ul className="flex flex-wrap gap-x-4 gap-y-2">{COLORS.map(c => (
            <li key={c} className="flex items-center"><button type="button" disabled={!pool.basics[c]} onClick={() => basic(c, -1)} aria-label={`One ${BASIC_OF[c]} less`} className="p-2.5 rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800 disabled:opacity-30"><Minus className="w-4 h-4" aria-hidden /></button><ManaIcon symbol={c} size={20} /><span className="w-7 text-center font-semibold tabular-nums">{pool.basics[c] ?? 0}</span><button type="button" onClick={() => basic(c, 1)} aria-label={`One ${BASIC_OF[c]} more`} className="p-2.5 rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800"><Plus className="w-4 h-4" aria-hidden /></button></li>
          ))}</ul>
          {size !== DECK_SIZE && count(pool.cards, "main") > 0 && count(pool.cards, "main") < DECK_SIZE && <button type="button" onClick={() => change(p => ({ basics: suggestBasics(p.cards) }), "filling up with basics")} className={`${neutralBtn} mt-2`}>Fill up to {DECK_SIZE} with basics</button>}
        </div>
        <Curve cards={main.map(d => d.card)} />
        {ready && texts && <Mix deck={main} ratings={rated} texts={texts} />}
      </div>
      {ready && <Forecast pool={pool} hope={hope} ratings={rated} texts={texts} />}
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
          <p className={`text-sm ${soft}`}>{pool.deck && <><strong className="text-paper-900 dark:text-paper-50">{pool.deck}</strong> · </>}{setName && `${setName} · `}{pool.kind} · {longDate(pool.on)}{pool.rounds.some(r => r.won + r.lost + r.drawn) && <> · <strong className="tabular-nums">{recordText(pool.rounds)}</strong></>}{pool.eventId && <> · <Link href={`/events/${pool.eventId}`} className="font-semibold text-sakura-700 dark:text-sakura-300 hover:underline">The event</Link></>}</p></div>
        <div className="flex gap-2"><button type="button" onClick={() => setDialog("edit")} className={neutralBtn}>Details</button>{last && <button type="button" onClick={undo} aria-label={`Undo ${last}`} className={neutralBtn}><Undo2 className="w-4 h-4" aria-hidden /> Undo</button>}</div>
      </header>
      {state === "failed" && <div className="flex flex-wrap items-center gap-2"><p role="status" className={`text-sm ${warm}`}>Kept on this phone. It will be saved when there is a connection.</p><button type="button" onClick={() => void save()} className={quietBtn}>Save now</button></div>}
      {problem && <Problem>{problem}</Problem>}
      {said && <p role="status" className={`text-sm font-semibold ${good}`}>{said}</p>}

      {others.length > 0 && <div className="flex flex-wrap items-center gap-2 text-sm"><p>{plural(count(others), "card")} in the deck {count(others) === 1 ? "wasn't" : "weren't"} in that scan: {names(others, 8)}.</p><button type="button" onClick={() => { change(p => ({ cards: outOfDeck(p.cards, others) }), "taking out what wasn't scanned"); setOthers(NONE); }} className={neutralBtn}>Take {count(others) === 1 ? "it" : "them"} out</button><button type="button" onClick={() => setOthers(NONE)} className={quietBtn}>Keep {count(others) === 1 ? "it" : "them"}</button></div>}
      {!total && pool.kind === "Draft" && <p>Scan what you drafted, then scan your deck by itself. You can also do the deck first and then only what&apos;s left over.</p>}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => { setInto("pool"); setMode("photo"); }} className={total ? neutralBtn : primaryBtn}><Camera className="w-4 h-4" aria-hidden /> {total ? "Another photo" : "Photo of the whole pool"}</button>
        <button type="button" onClick={() => { setInto("deck"); setMode("photo"); }} className={neutralBtn}><Camera className="w-4 h-4" aria-hidden /> Photo of my deck</button>
        <button type="button" onClick={() => { setInto("pool"); setMode("scan"); }} className={neutralBtn}><ScanLine className="w-4 h-4" aria-hidden /> Scan cards</button>
        <button type="button" onClick={() => setDialog("paste")} className={neutralBtn}><ClipboardPaste className="w-4 h-4" aria-hidden /> Type or paste</button>
      </div>

      {total > 0 && <>
        <Choices label="Show" options={[["build", "Build"], ["primer", "Primer"], ["practice", "Practice"], ["games", "Rounds"]] as const} value={tab} onPick={setTab} className="w-full sm:w-auto" />
        {tab === "build" && <>
          <div className="sticky top-0 md:top-16 z-20 -mx-4 px-4 py-2 md:mx-0 md:px-0 bg-paper-50/95 dark:bg-paper-950/95 flex items-center justify-between gap-3">
            <p className="tabular-nums"><strong className={`text-xl ${size === DECK_SIZE ? good : size > DECK_SIZE ? warm : ""}`}>{size}</strong><span className={soft}> of {DECK_SIZE} in the deck · {total} opened</span></p>
            <div className="lg:hidden"><Choices label="Side" options={[["pool", "Pool"], ["deck", "Deck"]] as const} value={side} onPick={setSide} /></div>
          </div>
          {advice ? <PoolAdvice pool={pool} set={Array.isArray(setCards.cards) ? setCards.cards : NO_CARDS} ratings={ratings} again={ratingsAgain} onClose={() => setAdvice(false)} onUse={(a, name) => {
            // A name given by hand stays as long as the deck keeps its colors
            change(p => ({ cards: withAdvice(p.cards, a), basics: a.basics, deck: p.deck && [...colorsOf(p.cards)].filter(c => c === c.toUpperCase()).sort().join() === [...a.colors].sort().join() ? p.deck : name }), "building a suggested deck");
            clearPulled(pool.id); setPulls(n => n + 1); setAdvice(false); setSide("deck"); setSaid("The deck is built, and you can name it. Undo brings your own back."); track("pool advice used", { colors: a.colors.length, splash: a.splash?.length ?? 0, from: ratings && typeof ratings !== "string" ? ratings.from : "none" }); }} />
            : total >= 30 && <button type="button" onClick={() => { setAdvice(true); setSaid(null); }} className={count(pool.cards, "main") ? neutralBtn : primaryBtn}><Wand2 className="w-4 h-4" aria-hidden /> Suggest a deck</button>}
          <div><Choices label="Show the cards as" options={[["pictures", "Pictures"], ["list", "List by color and cost"]] as const} value={view} onPick={v => { setView(v); keepLast("pool-view", v); track("pool view", { view: v }); }} className="min-h-11" /></div>
          <div className="grid lg:grid-cols-2 gap-8">{poolPane}{deckPane}</div>
          <KitCost key={pool.id} pool={pool} api={cardsApi} onPaid={paid => { change({ paid }); track("pool cost", { set: paid !== undefined }); }} />
          <div className={`p-4 flex flex-wrap items-center justify-between gap-3 ${panelCls}`}>
            {pool.kept ? <p className="text-sm">In your collection since {longDate(pool.kept.at)}, in <strong>{pool.kept.to}</strong>.</p> : <p className="text-sm">Keeping these cards? Put the whole pool in your collection when the event is over.</p>}
            <span className="flex flex-wrap gap-2"><Link href={`/decks/print?pool=${pool.id}`} className={neutralBtn}>Print the list</Link><button type="button" onClick={() => setDialog("keep")} className={pool.kept ? quietBtn : neutralBtn}>{pool.kept ? "Put them in again" : "Put in the collection"}</button></span>
          </div>
        </>}
        {tab === "primer" && <Primer deck={main} rest={rest} ratings={rated} texts={texts ?? (ready ? null : NO_TEXTS)} themes={themes} set={setCards.cards} again={setCards.again} />}
        {tab === "practice" && (size >= 7 ? <PracticeHands deck={deck} /> : <p>Put some cards in the deck first, then draw a hand here.</p>)}
        {tab === "games" && <Rounds pool={pool} deck={main} rest={rest} weakest={bench?.out ?? NONE} ratings={rated} texts={texts} themes={themes} set={Array.isArray(setCards.cards) ? setCards.cards : NO_CARDS} odds={hope?.game} aside={<Forecast pool={pool} hope={hope} ratings={rated} texts={texts} />} onNote={note => change({ note })} onChange={(rounds, what) => { change({ rounds }, what); if (what) track("pool round", { rounds: rounds.length }); }} />}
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
      {dialog === "paste" && <Paste onClose={() => setDialog(null)} deck={size > 0} onAdd={(c, missed, where) => { fill(c, where, "paste"); setProblem(missed.length ? `Not found: ${missed.join(", ")}` : null); setDialog(null); }} />}
      {dialog === "keep" && <Keep name={pool.name} paid={pool.paid} cards={pool.cards} again={!!pool.kept} api={cardsApi} onClose={() => setDialog(null)} onKept={to => { change({ kept: { at: todayDate(), to } }); track("pool kept", { cards: total }); }} />}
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

type Into = "pool" | "deck";
/** Whether what is scanned is the pool or the deck made of it */
function IntoChoice({ value, onPick, deck }: { value: Into; onPick: (v: Into) => void; /** There is a deck already */ deck: boolean }) {
  return <div><Choices label="These cards are" options={[["pool", "My pool"], ["deck", "Just my deck"]] as const} value={value} onPick={onPick} className="w-full sm:w-auto min-h-11" />
    <p className={`mt-1 text-sm ${soft}`}>{value === "deck" ? "Cards already in the pool move into the deck. Any that aren't are added to both." : deck ? "These are added to what's there. Leave out the cards already in your deck." : "Everything you opened or drafted."}</p></div>;
}
function Paste({ deck, onAdd, onClose }: { deck: boolean; onAdd: (c: BrewCard[], missed: string[], where: Into) => void; onClose: () => void }) {
  const [text, setText] = useState(""), [where, setWhere] = useState<Into>("pool"), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const go = async () => {
    const lines = parseDecklist(text);
    if (!lines.length) return setError("Type one card on each line, like: 1 Lightning Bolt");
    setBusy(true); setError(null);
    try { const { cards, missed } = await fromLines(lines, null); if (cards.length) return onAdd(cards, missed, where); setError("None of those cards were found. Check their names."); } catch { setError("The cards couldn't be looked up. Check your connection and try again."); }
    setBusy(false);
  };
  return <Dialog title="Type or paste cards" onClose={onClose} footer={<div className="flex justify-end"><button type="button" disabled={busy || !text.trim()} onClick={() => void go()} className={primaryBtn}>{busy ? "Looking them up…" : `Add to the ${where}`}</button></div>}>
    <div className="mb-4"><IntoChoice value={where} onPick={setWhere} deck={deck} /></div>
    <label htmlFor="pool-paste" className={labelCls}>One card on each line</label>
    <textarea id="pool-paste" rows={10} value={text} onChange={e => setText(e.target.value)} placeholder={"Lightning Bolt\n2 Giant Growth\n1 Plains (HOB) 272"} className={inputCls} />
    {error && <Problem>{error}</Problem>}
  </Dialog>;
}

function Keep({ name, paid, cards, again, api, onKept, onClose }: { /** For a new binder */ name: string; /** What all of it cost */ paid?: number; cards: BrewCard[]; again: boolean; api: CollectionApi; onKept: (to: string) => void; onClose: () => void }) {
  const store = useCollection(api), { binders, change, notice } = store, [to, setTo] = useState(""), [learned, setLearned] = useState(false), [error, setError] = useState<string | null>(null), [done, setDone] = useState<string | null>(null);
  const ids = [...new Set(cards.map(c => c.printing))].join();
  const rows = usePoolPrices(cards, true), price = worthOf(rows), [late, setLate] = useState(false);
  useEffect(() => { let gone = false; void learn(ids.split(",")).catch(() => {}).then(() => { if (!gone) setLearned(true); }); const t = setTimeout(() => setLate(true), 12_000); return () => { gone = true; clearTimeout(t); }; }, [ids]);
  // Without prices a cost that is known can still be shared, evenly
  const ready = learned && (!!rows || late), costs = ready && paid !== undefined ? costsOf(cards, paid, price) : null;
  const mine = ready ? forCollection(cards, known, todayDate(), c => (costs ? costs.get(costKey(c)) : price(c))) : [], n = mine.reduce((s, c) => s + c.q, 0), worth = cards.reduce((s, c) => s + (price(c) ?? 0) * c.qty, 0);
  const go = () => { const b = binders?.find(x => x.id === to); if (!b) return; const e = change([{ op: "add", to, cards: mine }], `Put ${plural(n, "card")} in ${b.binder}`); if (e) setError(e); else setDone(b.binder); };
  // Only noted on the pool once the collection hasn't refused it
  const refused = !!notice?.bad && !notice.late, close = () => { if (done && !refused) onKept(done); onClose(); };
  return <Dialog title="Put the pool in your collection" onClose={close} footer={<div className="flex justify-end">{done ? <button type="button" onClick={close} className={primaryBtn}>Done</button> : <button type="button" disabled={!to || !n} onClick={go} className={primaryBtn}>Put in {n ? plural(n, "card") : "the cards"}</button>}</div>}>
    <div className="space-y-4">
      {done && !refused ? <p role="status" className={`font-semibold ${good}`}>{plural(n, "card")} put in {done}.</p> : <>
        {again && <p className={warm}>These cards were put in before. Doing it again adds them a second time.</p>}
        {ready ? <p>{plural(n, "card")} worth {formatPrice(worth)} today, without the basics you added from the land box. {costs ? <>The {formatPrice(paid!)} you paid is shared over them by what each is worth.</> : <>Today&apos;s price is kept as what they cost you. To use what you paid for the kit, fill it in on the pool first.</>}</p> : <p role="status">Looking up today&apos;s prices…</p>}
        {ready && n < count(cards) && <Problem>{plural(count(cards) - n, "card")} couldn&apos;t be looked up and would be left out. Close this and try again with a connection.</Problem>}
        {binders && <BinderField label="Binder" binders={binders.filter(b => !isList(b))} value={to} onPick={setTo} onNew={named => { const id = newBinderId(named, binders.map(b => b.id)), e = change([{ op: "create", id, name: named }], `Made ${named.trim()}`); if (!e) setTo(id); return e; }} />}
        {binders && !to && !binders.some(b => b.binder.toLowerCase() === name.toLowerCase()) && <button type="button" onClick={() => { const id = newBinderId(name, binders.map(b => b.id)), e = change([{ op: "create", id, name }], `Made ${name}`); if (e) setError(e); else setTo(id); }} className={neutralBtn}><FolderPlus className="w-4 h-4" aria-hidden /> New binder called &ldquo;{name}&rdquo;</button>}
        {error && <Problem>{error}</Problem>}
      </>}
      {!done && <StoreNotice store={store} />}{done && refused && <Problem>That wasn&apos;t saved: {notice!.text}</Problem>}
    </div>
  </Dialog>;
}
