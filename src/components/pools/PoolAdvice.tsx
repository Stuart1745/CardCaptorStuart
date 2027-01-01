"use client";

// Decks suggested for a pool, and how strong its cards are

import React, { useEffect, useMemo, useState } from "react";
import { Wand2, X } from "lucide-react";
import { pictureOf, type BrewCard } from "@/lib/brew";
import { count, type Pool } from "@/lib/pools";
import { adviseOn, landsOf, ratingOf, type Advice, type Ratings } from "@/lib/poolAdvice";
import { Problem, plural } from "../collection/ui";
import { frontOf, panelCls, soft, warm } from "../brew/parts";
import { neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { Colors } from "./PoolList";

/** The set most of a pool is from */
function setOf(p: Pool): string {
  if (p.picks[0]) return p.picks[0];
  const n = new Map<string, number>(); for (const c of p.cards) n.set(c.set, (n.get(c.set) ?? 0) + c.qty);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}
export type Strength = Ratings | "none" | "failed" | null;
/** How the set's cards did, once there are cards. "none": nothing is known about that set. */
export function useRatings(pool: Pool | null): { ratings: Strength; again: () => void } {
  const set = pool?.cards.length ? setOf(pool) : "", kind = pool?.kind === "Draft" ? "draft" : "sealed", key = `${set}|${kind}`;
  const [got, setGot] = useState<{ key: string; r: Strength }>({ key: "", r: null }), [tries, setTries] = useState(0);
  useEffect(() => {
    if (!set) return;
    const stop = new AbortController();
    fetch(`/api/limited?set=${encodeURIComponent(set)}&kind=${kind}`, { signal: stop.signal }).then(async r => { if (!r.ok && r.status !== 404) throw new Error(); const d = r.ok ? await r.json() as Ratings : "none" as const; if (!stop.signal.aborted) setGot({ key, r: d }); }).catch(() => { if (!stop.signal.aborted) setGot({ key, r: "failed" }); });
    return () => stop.abort();
  }, [set, kind, key, tries]);
  return { ratings: got.key === key ? got.r : null, again: () => { setGot({ key: "", r: null }); setTries(t => t + 1); } };
}

const Credit = ({ r }: { r: Ratings }) => r.from === "guess" ? null : <>Win rates from <a href="https://www.17lands.com/public_datasets" target="_blank" rel="noreferrer" className="underline">17Lands</a>, {r.games.toLocaleString("en-US")} {r.from} games.</>;
/** What is known of one card */
export function CardStrength({ card, ratings }: { card: BrewCard; ratings: Strength }) {
  if (!ratings || typeof ratings === "string" || /\bBasic\b/.test(card.type)) return null;
  const r = ratingOf(ratings, card); if (!r) return null;
  const [points, seen] = r, size = Math.abs(points).toFixed(1), way = points >= 0 ? "more" : "less";
  return <p className="text-sm">{ratings.from === "guess" ? <>A guess from its text: {points >= 1.5 ? "stronger than most" : points <= -1.5 ? "weaker than most" : "about average"} in this set.</>
    : Math.abs(points) < 0.05 ? <>Decks that drew it won as often as the average. <Credit r={ratings} /></> : <>Decks that drew it won <strong className="tabular-nums">{size} points {way}</strong> than the average card&apos;s. Seen in {seen.toLocaleString("en-US")} games. <Credit r={ratings} /></>}</p>;
}

// Many names have a comma of their own
const names = (l: BrewCard[]) => l.map(c => frontOf(c.name)).join("; ");
const NAMED = { W: "white", U: "blue", B: "black", R: "red", G: "green" } as Record<string, string>;
export function PoolAdvice({ pool, ratings, again, onUse, onClose }: { pool: Pool; ratings: Strength; again: () => void; onUse: (a: Advice) => void; onClose: () => void }) {
  const chosen = count(pool.cards, "main"), [held, setHeld] = useState(chosen > 0 && chosen < 15), [all, setAll] = useState(false);
  const known = ratings && typeof ratings !== "string" ? ratings : null, keep = held && chosen > 0;
  const strange = known ? pool.cards.reduce((n, c) => n + (/\bBasic\b/.test(c.type) || ratingOf(known, c) ? 0 : c.qty), 0) : 0;
  const list = useMemo(() => (known ? adviseOn(pool.cards, known, keep) : []), [pool.cards, known, keep]), best = list[0];
  // The same words for the same distance: a difference under a point is less than these numbers can tell
  const against = (a: Advice) => { const d = best.score - a.score; return a === best ? "Best fit" : d < 1 ? "About as good" : `About ${Math.round(d)} ${Math.round(d) === 1 ? "point" : "points"} of win rate behind`; };
  return (
    <section aria-label="Suggested decks" className={`p-4 space-y-4 ${panelCls}`}>
      <div className="flex items-start justify-between gap-3"><h2 className="text-lg font-brand font-bold">Suggested decks</h2><button type="button" onClick={onClose} aria-label="Close the suggestions" className="p-2.5 -m-1.5 rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800"><X className="w-5 h-5" aria-hidden /></button></div>
      {ratings === null && <p role="status">Looking up how the cards did…</p>}
      {ratings === "failed" && <div className="flex flex-wrap items-center gap-2"><Problem>The numbers couldn&apos;t be loaded. Check your connection.</Problem><button type="button" onClick={again} className={neutralBtn}>Try again</button></div>}
      {ratings === "none" && <p>There are no numbers for this set, so there is nothing to base a suggestion on.</p>}
      {known && <>
        {known.from === "guess" ? <p className={`text-sm ${warm}`}>There are no results for this set yet, so these are rough guesses from what each card says. Use them as a second opinion: put the cards you believe in into the deck first, then keep those.</p>
          : <p className={`text-sm ${soft}`}>Built from how often decks won with each card. It knows nothing about cards that work well together, so look for those yourself. <Credit r={known} /></p>}
        {strange > 0 && <p className={`text-sm ${warm}`}>{plural(strange, "card")} {strange === 1 ? "has" : "have"} no numbers here and {strange === 1 ? "counts" : "count"} as a little below average. Check {strange === 1 ? "it" : "them"} yourself.</p>}
        {chosen > 0 && <label className="flex items-center gap-2 min-h-11"><input type="checkbox" checked={held} onChange={e => setHeld(e.target.checked)} className="w-5 h-5" /> Keep the {plural(chosen, "card")} already in the deck</label>}
        {!best && <p>{keep ? "No two colors can play all the cards you're keeping with enough others. Take some out, or don't keep them." : "There aren't enough cards here for a deck yet."}</p>}
        <ol className="grid lg:grid-cols-3 gap-4">{list.slice(0, all ? 10 : 3).map(a => (
          <li key={a.colors + (a.splash ?? "")} className="flex flex-col gap-3 pt-4 border-t border-paper-200 dark:border-paper-800">
            <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-semibold"><Colors of={a.colors + (a.splash?.toLowerCase() ?? "")} /> {against(a)}</h3></div>
            <ul className="grid grid-cols-5 gap-1.5">{a.best.map(c => <li key={c.printing + (c.foil ? "f" : "")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pictureOf(c.printing)} alt={frontOf(c.name)} loading="lazy" className="w-full aspect-[488/680] object-cover rounded-[4.5%/3.2%] bg-paper-200 dark:bg-paper-800" /></li>)}</ul>
            <p className="text-sm tabular-nums">{plural(a.creatures, "creature")}, {plural(a.cheap, "spell")} for 2 or less, {landsOf(a)} lands. Average cost {a.average.toFixed(1)}.{a.splash && ` Adds a little ${NAMED[a.splash]} for ${names(a.splashed)}.`}{a.short > 0 && ` ${plural(a.short, "card")} short, filled with lands.`}</p>
            <p className={`text-sm ${soft}`}>Last ones in: {names(a.edge)}.{a.out.length > 0 && ` Just missed: ${names(a.out)}.`}</p>
            <button type="button" onClick={() => onUse(a)} className={`${a === best ? primaryBtn : neutralBtn} mt-auto self-start`}><Wand2 className="w-4 h-4" aria-hidden /> Build this deck</button>
          </li>
        ))}</ol>
        {list.length > 3 && <button type="button" onClick={() => setAll(!all)} className={quietBtn}>{all ? "Only the best three" : `Show ${Math.min(10, list.length) - 3} more`}</button>}
      </>}
    </section>
  );
}
