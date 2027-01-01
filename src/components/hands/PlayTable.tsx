"use client";

import React, { useEffect, useState } from "react";
import { BookOpen, Minus, MoreHorizontal, Plus, Undo2 } from "lucide-react";
import { addTokens, costOf, draw, isLand, isLeader, mark, move, nextTurn, openLands, play, reshuffle, tap, tokenNamed, zoneOf, type HandCard, type Practice, type Zone } from "@/lib/hands";
import { Dialog, plural } from "../collection/ui";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { CardButton, Face, grid, panelCls } from "./parts";

const small = "grid grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-2 sm:gap-3";
const soft = "text-paper-600 dark:text-paper-300";
const PLACES: [string, Zone, boolean, string][] = [["table", "table", false, "Battlefield"], ["hand", "hand", false, "Hand"], ["graveyard", "graveyard", false, "Graveyard"], ["exile", "exile", false, "Exile"], ["top", "library", true, "Top of library"], ["bottom", "library", false, "Bottom of library"], ["command", "command", false, "Command zone"]];
const PILES = [["graveyard", "Graveyard"], ["exile", "Exile"]] as const;
const COMMON = ["Treasure", "Clue", "Food", "Soldier 1/1", "Spirit 1/1", "Zombie 2/2", "Goblin 1/1", "Saproling 1/1", "Beast 3/3"];
type Sheet = "graveyard" | "exile" | "library" | "search" | "token" | { top: number[] };

