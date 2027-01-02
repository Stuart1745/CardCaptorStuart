"use client";

// A deck as a short list, to pull it out of the pile of real cards: by color, each from cheap to dear, with its
// cost. In the pool's own deck a tap ticks a card off.

import React, { useState } from "react";
import { Check } from "lucide-react";
import type { BrewCard } from "@/lib/brew";
import { keepLast, lastSeen } from "@/lib/lastSeen";
import { deckLines, linesOf, type Basics, type Line } from "@/lib/pools";
import type { Side } from "@/lib/poolSide";
import { names } from "@/lib/poolWhy";
import { Cost, good, soft } from "../brew/parts";
import { quietBtn } from "../formStyles";
import { LookButton } from "./PoolLines";

const place = (id: string) => `pulled-${id}`;
/** A new deck is pulled from the start */
export const clearPulled = (id: string) => keepLast(place(id), []);

/** `ticks`: the pool whose ticks are kept in this browser. Left out, nothing can be ticked. `onLook`: open a card. */
export function BuildList({ cards, basics, side, ticks, onLook }: { cards: BrewCard[]; basics: Basics; side?: Side | null; ticks?: string; onLook?: (name: string, board: BrewCard["board"]) => void }) {
  const [pulled, setPulled] = useState<string[]>(() => (ticks && lastSeen<string[]>(place(ticks))) || []);
  const groups = deckLines(cards, basics), extra = (side?.groups ?? []).map(g => ({ when: g.when, lines: linesOf(g.cards.map(c => ({ ...c, qty: 1 }))) }));
  const all = groups.flatMap(g => g.lines), total = all.reduce((n, l) => n + l.qty, 0), got = all.reduce((n, l) => n + (pulled.includes(l.name) ? l.qty : 0), 0);
  const put = (l: string[]) => { setPulled(l); if (ticks) keepLast(place(ticks), l); };
  const row = (l: Line, key: string) => {
    const on = !!ticks && pulled.includes(key), what = <><span className={`w-7 shrink-0 font-bold tabular-nums ${on ? "" : "text-sakura-700 dark:text-sakura-300"}`}>{l.qty > 1 && `${l.qty}x`}</span><span className={`min-w-0 flex-1 leading-snug ${on ? "line-through" : ""}`}>{l.name}</span><Cost text={l.cost} size={ticks ? 20 : 17} /></>;
    return <li key={key} className="break-inside-avoid flex items-center">{ticks
      ? <button type="button" aria-pressed={on} onClick={() => put(on ? pulled.filter(x => x !== key) : [...pulled, key])} className={`flex-1 min-w-0 min-h-11 py-1.5 flex items-center gap-2 text-left ${on ? soft : ""}`}>{what}<Check aria-hidden className={`w-4 h-4 shrink-0 ${on ? good : "invisible"}`} /></button>
      : <span className="flex-1 min-w-0 py-1 flex items-center gap-2 text-sm">{what}</span>}{onLook && (key !== l.name || cards.some(c => c.name.split(" // ")[0] === l.name) ? <LookButton name={l.name} onLook={n => onLook(n, key === l.name ? "main" : "sideboard")} /> : <span aria-hidden className="w-8 shrink-0" />)}</li>;
  };
  const rows = "divide-y divide-paper-200 dark:divide-paper-800";
  return (
    <div data-quiet className={ticks ? "space-y-5" : "space-y-4"}>
      {ticks && total > 0 && <div className="flex items-center justify-between gap-3 min-h-11"><p className="text-sm tabular-nums">{got ? <><strong className={got === total ? good : ""}>{got}</strong> of {total} pulled</> : <span className={soft}>Tap a card once you have pulled it.</span>}</p>{pulled.length > 0 && <button type="button" onClick={() => put([])} className={quietBtn}>Clear ticks</button>}</div>}
      {groups.map(g => <section key={g.shade}><h3 className="font-semibold">{g.label} <span className={`font-normal tabular-nums ${soft}`}>{g.count}</span></h3><ul className={rows}>{g.lines.map(l => row(l, l.name))}</ul></section>)}
      {extra.length > 0 && <section className="pt-4 border-t-2 border-paper-300 dark:border-paper-700 space-y-4"><h3 className="text-lg font-brand font-bold">Sideboard</h3>
        {extra.map(g => <div key={g.when}><h4 className="text-sm font-semibold">{g.when}</h4><ul className={rows}>{g.lines.map(l => row(l, `side: ${l.name}`))}</ul></div>)}
        {ticks && side!.out.length > 0 && <p className={`text-sm ${soft}`}>To make room, take out one of your weakest: {names(side!.out)}.</p>}</section>}
    </div>
  );
}
