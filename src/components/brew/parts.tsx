"use client";

import React from "react";
import { Check, Layers, Plus } from "lucide-react";
import { pictureOf, stockOf, type Shelf } from "@/lib/brew";
import { formatPrice } from "@/lib/cardPrices";
import { splitSymbols, symbolImage } from "@/lib/cardSearch";

export const soft = "text-paper-600 dark:text-paper-300";
export const good = "text-emerald-700 dark:text-emerald-400", warm = "text-amber-800 dark:text-amber-300";
export const panelCls = "rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900";
export const frontOf = (name: string) => name.split(" // ")[0];
export const and = (l: string[]) => new Intl.ListFormat("en-US").format(l);

/** One of a few choices, side by side */
export function Choices<T extends string>({ label, options, value, onPick, className = "" }: { label: string; options: readonly (readonly [T, string])[]; value: T; onPick: (v: T) => void; className?: string }) {
  return (
    <div role="group" aria-label={label} className={`inline-flex rounded-lg border border-paper-200 dark:border-paper-700 p-0.5 bg-paper-50 dark:bg-paper-800 ${className}`}>
      {options.map(([v, l]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onPick(v)} className={`flex-1 px-3 py-1.5 text-sm font-medium whitespace-nowrap rounded-md transition-colors ${value === v ? "bg-white dark:bg-paper-900 text-paper-900 dark:text-paper-50 shadow-sm" : "text-paper-700 dark:text-paper-200"}`}>{l}</button>)}
    </div>
  );
}
/** A mana cost, small enough for a line of a list. Read out as text. */
export function Cost({ text, size = 15 }: { text?: string; size?: number }) {
  if (!text) return null;
  return (
    <span className="shrink-0 inline-flex items-center gap-px">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {splitSymbols(text.split(" // ")[0]).filter(p => p.symbol).map((p, i) => <img key={i} src={symbolImage(p.symbol!)} alt={p.text} width={size} height={size} style={{ width: size, height: size }} className="rounded-full" />)}
    </span>
  );
}
/** What the owner has of a card: free to use, or in a deck that is built */
export function Mine({ shelf, name, price }: { shelf: Shelf | null; name: string; price?: number }) {
  const s = stockOf(shelf, name);
  if (s?.free) return <span className={`font-semibold ${good}`}>You have {s.free}</span>;
  if (s?.decks.length) return <span title={`In ${and(s.decks)}`} className={`font-semibold ${warm}`}>In {s.decks[0]}{s.decks.length > 1 && ` +${s.decks.length - 1}`}</span>;
  return <>{price !== undefined ? formatPrice(price) : "No price"}</>;
}

/** A card to look at and add: used by the search, the suggestions and the combos */
export function Tile({ name, id, price, shelf, inDeck, note, onAdd, onOpen }: {
  name: string; /** Its printing; none while it is being looked up */ id?: string; price?: number; shelf: Shelf | null; inDeck: boolean; note?: string; onAdd: () => void; onOpen: () => void;
}) {
  return (
    <li className="min-w-0 flex flex-col">
      <button type="button" onClick={onOpen} aria-label={`About ${name}`} className="block w-full aspect-[488/680] rounded-[4.5%/3.2%] overflow-hidden bg-paper-200 dark:bg-paper-800 ring-1 ring-paper-900/10 dark:ring-white/10 hover:ring-2 hover:ring-sakura-500">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {id && <img src={pictureOf(id)} alt="" loading="lazy" className="w-full h-full object-cover" />}
      </button>
      <span className="mt-1.5 text-xs font-medium leading-snug line-clamp-2">{frontOf(name)}</span>
      <span className={`text-xs tabular-nums ${soft}`}><Mine shelf={shelf} name={name} price={price} /></span>
      {note && <span className={`text-[11px] leading-snug ${soft}`}>{note}</span>}
      <button type="button" onClick={onAdd} disabled={inDeck} aria-label={inDeck ? `${name} is in the deck` : `Add ${name}`} className={`mt-auto w-full min-h-10 inline-flex items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition-colors ${inDeck ? `${good} bg-transparent` : "bg-paper-100 dark:bg-paper-800 text-paper-800 dark:text-paper-100 hover:bg-paper-200 dark:hover:bg-paper-700"}`}>
        {inDeck ? <><Check className="w-4 h-4" aria-hidden /> In deck</> : <><Plus className="w-4 h-4" aria-hidden /> Add</>}
      </button>
    </li>
  );
}
export const tilesCls = "grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4 gap-x-2.5 gap-y-5";
export const Built = ({ children }: { children: React.ReactNode }) => <span className={`inline-flex items-center gap-1 ${warm}`}><Layers className="w-3.5 h-3.5 shrink-0" aria-hidden />{children}</span>;