/** The game once a hand is kept: one player's side of the table. */
export function PlayTable({ p, go, undo, again, children }: { children?: React.ReactNode; p: Practice; go: (to: Practice) => void; undo: (() => void) | null; again: () => void }) {
  const [open, setOpen] = useState<number | null>(null), [sheet, setSheet] = useState<Sheet | null>(null);
  const zone = open === null ? null : zoneOf(p, open), card = zone && p[zone].find(c => c.n === open);
  const lands = p.table.filter(c => isLand(c.card)), rest = p.table.filter(c => !isLand(c.card)), free = openLands(p).length;
  // What is done to a card closes it; the pile it was picked from stays open for the next one
  const act = (to: Practice) => { go(to); setOpen(null); };
  const field = (title: string, list: HandCard[], note?: string) => list.length > 0 && (
    <div className="mt-4 first-of-type:mt-3">
      <h3 className="text-sm font-semibold mb-2">{title} <span className={`font-normal tabular-nums ${soft}`}>({list.length}{note && `, ${note}`})</span></h3>
      <ul className={small}>{list.map(c => <li key={c.n}><OnTable c={c} onTap={() => go(tap(p, c.n))} onMore={() => setOpen(c.n)} /></li>)}</ul>
    </div>
  );

  return (
    <div className="grid gap-6 items-start lg:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-w-0 space-y-6">
        <section aria-labelledby="table-heading" className={`${panelCls} p-4 md:p-6`}>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <h2 id="table-heading" aria-live="polite" className="font-brand font-bold text-lg">{p.turn ? `Turn ${p.turn}` : "Before your first turn"}</h2>
            <div className="flex flex-wrap gap-x-5 gap-y-1"><LifeTotal who="You" life={p.life} onChange={by => go({ ...p, life: p.life + by })} /><LifeTotal who="Opponent" life={p.foe} onChange={by => go({ ...p, foe: p.foe + by })} /></div>
          </div>
          <p role="status" className="text-sm font-semibold">{p.foe <= 0 ? `Your opponent is out${p.turn ? ` on turn ${p.turn}` : ""}.` : ""}</p>
          {p.table.length ? <>{field("Nonlands", rest)}{field("Lands", lands, `${free} untapped`)}<p className={`mt-4 text-xs ${soft}`}>Tap a card to tap or untap it. The dots move it, count on it or copy it.</p></>
            : <p className={`py-8 text-center ${soft}`}>{p.turn ? "Nothing on the battlefield. Tap a card in your hand to play it." : "Start your first turn to draw and play."}</p>}
        </section>

        <section aria-labelledby="hand-heading">
          <h2 id="hand-heading" className="scroll-mt-4 md:scroll-mt-20 font-brand font-bold text-lg mb-3">Your hand <span className={`font-normal ${soft}`}>({p.hand.length})</span></h2>
          {p.hand.length ? <ul className={grid}>{p.hand.map(c => <li key={c.n}><CardButton c={c} onClick={() => setOpen(c.n)} label={c.card.name} /></li>)}</ul> : <p className={soft}>Your hand is empty.</p>}
        </section>

        <div className="sticky bottom-3 z-30 flex flex-wrap items-center gap-2 rounded-xl border border-paper-200 dark:border-paper-700 bg-white dark:bg-paper-900 shadow-lg p-2">
          <button type="button" onClick={() => go(nextTurn(p))} className={`${primaryBtn} min-h-11 grow sm:grow-0`}>Start turn {p.turn + 1}</button>
          {/* On a phone a full table pushes the hand off the screen */}
          <button type="button" onClick={() => document.getElementById("hand-heading")?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })} className={`${neutralBtn} min-h-11 lg:hidden tabular-nums`}>Hand {p.hand.length}</button>
          <button type="button" disabled={!p.library.length} onClick={() => go(draw(p, false))} className={`${neutralBtn} min-h-11`}>Draw</button>
          <button type="button" disabled={!undo} onClick={() => undo?.()} className={`${neutralBtn} min-h-11`}><Undo2 className="w-4 h-4" aria-hidden /> Undo</button>
        </div>
      </div>

      <div className="space-y-6">
      <section aria-labelledby="piles-heading" className={`${panelCls} p-5`}>
        <h2 id="piles-heading" className="font-brand font-bold text-lg mb-3">Off the table</h2>
        {p.command.length > 0 && <div className="mb-4"><h3 className="text-sm font-semibold mb-2">Command zone</h3><ul className="flex gap-3">{p.command.map(c => <li key={c.n} className="w-24"><CardButton c={c} onClick={() => setOpen(c.n)} label={c.card.name} /><p className={`mt-1 text-xs tabular-nums ${soft}`}>Costs {costOf(p, c)}</p></li>)}</ul></div>}
        <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">
          <button type="button" onClick={() => setSheet("library")} className={`${neutralBtn} min-h-11 !justify-between tabular-nums`}><span>Library</span> {p.library.length}</button>
          {PILES.map(([z, name]) => <button key={z} type="button" disabled={!p[z].length} onClick={() => setSheet(z)} className={`${neutralBtn} min-h-11 !justify-between tabular-nums`}><span>{name}</span> {p[z].length}</button>)}
          <button type="button" onClick={() => setSheet("token")} className={`${neutralBtn} min-h-11`}><Plus className="w-4 h-4" aria-hidden /> Make a token</button>
        </div>
        <button type="button" onClick={again} className={`${quietBtn} min-h-11 mt-2 -ml-3`}>New game</button>
      </section>
      {children}
      </div>

      {sheet === "library" && <LibraryDialog p={p} onClose={() => setSheet(null)} onTop={n => setSheet({ top: p.library.slice(0, n).map(c => c.n) })} onSearch={() => setSheet("search")} onShuffle={() => { go(reshuffle(p)); setSheet(null); }} onMill={n => { go(p.library.slice(0, n).reduce((g, c) => move(g, c.n, "graveyard"), p)); setSheet(null); }} />}
      {sheet === "search" && <Pile title="Your library" note="It's shuffled when you close this." cards={[...p.library].sort((a, b) => a.card.name.localeCompare(b.card.name))} onPick={setOpen} onClose={() => { go(reshuffle(p)); setSheet(null); }} />}
      {(sheet === "graveyard" || sheet === "exile") && <Pile title={sheet === "exile" ? "Exile" : "Graveyard"} cards={[...p[sheet]].reverse()} onPick={setOpen} onClose={() => setSheet(null)} />}
      {sheet && typeof sheet === "object" && <Pile title="The top of your library" note="First is the top card. Tap one to put it somewhere else; the rest stay as they are." cards={p.library.slice(0, sheet.top.length).filter(c => sheet.top.includes(c.n))} onPick={setOpen} onClose={() => setSheet(null)} />}
      {sheet === "token" && <TokenDialog onMake={(name, n) => { go(addTokens(p, tokenNamed(name), n)); setSheet(null); }} onClose={() => setSheet(null)} />}
      {card && zone && <CardSheet key={card.n} p={p} c={card} zone={zone} go={go} act={act} onClose={() => setOpen(null)} />}
    </div>
  );
}

