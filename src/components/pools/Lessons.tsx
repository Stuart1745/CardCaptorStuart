"use client";

// What all the rounds say together: with which colors it goes well, against which it doesn't, and what keeps beating you

import React, { useMemo } from "react";
import Link from "next/link";
import type { Pool } from "@/lib/pools";
import { ENOUGH, findings, gameRate, lessons, playedIn, type Hands, type Tally } from "@/lib/poolRounds";
import { colorWords } from "@/lib/poolWhy";
import { plural } from "../collection/ui";
import { longDate } from "../collection/ValueChart";
import { good, panelCls, soft, warm } from "../brew/parts";
import { AgainstText } from "./Forecast";
import { Colors } from "./PoolList";
import { scoreText } from "./Rounds";

const record = (t: Tally) => `${t.won}-${t.lost}${t.drawn ? `-${t.drawn}` : ""}`, pct = (v: number | null) => (v === null ? "" : `${Math.round(v * 100)}%`);
const upper = (t: string) => t[0].toUpperCase() + t.slice(1);
function Rows({ title, rows }: { title: string; rows: { colors: string; t: Tally }[] }) {
  if (!rows.length) return null;
  return <div><h3 className="font-semibold">{title}</h3><ul className="divide-y divide-paper-200 dark:divide-paper-800">{rows.map(({ colors, t }) => { const r = gameRate(t), n = t.gw + t.gl; return (
    <li key={colors} className="py-2 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 text-sm"><span className="flex items-center gap-2"><Colors of={colors} /> {upper(colorWords(colors))}</span><strong className="tabular-nums">{record(t)}</strong><span className={`w-24 text-right tabular-nums ${n < 8 || r === null ? soft : r >= 0.55 ? good : r <= 0.45 ? warm : ""}`}>{pct(r)} of {n}</span></li>); })}</ul></div>;
}
function HandRows({ title, rows }: { title: string; rows: Hands[] }) {
  if (!rows.length) return null;
  return <div><h3 className="font-semibold">{title}</h3><ul className="divide-y divide-paper-200 dark:divide-paper-800">{rows.map(({ label, t }) => <li key={label} className="py-2 flex items-center justify-between gap-4 text-sm"><span>{label}</span><span className="tabular-nums"><strong>{t.gw}-{t.gl}</strong><span className={`inline-block w-24 text-right ${soft}`}>{pct(gameRate(t))} of {t.gw + t.gl}</span></span></li>)}</ul></div>;
}
export function Lessons({ pools }: { pools: Pool[] }) {
  const l = useMemo(() => lessons(pools), [pools]), rounds = playedIn(l.all); if (!rounds) return null;
  const said = findings(l, colorWords), games = l.all.gw + l.all.gl, first = gameRate(l.first), second = gameRate(l.second);
  return (
    <section data-quiet aria-labelledby="lessons" className={`p-4 sm:p-5 space-y-5 ${panelCls}`}>
      <div><h2 id="lessons" className="text-lg font-brand font-bold">What your rounds say</h2>
        <p><strong className="tabular-nums">{record(l.all)}</strong> in {plural(rounds, "round")}, <strong className="tabular-nums">{pct(gameRate(l.all))}</strong> of {plural(games, "game")} won.{first !== null && <> Going first {pct(first)}, second {second === null ? "not yet" : pct(second)}.</>}</p>
        {games < ENOUGH && <p className={`text-sm ${soft}`}>It takes about {ENOUGH} games before a difference means much, so read this as notes for now.</p>}</div>
      {l.hope && <div className="text-sm"><h3 className="font-semibold">Against the forecast</h3><AgainstText a={l.hope} /></div>}
      {said.length > 0 && <ul className="list-disc pl-5 space-y-1 text-sm">{said.map(t => <li key={t}>{t}</li>)}</ul>}
      <div className="grid md:grid-cols-2 gap-x-8 gap-y-5">
        <Rows title="With your colors" rows={l.mine} />
        <div className="space-y-5"><Rows title="Against their colors" rows={l.theirs} />{l.theirs.length > 2 && <Rows title="Against each color" rows={l.against.map(a => ({ colors: a.color, t: a.t }))} />}{!l.theirs.length && <p className={`text-sm ${soft}`}>Open a round and tap their colors to see how you do against each.</p>}</div>
        <HandRows title="Games by lands you kept" rows={l.lands} />
        <HandRows title="Games by mulligans" rows={l.mulls} />
        <HandRows title="Games where it happened" rows={l.marks} />
        {l.hard.length > 0 && <div><h3 className="font-semibold">Cards that were hard to deal with</h3><ul className="divide-y divide-paper-200 dark:divide-paper-800">{l.hard.slice(0, 12).map(h => <li key={h.name} className="py-2 flex items-center justify-between gap-3 text-sm"><Link href={`/cards?q=${encodeURIComponent(h.name)}`} className="hover:underline">{h.name}</Link><span className={`shrink-0 tabular-nums ${soft}`}>{plural(h.times, "round")}{h.lost > 0 && `, ${h.lost} lost`}</span></li>)}</ul></div>}
        {l.notes.length > 0 && <div><h3 className="font-semibold">What you learned</h3><ul className="divide-y divide-paper-200 dark:divide-paper-800">{l.notes.slice(0, 12).map(n => <li key={`${n.id}-${n.n}-${n.game ?? ""}`} className="py-2 text-sm"><p>{n.text}</p><p className={soft}><Link href={`/decks/pools/${n.id}`} className="hover:underline">{n.pool}</Link>, round {n.n}{n.game ? `, hand in game ${n.game}` : `, ${scoreText(n.round)}`} · {longDate(n.on)}</p></li>)}</ul></div>}
      </div>
    </section>
  );
}
