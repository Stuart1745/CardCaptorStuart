"use client";

import React, { useId, useState } from "react";
import { ArrowLeft, Plus, X } from "lucide-react";
import type { Deck } from "@/lib/decks";
import { MOST, STARTS, canTurn, type Who } from "@/lib/life";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";

export interface Setup { who: Who[]; start: number; sides: boolean }
const NOBODY: Who = { name: "", deck: "" };

/** The commander's art, and whether there are two of them */
function fromDeck(d: Deck): Omit<Who, "name"> {
  const lead = (d.cards ?? []).filter(c => c.board === "commander"), image = lead[0]?.image ?? d.thumbnail;
  return { deck: d.name, deckId: d.id, two: lead.length > 1, art: image?.startsWith("https://cards.scryfall.io/") ? image.replace(/\/(small|normal|large|png)\//, "/art_crop/").replace(/\.png/, ".jpg") : undefined };
}

/** Who is playing, where they sit and what everyone starts at. */
export function SetupGame({ before, decks, running, onStart, onBack }: { before: Setup | null; decks: Deck[]; running: boolean; onStart: (s: Setup) => void; onBack: () => void }) {
  const id = useId();
  const [who, setWho] = useState<Who[]>(before?.who ?? Array.from({ length: 4 }, () => NOBODY));
  const [start, setStart] = useState(before?.start ?? 40), [sides, setSides] = useState(before?.sides ?? true);
  const set = (i: number, v: Partial<Who>) => setWho(l => l.map((w, k) => (k === i ? { ...w, ...v } : w)));
  const chosen = (on: boolean) => `${neutralBtn} ${on ? "!bg-sakura-100 dark:!bg-sakura-950 !text-sakura-800 dark:!text-sakura-200 ring-2 ring-inset ring-sakura-500" : ""}`;
  return (
    <main className="flex-1 bg-transparent p-4 md:p-8">
      <div className="max-w-2xl mx-auto">
        <button type="button" onClick={onBack} className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> {running ? "Back to the game" : "Decks"}</button>
        <h1 className="text-3xl font-brand font-bold mb-2"><span className="washi">Life counter</span></h1>
        <p className="mb-6 text-paper-600 dark:text-paper-300">Lay the phone in the middle of the table. Tap a side of your total to change it by one, or hold for ten.</p>
        <form className="space-y-6" onSubmit={e => { e.preventDefault(); onStart({ who: who.map(w => ({ ...w, name: w.name.trim() })), start, sides }); }}>
          <fieldset>
            <legend className={labelCls}>Players, clockwise around the table</legend>
            <ul className="space-y-3">
              {who.map((w, i) => (
                <li key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 items-center">
                  <input aria-label={`Player ${i + 1}`} placeholder={`Player ${i + 1}`} value={w.name} maxLength={40} autoComplete="off" autoCapitalize="words" onChange={e => set(i, { name: e.target.value })} className={inputCls} />
                  <select aria-label={`${w.name || `Player ${i + 1}`}'s deck`} value={w.deckId ?? ""} onChange={e => { const d = decks.find(x => x.id === e.target.value); set(i, d ? fromDeck(d) : { deck: "", deckId: undefined, art: undefined, two: false }); }} className={inputCls}>
                    <option value="">Any deck</option>
                    {w.deckId && !decks.some(d => d.id === w.deckId) && <option value={w.deckId}>{w.deck}</option>}
                    {decks.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                  <button type="button" disabled={who.length <= 2} onClick={() => setWho(l => l.filter((_, k) => k !== i))} aria-label={`Take out ${w.name || `player ${i + 1}`}`} className={`${quietBtn} !px-2`}><X className="w-4 h-4" aria-hidden /></button>
                  {!w.deckId && <label className="col-span-full -mt-1 flex w-fit items-center gap-2 py-1 text-sm cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={!!w.two} onChange={e => set(i, { two: e.target.checked })} /> Two commanders</label>}
                </li>
              ))}
            </ul>
            {who.length < MOST && <button type="button" onClick={() => setWho(l => [...l, NOBODY])} className={`${quietBtn} -ml-3 mt-2`}><Plus className="w-4 h-4" aria-hidden /> Another player</button>}
          </fieldset>
          <div role="group" aria-labelledby={`${id}-start`}><p id={`${id}-start`} className={labelCls}>Starting life</p><div className="flex flex-wrap gap-2">{STARTS.map(n => <button key={n} type="button" aria-pressed={start === n} onClick={() => setStart(n)} className={chosen(start === n)}>{n}</button>)}</div></div>
          {canTurn(who.length) && <div role="group" aria-labelledby={`${id}-sit`}><p id={`${id}-sit`} className={labelCls}>Totals face</p><div className="flex flex-wrap gap-2"><button type="button" aria-pressed={sides} onClick={() => setSides(true)} className={chosen(sides)}>The long sides of the phone</button><button type="button" aria-pressed={!sides} onClick={() => setSides(false)} className={chosen(!sides)}>The two ends</button></div></div>}
          {running && <p className="text-sm">Starting a new game clears the one on the table.</p>}
          <button type="submit" className={primaryBtn}>Start the game</button>
        </form>
      </div>
    </main>
  );
}