function LifeTotal({ who, life, onChange }: { who: string; life: number; onChange: (by: number) => void }) {
  const btn = "inline-flex items-center justify-center w-11 h-11 rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800";
  return (
    <div className="flex items-center text-sm"><span className={soft}>{who}</span>
      <button type="button" onClick={() => onChange(-1)} aria-label={`${who}: lose 1 life`} className={btn}><Minus className="w-4 h-4" aria-hidden /></button>
      <output aria-label={`${who}: life`} className="min-w-8 text-center text-lg font-bold tabular-nums">{life}</output>
      <button type="button" onClick={() => onChange(1)} aria-label={`${who}: gain 1 life`} className={btn}><Plus className="w-4 h-4" aria-hidden /></button>
    </div>
  );
}

function OnTable({ c, onTap, onMore }: { c: HandCard; onTap: () => void; onMore: () => void }) {
  return (
    // Made-up tokens have typed names, which the owner's usage log must not get
    <div className="relative" data-quiet={c.token || undefined}>
      <div className={`transition-transform duration-150 motion-reduce:transition-none ${c.tapped ? "rotate-90 scale-[.72]" : ""}`}><CardButton c={c} on={!!c.tapped} onClick={onTap} label={`${c.card.name}${c.token ? ", token" : ""}${c.counters ? `, ${plural(c.counters, "counter")}` : ""}: tapped`} /></div>
      {!!c.counters && <span aria-hidden className="absolute left-1 bottom-1 min-w-6 rounded-full bg-paper-950 px-1.5 text-center text-sm font-bold tabular-nums text-white pointer-events-none">{c.counters}</span>}
      <button type="button" onClick={onMore} aria-label={`Move or change ${c.card.name}`} className="absolute -right-1 -top-1 grid place-items-center w-9 h-9"><span className="grid place-items-center w-7 h-7 rounded-full bg-paper-950/85 text-white"><MoreHorizontal className="w-4 h-4" aria-hidden /></span></button>
    </div>
  );
}

/** Whether a card with two names has a back of its own: split cards don't */
function useBack(c: HandCard) {
  const back = c.card.name.includes(" // ") && c.card.image?.includes("/front/") ? c.card.image.replace("/front/", "/back/") : null;
  const [there, setThere] = useState(false);
  useEffect(() => { if (!back) return; const i = new Image(); i.onload = () => setThere(true); i.src = back; return () => { i.onload = null; }; }, [back]);
  return there;
}

function CardSheet({ p, c, zone, go, act, onClose }: { p: Practice; c: HandCard; zone: Zone; go: (to: Practice) => void; act: (to: Practice) => void; onClose: () => void }) {
  const back = useBack(c), cost = costOf(p, c), free = openLands(p).length, mine = zone === "hand" || zone === "command", pays = cost > 0 && free >= cost;
  const verb = zone === "command" ? "Cast it" : "Play it", places = PLACES.filter(([, to,, label]) => (to !== zone || zone === "library") && !(mine && to === "table") && (to !== "command" || isLeader(c)) && !(c.token && label));
  return (
    <Dialog title={c.card.name} onClose={onClose} footer={mine ? (
      <div className="flex flex-wrap items-center justify-end gap-2">
        {cost > 0 && !pays && <p className={`mr-auto text-sm tabular-nums ${soft}`}>Costs {cost}; you have {plural(free, "untapped land")}.</p>}
        {pays && <button type="button" onClick={() => act(play(p, c.n))} className={`${neutralBtn} min-h-11`}>{verb} without tapping</button>}
        <button type="button" onClick={() => act(play(p, c.n, pays ? cost : 0))} className={`${primaryBtn} min-h-11`}>{pays ? `${verb}, tap ${plural(cost, "land")}` : verb}</button>
      </div>) : undefined}>
      <div data-quiet={c.token || undefined} className="grid gap-5 sm:grid-cols-[13rem_minmax(0,1fr)]">
        <div className="mx-auto w-full max-w-[13rem] aspect-[488/680] rounded-[4.5%/3.2%] overflow-hidden bg-paper-200 dark:bg-paper-800"><Face c={c} /></div>
        <div>
          {zone === "table" && (
            <div className="mb-4">
              <div className="flex items-center gap-2"><span className="text-sm font-semibold mr-auto">Counters</span>
                <button type="button" disabled={!c.counters} onClick={() => go(mark(p, c.n, x => ({ counters: (x.counters ?? 0) - 1 })))} aria-label="One counter less" className={`${neutralBtn} w-11 h-11`}><Minus className="w-4 h-4" aria-hidden /></button>
                <output aria-label="Counters" className="min-w-8 text-center font-bold tabular-nums">{c.counters ?? 0}</output>
                <button type="button" onClick={() => go(mark(p, c.n, x => ({ counters: (x.counters ?? 0) + 1 })))} aria-label="One counter more" className={`${neutralBtn} w-11 h-11`}><Plus className="w-4 h-4" aria-hidden /></button>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => act(addTokens(p, c.card))} className={`${neutralBtn} min-h-11`}>Make a token copy</button>
                {back && <button type="button" onClick={() => go(mark(p, c.n, x => ({ turned: !x.turned })))} className={`${neutralBtn} min-h-11`}>Turn it over</button>}
                {c.token && <button type="button" onClick={() => act(move(p, c.n, "exile"))} className={`${neutralBtn} min-h-11`}>Remove it</button>}
              </div>
            </div>
          )}
          {places.length > 0 && <><h3 className="text-sm font-semibold mb-2">Move it to</h3>
            <div className="grid grid-cols-2 gap-2">{places.map(([id, to, top, label]) => <button key={id} type="button" onClick={() => act(move(p, c.n, to, top))} className={`${neutralBtn} min-h-11`}>{label}</button>)}</div></>}
        </div>
      </div>
    </Dialog>
  );
}

