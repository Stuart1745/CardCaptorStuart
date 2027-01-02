"use client";

// How to play the deck against the others: what to hold back, and what to expect of every color and every pair

import React from "react";
import type { BrewCard } from "@/lib/brew";
import type { Ratings } from "@/lib/poolAdvice";
import type { Slot } from "@/lib/poolMix";
import { bringIn, holdBack } from "@/lib/poolPrimer";
import { colorWords, names, type Archetype, type Texts } from "@/lib/poolWhy";
import { DO, pairings, watchColor, type ColorWatch, type Pairing, type SetCard } from "@/lib/setCards";
import { Problem } from "../collection/ui";
import { panelCls, soft } from "../brew/parts";
import { neutralBtn } from "../formStyles";
import { Colors } from "./PoolList";

const upper = (t: string) => t[0].toUpperCase() + t.slice(1);
const KIND = { removal: "removal", trick: "trick", counter: "counter", flash: "creature", sweeper: "sweeper" } as const;
const Name = ({ c, what }: { c: SetCard; what?: string }) => <>{c.n}{(what || "RM".includes(c.r)) && <span className={soft}> ({[what, "RM".includes(c.r) && "rare"].filter(Boolean).join(", ")})</span>}</>;
const list = (l: { card: SetCard; what?: string }[], most = 6) => <>{l.slice(0, most).map((x, i) => <React.Fragment key={x.card.id}>{i > 0 && "; "}<Name c={x.card} what={x.what} /></React.Fragment>)}{l.length > most && `; and ${l.length - most} more`}</>;

/** What of this deck to keep for later, and for what */
export function HoldBack({ deck, ratings, texts, set, heading: H = "h3" }: { deck: Slot[]; ratings: Ratings | null; texts: Texts; set: SetCard[]; heading?: "h3" | "h4" }) {
  const l = holdBack(deck, ratings, texts, set); if (!l.length) return null;
  return <div><H className={H === "h3" ? "text-lg font-brand font-bold mb-2" : "text-sm font-semibold mb-1"}>What to hold back</H>
    <dl className={`text-sm ${H === "h3" ? "grid md:grid-cols-2 gap-x-8 gap-y-3" : "space-y-2"}`}>{l.map(h => <div key={h.title}><dt className="font-semibold">{h.title}</dt><dd>{h.cards.length > 0 && <span className="block font-medium text-sakura-700 dark:text-sakura-300">{names(h.cards, 10)}</span>}{h.say}</dd></div>)}</dl></div>;
}

/** One color of theirs: what it can do with mana open, and its cards to fear */
export function ColorPart({ w }: { w: ColorWatch }) {
  return <div className="space-y-1.5 text-sm">
    {w.open.length ? <dl className="space-y-1">{w.open.map(o => <div key={o.mana} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2"><dt className="font-semibold tabular-nums">{o.mana}{o.mana === 5 && "+"} open</dt><dd>{list(o.cards.map(x => ({ card: x.card, what: KIND[x.kind] })))}</dd></div>)}</dl> : <p>Almost nothing at instant speed, so attack without fear.</p>}
    {w.sweepers.length > 0 && <p><strong>Clears the table:</strong> {list(w.sweepers.map(card => ({ card })))}</p>}
    {w.threats.length > 0 && <p><strong>Save an answer for:</strong> {list(w.threats.map(card => ({ card })))}</p>}
  </div>;
}
/** One pair of theirs, and what to do about it with this deck */
export function PairPart({ p, bring }: { p: Pairing; bring: BrewCard[] }) {
  return <div className="space-y-1.5 text-sm">
    {p.theme && <p>{p.theme.desc}</p>}
    {p.styles.map(s => <p key={s}>{DO[s]}</p>)}
    {p.signs.length > 0 && <p><strong>You&apos;ll know it by:</strong> {list(p.signs.map(card => ({ card })))}</p>}
    {p.threats.length > 0 && <p><strong>Its best:</strong> {list(p.threats.map(card => ({ card })))}</p>}
    {bring.length > 0 && <p><strong>Worth bringing in:</strong> {names(bring)}.</p>}
  </div>;
}

export function Primer({ deck, rest, ratings, texts, themes, set, again }: { deck: Slot[]; rest: BrewCard[]; ratings: Ratings | null; texts: Texts | null; themes: Archetype[]; set: SetCard[] | "failed" | null; again: () => void }) {
  if (set === "failed") return <div className="flex flex-wrap items-center gap-2"><Problem>The set&apos;s cards couldn&apos;t be loaded. Check your connection.</Problem><button type="button" onClick={again} className={neutralBtn}>Try again</button></div>;
  if (!set || !texts) return <p role="status">Going through the set&apos;s cards…</p>;
  const pairs = pairings(set, ratings, themes), known = pairs.filter(p => p.theme || p.signs.length || p.threats.length);
  return (
    <div className="space-y-8">
      <div className={`p-4 sm:p-5 ${panelCls}`}>{deck.length ? <HoldBack deck={deck} ratings={ratings} texts={texts} set={set} /> : <p>Build a deck first, and this says which of its cards to hold back and for what.</p>}</div>
      {set.length === 0 ? <p>There is nothing known about the cards of this set.</p> : <>
        <section aria-labelledby="by-color"><h3 id="by-color" className="text-lg font-brand font-bold">What each color can do to you</h3>
          <p className={`mb-3 text-sm max-w-prose ${soft}`}>When they pass with mana open, this is what it can be. The ones you&apos;ll meet most come first.</p>
          <ul className="grid md:grid-cols-2 gap-x-8 gap-y-6">{[..."WUBRG"].map(c => <li key={c}><h4 className="mb-1.5 font-semibold flex items-center gap-2"><Colors of={c} /> {upper(colorWords(c))}</h4><ColorPart w={watchColor(c, set, ratings)} /></li>)}</ul>
        </section>
        {known.length > 0 && <section aria-labelledby="by-pair"><h3 id="by-pair" className="text-lg font-brand font-bold">The decks you&apos;ll sit across from</h3>
          <p className={`mb-1 text-sm max-w-prose ${soft}`}>{pairs[0].share ? "The most played first." : "The pairs this set was made for first."} Most decks are one of these.</p>
          <ul className="divide-y divide-paper-200 dark:divide-paper-800">{known.map(p => <li key={p.colors}><details className="group" open={known.length <= 2}>
            <summary className="min-h-12 py-2 flex items-center gap-3 cursor-pointer"><Colors of={p.colors} /><span className="min-w-0 flex-1 font-semibold">{p.theme?.name ?? upper(colorWords(p.colors))}</span>{p.share !== null && p.share >= 0.005 && <span className={`text-sm tabular-nums ${soft}`}>{Math.round(p.share * 100)}% of decks</span>}</summary>
            <div className="pb-4 max-w-prose"><PairPart p={p} bring={bringIn(p.styles, deck, rest, ratings, texts)} /></div></details></li>)}</ul>
        </section>}
      </>}
    </div>
  );
}
