"use client";

// Decks suggested for a pool, and how strong its cards are

import React, { useEffect, useMemo, useState } from "react";
import { Check, TriangleAlert, Wand2, X } from "lucide-react";
import { pictureOf, type BrewCard } from "@/lib/brew";
import { count, type Pool } from "@/lib/pools";
import { adviseOn, landsOf, ratingOf, wider, withAdvice, type Advice, type Ratings } from "@/lib/poolAdvice";
import { adviseSide } from "@/lib/poolSide";
import { archetypeOf, colorWords, deckName, fixesMana, goesWith, names, removes, whyOf, type Archetype, type Texts } from "@/lib/poolWhy";
import type { SetCard } from "@/lib/setCards";
import { Problem, plural } from "../collection/ui";
import { frontOf, good, panelCls, soft, warm } from "../brew/parts";
import { neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { BuildList } from "./BuildList";
import { Curve, Mix } from "./Curve";
import { Colors } from "./PoolList";
import { HoldBack } from "./Primer";
import { useArchetypes, useTexts } from "./known";

/** The set most of a pool is from */
export function setOf(p: Pool): string {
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

const upper = (t: string) => t[0].toUpperCase() + t.slice(1);
/** The same words for the same distance: a difference under a point is less than these numbers can tell */
const points = (d: number) => `${Math.round(d)} ${Math.round(d) === 1 ? "point" : "points"}`;
const far = (d: number) => (d < 1 ? "About as good" : `About ${points(d)} of win rate behind`);

interface Shown { a: Advice; list: Advice[]; pool: Pool; ratings: Ratings; texts: Texts; themes: Archetype[]; set: SetCard[]; rank: string; onUse: (a: Advice, name: string) => void }
/** One way to build the pool: what it is, why, and what to know about it */
function Build({ a, list, pool, ratings, texts, themes, set, rank, main, onUse }: Shown & { main: boolean }) {
  const theme = archetypeOf(a, themes), why = whyOf(a, list, pool.cards, ratings, texts), fit = theme ? goesWith(theme, a.deck.map(d => d.card), texts) : [];
  // Some sets are made for five pairs of colors only
  const stray = !theme && a.colors.length === 2 && themes.filter(t => t.colors.length === 2).length >= 5;
  const line = (t: string, bad: boolean) => <li key={t} className="flex gap-2">{bad ? <TriangleAlert className={`w-4 h-4 mt-0.5 shrink-0 ${warm}`} aria-hidden /> : <Check className={`w-4 h-4 mt-0.5 shrink-0 ${good}`} aria-hidden />}<span className="min-w-0">{t}</span></li>;
  const bad = stray ? [...why.bad, "The set has no theme of its own for these colors, so this is good cards more than a plan."] : why.bad;
  const about = <>
    <h3 className={`font-semibold leading-tight ${main ? "text-xl" : ""}`}><Colors of={a.colors + (a.splash?.toLowerCase() ?? "")} /> {theme ? theme.name : upper(colorWords(a.colors))}</h3>
    <p className={`mt-0.5 text-sm ${main ? `font-semibold ${good}` : soft}`}>{rank}{(theme || a.splash) && <span className={`font-normal ${soft}`}> · {theme && upper(colorWords(a.colors))}{a.splash && `${theme ? ", " : ""}with a splash of ${[...a.splash].map(c => colorWords(c)).join(" and ")}`}</span>}</p>
  </>;
  const cards = <ul className={`grid grid-cols-5 gap-1.5 ${main ? "max-w-xl" : ""}`}>{a.best.map(c => <li key={c.printing + (c.foil ? "f" : "")}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={pictureOf(c.printing)} alt={frontOf(c.name)} loading="lazy" className="w-full aspect-[488/680] object-cover rounded-[4.5%/3.2%] bg-paper-200 dark:bg-paper-800" /></li>)}</ul>;
  const reasons = <div className={main ? "grid md:grid-cols-2 gap-x-8 gap-y-4" : "space-y-3"}>
    {why.good.length > 0 && <div><h4 className="text-sm font-semibold mb-1">Why this one</h4><ul className="space-y-1.5 text-sm">{why.good.map(t => line(t, false))}</ul></div>}
    {bad.length > 0 && <div><h4 className="text-sm font-semibold mb-1">Watch for</h4><ul className="space-y-1.5 text-sm">{bad.map(t => line(t, true))}</ul></div>}
  </div>;
  const plan = theme && <div className="text-sm max-w-prose"><h4 className="font-semibold mb-1">How it plays</h4><p>{theme.desc}</p>{fit.length > 0 && <p className="mt-1.5">{fit.length} of its cards go with that: {names(fit, 8)}.</p>}</div>;
  const facts = <><p className="text-sm tabular-nums">{plural(a.creatures, "creature")}, {plural(a.cheap, "spell")} for 2 or less, {landsOf(a)} lands. Average cost {a.average.toFixed(1)}.</p>
    <p className={`text-sm ${soft}`}>Last ones in: {names(a.edge)}.{a.out.length > 0 && ` Just missed: ${names(a.out)}.`}</p></>;
  const use = <button type="button" onClick={() => onUse(a, deckName(a, themes))} className={`${main ? primaryBtn : neutralBtn} self-start`}><Wand2 className="w-4 h-4" aria-hidden /> Build this deck</button>;
  const list40 = <details><summary className="min-h-11 flex items-center cursor-pointer text-sm font-semibold text-sakura-700 dark:text-sakura-300">The whole list, with a sideboard</summary><WholeList a={a} pool={pool} ratings={ratings} texts={texts} /></details>;
  const numbers = <div className={main ? "grid md:grid-cols-2 gap-x-8 gap-y-5" : "space-y-5"}><Curve cards={a.deck.map(d => ({ ...d.card, qty: d.qty }))} heading="h4" />{texts.size > 0 && <Mix deck={a.deck} ratings={ratings} texts={texts} heading="h4" source={main} />}</div>;
  const hold = <HoldBack deck={a.deck} ratings={ratings} texts={texts} set={set} heading="h4" />;
  return <div className={main ? "space-y-5" : "space-y-4"}><div>{about}</div>{cards}{reasons}{plan}{numbers}{hold}<div className="space-y-1">{facts}</div><div className={main ? "max-w-xl" : ""}>{list40}</div>{use}</div>;
}

/** Every card of a suggestion, before it is picked */
function WholeList({ a, pool, ratings, texts }: Pick<Shown, "a" | "pool" | "ratings" | "texts">) {
  const built = withAdvice(pool.cards, a), deck = built.filter(c => c.board === "main");
  return <div className="pt-1 pb-2"><BuildList cards={deck} basics={a.basics} side={adviseSide(deck, built.filter(c => c.board === "sideboard"), ratings, texts)} /></div>;
}

export function PoolAdvice({ pool, set, ratings, again, onUse, onClose }: { pool: Pool; /** What the others may hold */ set: SetCard[]; ratings: Strength; again: () => void; onUse: (a: Advice, name: string) => void; onClose: () => void }) {
  const chosen = count(pool.cards, "main"), [held, setHeld] = useState(chosen > 0 && chosen < 15), [all, setAll] = useState(false);
  const known = ratings && typeof ratings !== "string" ? ratings : null, keep = held && chosen > 0, texts = useTexts(pool.cards), themes = useArchetypes(setOf(pool));
  const odd = known ? pool.cards.filter(c => !/\bBasic\b/.test(c.type) && !ratingOf(known, c)) : [], strange = odd.reduce((n, c) => n + c.qty, 0);
  const list = useMemo(() => (known && texts ? adviseOn(pool.cards, known, keep, c => fixesMana(texts.get(c.printing)), c => removes(texts.get(c.printing))) : []), [pool.cards, known, keep, texts]), best = list[0];
  // Other builds keep to two colors. What more could do is said once, below them.
  const wide = wider(list), others = list.filter(a => a !== best && a.colors.length < 3), shown = others.slice(0, all ? 9 : 3);
  const shared = { list, pool, ratings: known!, texts: texts!, themes, set, onUse };
  return (
    <section aria-label="Suggested decks" className={`p-4 sm:p-5 space-y-5 ${panelCls}`}>
      <div className="flex items-start justify-between gap-3"><h2 className="text-lg font-brand font-bold">Suggested decks</h2><button type="button" onClick={onClose} aria-label="Close the suggestions" className="p-2.5 -m-1.5 rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800"><X className="w-5 h-5" aria-hidden /></button></div>
      {(ratings === null || (known && !texts)) && <p role="status">Looking up how the cards did and what they say…</p>}
      {ratings === "failed" && <div className="flex flex-wrap items-center gap-2"><Problem>The numbers couldn&apos;t be loaded. Check your connection.</Problem><button type="button" onClick={again} className={neutralBtn}>Try again</button></div>}
      {ratings === "none" && <p>There are no numbers for this set, so there is nothing to base a suggestion on.</p>}
      {known && texts && <>
        {known.from === "guess" && <p className={`text-sm ${warm}`}>There are no results for this set yet, so these are rough guesses from what each card says. Use them as a second opinion: put the cards you believe in into the deck first, then keep those.</p>}
        {strange > 0 && <p className={`text-sm ${warm}`}>{plural(strange, "card")} {strange === 1 ? "has" : "have"} no numbers here and {strange === 1 ? "counts" : "count"} as a little below average, so judge {strange === 1 ? "it" : "them"} yourself: {names(odd, 8)}.</p>}
        {chosen > 0 && <label className="flex items-center gap-2 min-h-11"><input type="checkbox" checked={held} onChange={e => setHeld(e.target.checked)} className="w-5 h-5" /> Keep the {plural(chosen, "card")} already in the deck</label>}
        {!best && <p>{keep ? "No colors can play all the cards you're keeping with enough others. Take some out, or don't keep them." : "There aren't enough cards here for a deck yet."}</p>}
        {best && shown.length > 0 && <nav aria-label="The suggested decks" className="flex flex-wrap gap-2">{[best, ...shown].map((a, i) => <a key={a.colors} href={`#deck-${a.colors}`} className={`${neutralBtn} min-h-11`}><Colors of={a.colors} />{i === 0 ? "Best fit" : archetypeOf(a, themes)?.name ?? upper(colorWords(a.colors))}</a>)}</nav>}
        {best && <div id={`deck-${best.colors}`} className="scroll-mt-32"><Build a={best} rank="Best fit" main {...shared} /></div>}
        {shown.length > 0 && <div className="pt-5 border-t border-paper-200 dark:border-paper-800">
          <h3 className="font-brand font-bold mb-3">Other ways to build it</h3>
          <ol className="grid lg:grid-cols-2 gap-x-8 gap-y-10">{shown.map(a => <li key={a.colors} id={`deck-${a.colors}`} className="scroll-mt-32"><Build a={a} rank={far(best.score - a.score)} main={false} {...shared} /></li>)}</ol>
          {others.length > 3 && <button type="button" onClick={() => setAll(!all)} className={`${quietBtn} mt-3 -ml-3`}>{all ? "Only the best of them" : `Show ${Math.min(9, others.length) - 3} more`}</button>}
        </div>}
        {wide && <div className="pt-5 border-t border-paper-200 dark:border-paper-800 space-y-3">
          <h3 className="font-brand font-bold">Three colors or more?</h3>
          {wide.worth ? <p className="text-sm max-w-prose">Yes, this time. {upper(colorWords(wide.deck.colors))} comes out {Number.isFinite(wide.ahead) ? `about ${points(wide.ahead)} of win rate ahead of the best two-color deck` : "ahead, as no two colors make a deck"}, after what the extra color costs in games lost to your own lands.</p>
            : <><p className="text-sm max-w-prose">Not with this pool. The best one, {colorWords(wide.deck.colors)}, comes out {wide.ahead < 0.5 ? wide.ahead > -0.5 ? "no better than two colors" : `about ${points(Math.max(1, -wide.ahead))} of win rate behind` : "only a little ahead"}. Two colors win more by drawing the right lands, so more has to be clearly better before it comes first here.</p>
              <details><summary className="min-h-11 flex items-center cursor-pointer text-sm font-semibold text-sakura-700 dark:text-sakura-300">Show that deck</summary><div className="pt-2 max-w-md"><Build a={wide.deck} rank="Best with more colors" main={false} {...shared} /></div></details></>}
        </div>}
        {best && <p className={`text-sm ${soft}`}>Built from how strong each card is, how well its colors do in this set, and what every extra color costs. Cards that only work together are for you to judge. <Credit r={known} /></p>}
      </>}
    </section>
  );
}
