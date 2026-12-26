"use client";

import React, { useMemo, useState } from "react";
import { Undo2 } from "lucide-react";
import type { Deck } from "@/lib/decks";
import { chance, draw, HAND, isLand, jobsOf, keep, libraryOf, mulligan, newHand, play, takeBack, toBottom, type HandCard, type Practice } from "@/lib/hands";
import { Dialog, plural } from "../collection/ui";
import { inputCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";

const pct = (p: number) => (p > 0 && p < 0.01 ? "under 1%" : p > 0.99 && p < 1 ? "over 99%" : `${Math.round(p * 100)}%`);
const grid = "grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2 sm:gap-3";

function CardButton({ c, picked, onClick, label }: { c: HandCard; picked?: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={picked} aria-label={label}
      className={`relative w-full aspect-[488/680] rounded-[4.5%/3.2%] overflow-hidden bg-paper-200 dark:bg-paper-800 shadow-sm ring-1 ring-paper-900/10 dark:ring-white/10 hover:ring-2 hover:ring-sakura-500 transition-[opacity,box-shadow] duration-150 ${picked ? "opacity-50 !ring-4 !ring-sakura-500" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {c.card.image ? <img src={c.card.image} alt="" className="w-full h-full object-cover" /> : <span className="flex h-full items-center p-2 text-sm font-semibold">{c.card.name}</span>}
    </button>
  );
}

/** Shuffle up a deck: opening hands, mulligans, and draws to see how it plays out. */
export function PracticeHands({ deck }: { deck: Deck }) {
  const [p, setP] = useState<Practice>(() => newHand(deck));
  const [bottom, setBottom] = useState<number[]>([]);
  const [open, setOpen] = useState<HandCard | null>(null);
  const [turn, setTurn] = useState(4);
  const owed = toBottom(p.mulligans, deck), next = toBottom(p.mulligans + 1, deck);
  const lands = p.hand.filter(c => isLand(c.card)).length;
  const go = (to: Practice) => { setP(to); setBottom([]); setOpen(null); };
  const tap = (c: HandCard) => (p.step === "bottom" ? setBottom(b => (b.includes(c.n) ? b.filter(n => n !== c.n) : b.length < owed ? [...b, c.n] : b)) : setOpen(c));
  const inHand = !!open && p.hand.includes(open);

  return (
    <div className="grid gap-6 items-start lg:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-w-0">
        <section aria-labelledby="hand-heading" className="bg-white dark:bg-paper-900 rounded-2xl border border-paper-200 dark:border-paper-800 shadow-sm p-4 md:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-4">
            <h2 id="hand-heading" className="font-brand font-bold text-lg">{p.step === "playing" ? (p.turn ? `Turn ${p.turn}` : "Your hand") : p.mulligans ? `Mulligan ${p.mulligans}` : "Opening hand"}</h2>
            <p aria-live="polite" className="text-sm tabular-nums text-paper-600 dark:text-paper-300">{plural(p.hand.length, "card")}: {plural(lands, "land")}, {plural(p.hand.length - lands, "spell")}</p>
          </div>
          {p.hand.length > 0
            ? <ul className={grid}>{p.hand.map(c => <li key={c.n}><CardButton c={c} picked={bottom.includes(c.n)} onClick={() => tap(c)} label={p.step === "bottom" ? `Put ${c.card.name} on the bottom` : c.card.name} /></li>)}</ul>
            : <p className="py-8 text-center text-paper-600 dark:text-paper-300">Your hand is empty.</p>}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {p.step === "opening" && <>
              <button type="button" onClick={() => (owed ? setP({ ...p, step: "bottom" }) : go(keep(p)))} className={primaryBtn}>Keep</button>
              <button type="button" disabled={next >= HAND} onClick={() => go(mulligan(p))} className={neutralBtn}>Mulligan</button>
              <p className="text-sm text-paper-600 dark:text-paper-300">{owed ? `Keeping this puts ${plural(owed, "card")} on the bottom.` : next ? "A mulligan costs a card." : "The first mulligan is free."}</p>
            </>}
            {p.step === "bottom" && <>
              <button type="button" disabled={bottom.length !== owed} onClick={() => go(keep(p, bottom))} className={primaryBtn}>Put {owed} on the bottom</button>
              <button type="button" onClick={() => { setP({ ...p, step: "opening" }); setBottom([]); }} className={quietBtn}>Back</button>
              <p aria-live="polite" className="text-sm text-paper-600 dark:text-paper-300">{bottom.length < owed ? `Tap ${owed - bottom.length} more.` : "Ready."}</p>
            </>}
            {p.step === "playing" && <>
              <button type="button" disabled={!p.library.length} onClick={() => go(draw(p, true))} className={primaryBtn}>Draw for turn {p.turn + 1}</button>
              <button type="button" disabled={!p.library.length} onClick={() => go(draw(p, false))} className={neutralBtn}>Draw an extra card</button>
              <button type="button" onClick={() => go(newHand(deck))} className={quietBtn}>New hand</button>
            </>}
          </div>
        </section>
        {p.table.length > 0 && (
          <section aria-labelledby="table-heading" className="mt-6">
            <h2 id="table-heading" className="font-brand font-bold text-lg mb-3">Played <span className="font-normal text-paper-500 dark:text-paper-400">({p.table.length})</span></h2>
            <ul className={grid}>{p.table.map(c => <li key={c.n}><CardButton c={c} onClick={() => setOpen(c)} label={c.card.name} /></li>)}</ul>
          </section>
        )}
      </div>

      <Odds deck={deck} turn={turn} onTurn={setTurn} />

      {open && (
        <Dialog title={open.card.name} onClose={() => setOpen(null)} footer={p.step === "playing" ? <div className="flex justify-end">{inHand
          ? <button type="button" onClick={() => go(play(p, open.n))} className={primaryBtn}>Play it</button>
          : <button type="button" onClick={() => go(takeBack(p, open.n))} className={neutralBtn}><Undo2 className="w-4 h-4" aria-hidden /> Back to hand</button>}</div> : undefined}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {open.card.image ? <img src={open.card.image.replace("/normal/", "/large/")} alt={open.card.name} className="mx-auto w-full max-w-[20rem] aspect-[488/680] rounded-[4.5%/3.2%]" /> : <p>{open.card.type}</p>}
        </Dialog>
      )}
    </div>
  );
}

function Odds({ deck, turn, onTurn }: { deck: Deck; turn: number; onTurn: (n: number) => void }) {
  const size = useMemo(() => libraryOf(deck).length, [deck]);
  const lands = useMemo(() => libraryOf(deck).filter(c => isLand(c.card)).length, [deck]);
  const jobs = useMemo(() => jobsOf(deck).slice(0, 8), [deck]);
  const row = (what: string, p: number, note?: number) => (
    <li key={what} className="flex items-baseline justify-between gap-3"><span className="min-w-0">{what}{note !== undefined && <span className="text-paper-500 dark:text-paper-400 tabular-nums"> ({note})</span>}</span><span className="shrink-0 font-semibold tabular-nums">{pct(p)}</span></li>
  );
  return (
    <aside aria-labelledby="odds-heading" className="bg-white dark:bg-paper-900 rounded-2xl border border-paper-200 dark:border-paper-800 shadow-sm p-5 text-sm">
      <h2 id="odds-heading" className="font-brand font-bold text-lg mb-3">The odds</h2>
      <h3 className="font-semibold mb-1.5">Lands in the first seven</h3>
      <ul className="space-y-1">{row("0 or 1", chance(size, lands, HAND, 0, 1))}{row("2 to 4", chance(size, lands, HAND, 2, 4))}{row("5 or more", chance(size, lands, HAND, 5))}</ul>
      <div className="mt-4 pt-4 border-t border-paper-100 dark:border-paper-800">
        <label className="flex items-center justify-between gap-3 font-semibold">Drawn by turn
          <select value={turn} onChange={e => onTurn(Number(e.target.value))} className={`${inputCls} !w-auto !py-1`}>{Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
        </label>
        <ul className="mt-2 space-y-1">
          {row(`${plural(turn, "land")}${turn > 1 ? " or more" : ""}`, chance(size, lands, HAND + turn, turn), lands)}
          {jobs.map(j => row(j.job, chance(size, j.cards, HAND + turn, 1), j.cards))}
        </ul>
        <p className="mt-3 text-xs text-paper-600 dark:text-paper-300">Without mulligans, drawing a card every turn. For everything but lands, the chance of at least one. In brackets: how many the deck has.</p>
      </div>
    </aside>
  );
}
