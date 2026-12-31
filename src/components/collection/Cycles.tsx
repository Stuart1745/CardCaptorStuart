"use client";

import React, { useMemo, useState } from "react";
import { Check, ChevronDown, Crown, Heart } from "lucide-react";
import { formatPrice } from "@/lib/cardPrices";
import { cycleFor, type Cycle, type StapleState } from "@/lib/staples";
import { ManaIcon } from "../ManaIcon";
import { neutralBtn, primaryBtn } from "../formStyles";
import { cardImage, plural, whole } from "./ui";
import { useOffers } from "./useStaples";

const soft = "text-paper-600 dark:text-paper-300", pink = "text-sakura-700 dark:text-sakura-300";
const COLORS = [["W", "White"], ["U", "Blue"], ["B", "Black"], ["R", "Red"], ["G", "Green"]] as const;

/** The land or mana rock cycles: which of each are owned and where, for all colors or for the colors of a new deck. */
export function Cycles({ kind, cycles, states, homeName, kept, onKeep, canWant, wanted, onWant, onGather, onOpen }: {
  kind: Cycle["kind"]; cycles: Cycle[]; states: ReadonlyMap<string, StapleState>; /** The staples binder's name */ homeName: string;
  /** Keys of the cycles that count as staples */ kept: string[]; onKeep: (k: string, on: boolean) => void;
  canWant: boolean; wanted: (o: string) => boolean; onWant: (l: StapleState[]) => void; onGather: (l: StapleState[]) => void; onOpen: (o: string) => void;
}) {
  const [colors, setColors] = useState(""), [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const mine = useMemo(() => cycles.filter(c => c.kind === kind).map(c => ({ c, list: cycleFor(c, colors).flatMap(s => states.get(s.o) ?? []) })).filter(x => x.list.length > 0), [cycles, kind, colors, states]);
  const isOpen = (k: string) => !!colors || opened.has(k), gone = (l: StapleState[]) => l.filter(x => x.at === "none");
  const { offers, priced, unpriced } = useOffers(useMemo(() => [...new Set(mine.filter(x => !!colors || opened.has(x.c.k)).flatMap(x => gone(x.list).map(s => s.s.n)))].join("|"), [mine, colors, opened]));
  const price = (x: StapleState) => { const p = offers.get(x.s.n)?.price; return p !== undefined ? formatPrice(p) : priced || unpriced ? "No price" : "…"; };
  const cards = [...new Map(mine.flatMap(x => x.list).map(x => [x.s.o, x])).values()], have = cards.filter(x => x.at !== "none").length, word = kind === "land" ? "land" : "mana rock";
  return (
    <>
      <fieldset className="mb-5">
        <legend className="block text-sm font-semibold text-paper-700 dark:text-paper-300 mb-1.5">Building a deck? Pick its colors</legend>
        <div className="flex flex-wrap gap-2">
          {COLORS.map(([k, n]) => { const on = colors.includes(k); return <button key={k} type="button" aria-pressed={on} aria-label={n} onClick={() => setColors(c => (on ? c.replace(k, "") : c + k))} className={`grid place-items-center w-12 h-12 rounded-xl border-2 ${on ? "border-sakura-500 bg-sakura-100 dark:bg-sakura-900/40" : "border-paper-200 dark:border-paper-700 opacity-70 hover:opacity-100"}`}><ManaIcon symbol={k} size={28} /></button>; })}
          {colors && <button type="button" onClick={() => setColors("")} className={`${neutralBtn} min-h-12`}>All colors</button>}
        </div>
      </fieldset>
      <p className="mb-4 text-lg font-semibold tabular-nums">You have {have} of {cards.length} {word}s{colors && " these colors can use"}</p>
      <ul className="rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 divide-y divide-paper-200 dark:divide-paper-800 mb-8 overflow-hidden">
        {mine.map(({ c, list }) => {
          const n = list.filter(x => x.at !== "none").length, on = isOpen(c.k), missing = gone(list), ask = missing.filter(x => !wanted(x.s.o)), free = list.filter(x => x.at === "free"), keep = kept.includes(c.k);
          const cost = missing.reduce((t, x) => t + (offers.get(x.s.n)?.price ?? 0), 0), head = (
            <><span className="flex-1 min-w-0"><span className="block font-semibold">{c.n}{keep && <Crown className={`inline w-4 h-4 ml-2 -mt-1 ${pink}`} aria-label="One of your staples" />}</span><span className={`block text-sm ${soft}`}>{c.about}</span></span>
              <span className="shrink-0 w-20 sm:w-32 text-right"><span className={`block text-sm tabular-nums ${n === list.length ? `font-semibold ${pink}` : ""}`}>{n === list.length ? `All ${n}` : `${n} of ${list.length}`}</span><span className="block h-1.5 mt-1 rounded-full bg-paper-200 dark:bg-paper-800 overflow-hidden"><span className="block h-full bg-sakura-400" style={{ width: `${(n / list.length) * 100}%` }} /></span></span></>
          );
          return (
            <li key={c.k}>
              <h2>{colors ? <span className="flex items-center gap-3 px-4 pt-4">{head}</span> : <button type="button" aria-expanded={on} onClick={() => setOpened(s => { const x = new Set(s); if (!x.delete(c.k)) x.add(c.k); return x; })} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-paper-50 dark:hover:bg-paper-800/50">{head}<ChevronDown className={`w-5 h-5 shrink-0 transition-transform ${on ? "rotate-180" : ""}`} aria-hidden /></button>}</h2>
              {on && (
                <div className="px-4 pb-5 pt-2">
                  <div className="flex flex-wrap gap-2 mb-4">
                    {canWant && ask.length > 0 && <button type="button" onClick={() => onWant(ask)} className={`${primaryBtn} min-h-11`}><Heart className="w-4 h-4" aria-hidden /> Want {ask.length === 1 ? "the missing one" : `the missing ${ask.length}`}{ask.length === missing.length && priced && cost > 0 && `, about ${whole(cost)}`}</button>}
                    {free.length > 0 && <button type="button" onClick={() => onGather(free)} className={`${neutralBtn} min-h-11`}><Check className="w-4 h-4" aria-hidden /> Move {plural(free.length, "card")} to {homeName}</button>}
                    <button type="button" aria-pressed={keep} onClick={() => onKeep(c.k, !keep)} className={`${neutralBtn} min-h-11`}><Crown className={`w-4 h-4 ${keep ? "fill-current" : ""}`} aria-hidden /> {keep ? "One of my staples" : "Make it one of my staples"}</button>
                  </div>
                  <ul className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-10 gap-x-3 gap-y-4">
                    {list.map(x => (
                      <li key={x.s.o} className="min-w-0"><button type="button" onClick={() => onOpen(x.s.o)} className="group block w-full text-left">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={cardImage(x.pull?.card.id ?? x.s.id, "small")} alt="" loading="lazy" className={`w-full aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800 ${x.at === "none" ? "opacity-50 grayscale group-hover:opacity-100 group-hover:grayscale-0" : ""}`} />
                        <span className="mt-1.5 block text-sm font-medium leading-snug group-hover:underline underline-offset-2">{x.s.n.split(" // ")[0]}</span>
                        <span className={`block text-xs ${x.at === "in" ? `font-semibold ${pink}` : soft}`}>{x.at === "in" ? "In the binder" : x.at === "none" ? `${price(x)}${wanted(x.s.o) ? ", wanted" : ""}` : `In ${x.where[0].binder}`}</span>
                      </button></li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
