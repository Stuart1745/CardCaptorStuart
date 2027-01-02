"use client";

// How the deck should do, and how it does

import React, { useMemo } from "react";
import type { Ratings } from "@/lib/poolAdvice";
import { MOST, against, bestOf, matchOdds, verdict, type Against, type Forecast as Hope } from "@/lib/poolForecast";
import { count, type Pool } from "@/lib/pools";
import type { Texts } from "@/lib/poolWhy";
import { plural } from "../collection/ui";
import { good, panelCls, soft, warm } from "../brew/parts";

const pct = (v: number) => `${Math.round(v * 100)}%`, one = (v: number) => (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, "");
const point = (v: number) => plural(Math.round(Math.abs(v)), "point");

/** "Won 5 of 8 games. 4.3 were expected." */
export const AgainstText = ({ a }: { a: Against }) => <><p>You won <strong className="tabular-nums">{a.won}</strong> of {plural(a.games, "game")}. The forecast was <strong className="tabular-nums">{one(a.expected)}</strong>.</p><p className={soft}>{verdict(a)}</p></>;

export function Forecast({ pool, hope, ratings, texts }: { pool: Pool; hope: Hope | null; ratings: Ratings | null; texts: Texts | null }) {
  const best = useMemo(() => (hope && count(pool.cards) >= 30 ? bestOf(pool.cards, ratings, texts, pool.kind) : null), [hope, pool.cards, pool.kind, ratings, texts]), so = against(pool.rounds);
  if (!hope && !so) return null;
  const even = !!hope && Math.abs(hope.edge) < 0.5, more = best && hope ? best.edge - hope.edge : 0;
  return (
    <section data-quiet aria-labelledby="forecast" className={`p-4 space-y-3 text-sm ${panelCls}`}>
      <h3 id="forecast" className="text-lg font-brand font-bold">How it should go</h3>
      {hope && <>
        <p><strong className={`text-2xl tabular-nums ${even ? "" : hope.edge > 0 ? good : warm}`}>{pct(hope.game)}</strong> of games, and {pct(matchOdds(hope.game))} of rounds. That is {even ? "an average deck" : <>{Math.abs(hope.edge) >= MOST && "at least "}{point(hope.edge)} {hope.edge > 0 ? "better" : "worse"} than an average {pool.kind === "Draft" ? "drafted" : "sealed"} deck</>} in this set.</p>
        {more >= 1 && <p>The best build I find in this pool would be about {point(more)} better. See Suggest a deck on the Build tab.</p>}
        <p className={soft}>{hope.rough ? "A rough guess, as there are no results for this set yet. " : ""}This is for a player as good as the others at the table, from the cards alone. Based on 160,000 decks with known results in the public <a href="https://www.17lands.com/public_datasets" target="_blank" rel="noreferrer" className="underline">17Lands</a> data.</p>
      </>}
      {so && <div className="pt-3 border-t border-paper-200 dark:border-paper-800"><h4 className="font-semibold">How it went</h4><AgainstText a={so} /></div>}
    </section>
  );
}
