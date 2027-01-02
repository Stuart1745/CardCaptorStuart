"use client";

// Everything opened as a short list: by color, each from cheap to dear, with its cost and a check on what is in
// the deck. A tap puts a card in the deck, or takes it out.

import React from "react";
import { Check, Eye } from "lucide-react";
import type { BrewCard } from "@/lib/brew";
import { poolLines } from "@/lib/pools";
import { Cost, good, soft } from "../brew/parts";

/** Look at a card from a line of a list */
export const LookButton = ({ name, onLook }: { name: string; onLook: (name: string) => void }) => <button type="button" onClick={() => onLook(name)} aria-label={`Look at ${name}`} className={`shrink-0 -mr-2 min-h-11 px-3 rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800 ${soft}`}><Eye className="w-4 h-4" aria-hidden /></button>;

export function PoolLines({ cards, only, onTurn, onLook }: { cards: BrewCard[]; /** Nothing but cards these colors can cast */ only: string[]; onTurn: (name: string) => void; onLook: (name: string) => void }) {
  const groups = poolLines(cards, only);
  return (
    <div data-quiet className="space-y-5">
      <p className={`text-sm ${soft}`}>Everything you opened. A check means it&apos;s in the deck. Tap a card to put it in or take it out.</p>
      {groups.map(g => <section key={g.shade}>
        <h3 className="font-semibold">{g.label} <span className={`font-normal tabular-nums ${soft}`}>{g.count}{g.main > 0 && `, ${g.main} in the deck`}</span></h3>
        <ul className="divide-y divide-paper-200 dark:divide-paper-800">{g.lines.map(l => <li key={l.name} className="flex items-center">
          <button type="button" aria-pressed={l.main === l.qty} aria-label={`${l.name}${l.qty > 1 ? `, ${l.qty} of them` : ""}: ${l.main ? l.main === l.qty ? "in the deck" : `${l.main} in the deck` : "not in the deck"}`} onClick={() => onTurn(l.name)} className="flex-1 min-w-0 min-h-11 py-1.5 flex items-center gap-2 text-left">
            <span className="w-7 shrink-0 font-bold tabular-nums text-sakura-700 dark:text-sakura-300">{l.qty > 1 && `${l.qty}x`}</span>
            <span className={`min-w-0 flex-1 leading-snug ${l.main ? "font-semibold" : ""}`}>{l.name}</span><Cost text={l.cost} size={20} />
            <span className={`w-10 shrink-0 flex justify-end text-sm font-semibold tabular-nums ${good}`}>{l.main === l.qty ? <Check aria-hidden className="w-5 h-5" /> : l.main > 0 && `${l.main} of ${l.qty}`}</span>
          </button>
          <LookButton name={l.name} onLook={onLook} />
        </li>)}</ul>
      </section>)}
      {!groups.length && <p className={soft}>No cards in the pool can be cast with just those colors.</p>}
    </div>
  );
}
