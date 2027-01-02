"use client";

// A limited deck in numbers: its curve, with what you play on your turn above the line and what you hold below it,
// and its mix of bombs, removal, evasion and the rest

import React from "react";
import type { BrewCard } from "@/lib/brew";
import { mixOf, twoCurves, type Slot } from "@/lib/poolMix";
import type { Ratings } from "@/lib/poolAdvice";
import { names, type Texts } from "@/lib/poolWhy";
import { good, soft, warm } from "../brew/parts";

const ROOM = 104;
export function Curve({ cards, heading: H = "h3" }: { cards: BrewCard[]; heading?: "h3" | "h4" }) {
  const c = twoCurves(cards); if (!c.plays && !c.holds) return null;
  const up = Math.max(1, ...c.play), down = Math.max(c.holds ? 1 : 0, ...c.hold), one = ROOM / (up + down), spells = cards.filter(x => !/\bLand\b/.test(x.type.split(" // ")[0])), n = spells.reduce((s, x) => s + x.qty, 0);
  return (
    <div>
      <H className="text-sm font-semibold">Mana curve <span className={`font-normal tabular-nums ${soft}`}>average {(spells.reduce((s, x) => s + x.cmc * x.qty, 0) / n).toFixed(1)}</span></H>
      <p className="mt-1 text-sm"><span aria-hidden className="inline-block mr-1.5 w-2.5 h-2.5 rounded-sm bg-[#E9509A]" /><strong className="tabular-nums">{c.plays}</strong> to play on your turn <span className={soft}>(creatures, enchantments, artifacts)</span></p>
      <ol className="my-1 grid grid-cols-8 gap-1 text-xs tabular-nums text-center">{c.play.map((v, i) => (
        <li key={i} aria-label={`${i}${i === 7 ? " or more" : ""} mana: ${v} played, ${c.hold[i]} held`}>
          <span aria-hidden className="flex flex-col justify-end" style={{ height: up * one + 16 }}>{v > 0 && <><span className="leading-4">{v}</span><span className="block rounded-t bg-[#E9509A]" style={{ height: v * one }} /></>}</span>
          <span aria-hidden className="block border-y border-paper-300 dark:border-paper-600 font-semibold leading-5">{i}{i === 7 && "+"}</span>
          {c.holds > 0 && <span aria-hidden className="flex flex-col" style={{ height: down * one + 16 }}>{c.hold[i] > 0 && <><span className="block rounded-b bg-[#2A78D6]" style={{ height: c.hold[i] * one }} /><span className="leading-4">{c.hold[i]}</span></>}</span>}
        </li>
      ))}</ol>
      <p className="text-sm"><span aria-hidden className="inline-block mr-1.5 w-2.5 h-2.5 rounded-sm bg-[#2A78D6]" /><strong className="tabular-nums">{c.holds}</strong> to hold for the right moment <span className={soft}>(instants and sorceries)</span></p>
    </div>
  );
}

/** Bombs, removal, evasion, aggression, duds */
export function Mix({ deck, ratings, texts, heading: H = "h3", source = true }: { deck: Slot[]; ratings: Ratings | null; texts: Texts; heading?: "h3" | "h4"; /** Say where it's from; once on a page is enough */ source?: boolean }) {
  const parts = mixOf(deck, ratings, texts);
  return (
    <div>
      <H className="text-sm font-semibold">The mix <span className={`font-normal ${soft}`}>bombs, removal, evasion, aggression, duds</span></H>
      <ul className="mt-1 divide-y divide-paper-200 dark:divide-paper-800">{parts.map(p => (
        <li key={p.letter} className="py-2 grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2 text-sm">
          <strong className={`text-xl leading-6 tabular-nums ${p.how === "good" ? good : p.how === "bad" ? warm : ""}`}>{p.n}</strong>
          <div><p><span className="font-semibold">{p.label}</span>{p.usual && <span className={soft}> · most decks have {p.usual[0]} to {p.usual[1]}</span>}{p.how !== "fine" && <span className={`font-semibold ${p.how === "good" ? good : warm}`}> · {p.letter === "D" ? (p.how === "good" ? "few" : "too many") : p.how === "good" ? "strong" : "short"}</span>}</p>
            <p>{p.say}</p>{p.cards.length > 0 && p.letter !== "A" && <p className={soft}>{names(p.cards, 8)}.</p>}</div>
        </li>
      ))}</ul>
      {source && <p className={`text-sm ${soft}`}>A card can count in more than one. What&apos;s usual, and what it&apos;s worth, comes from 285,000 sealed decks in the public <a href="https://www.17lands.com/public_datasets" target="_blank" rel="noreferrer" className="underline">17Lands</a> data.</p>}
    </div>
  );
}