function Pile({ title, note, cards, onPick, onClose }: { title: string; note?: string; cards: HandCard[]; onPick: (n: number) => void; onClose: () => void }) {
  return (
    <Dialog title={title} wide onClose={onClose} footer={<div className="flex justify-end"><button type="button" onClick={onClose} className={`${primaryBtn} min-h-11`}>Done</button></div>}>
      {note && <p className={`mb-4 text-sm ${soft}`}>{note}</p>}
      {cards.length ? <ul className={grid}>{cards.map(c => <li key={c.n}><CardButton c={c} onClick={() => onPick(c.n)} label={c.card.name} /></li>)}</ul> : <p className={soft}>No cards left here.</p>}
    </Dialog>
  );
}

function LibraryDialog({ p, onClose, onTop, onSearch, onShuffle, onMill }: { p: Practice; onClose: () => void; onTop: (n: number) => void; onSearch: () => void; onShuffle: () => void; onMill: (n: number) => void }) {
  const [n, setN] = useState(1), left = p.library.length, row = `${neutralBtn} min-h-11 w-full`;
  return (
    <Dialog title="Library" onClose={onClose}>
      {left ? <>
        <label className="flex items-center justify-between gap-3 text-sm font-semibold">Cards from the top
          <select value={n} onChange={e => setN(Number(e.target.value))} className={`${inputCls} !w-auto`}>{Array.from({ length: Math.min(10, left) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
        </label>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => onTop(n)} className={row}>Look at {n === 1 ? "it" : "them"}</button>
          <button type="button" onClick={() => onMill(n)} className={row}>Into the graveyard</button>
        </div>
        <div className="mt-5 pt-5 border-t border-paper-100 dark:border-paper-800 grid grid-cols-2 gap-2">
          <button type="button" onClick={onSearch} className={row}><BookOpen className="w-4 h-4" aria-hidden /> Search all {left}</button>
          <button type="button" onClick={onShuffle} className={row}>Shuffle</button>
        </div>
      </> : <p>Your library is empty.</p>}
    </Dialog>
  );
}

function TokenDialog({ onMake, onClose }: { onMake: (name: string, n: number) => void; onClose: () => void }) {
  const [name, setName] = useState(""), [n, setN] = useState(1);
  return (
    <Dialog title="Make a token" onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); if (name.trim()) onMake(name.trim(), n); }} className="space-y-4">
        <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-3">
          <div><label htmlFor="token-name" className={labelCls}>Name</label><input id="token-name" value={name} onChange={e => setName(e.target.value)} maxLength={40} autoComplete="off" placeholder="Soldier 1/1" className={inputCls} /></div>
          <div><label htmlFor="token-many" className={labelCls}>How many</label><select id="token-many" value={n} onChange={e => setN(Number(e.target.value))} className={inputCls}>{Array.from({ length: 20 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></div>
        </div>
        <div className="flex flex-wrap gap-2">{COMMON.map(t => <button key={t} type="button" aria-pressed={name === t} onClick={() => setName(t)} className={`${neutralBtn} min-h-11 ${name === t ? "ring-2 ring-sakura-500" : ""}`}>{t}</button>)}</div>
        <div className="flex justify-end"><button type="submit" disabled={!name.trim()} className={`${primaryBtn} min-h-11`}>Make {n === 1 ? "it" : n}</button></div>
      </form>
    </Dialog>
  );
}
