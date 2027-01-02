"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { ArrowLeft } from "lucide-react";
import { DEFAULT_DECKS, type Deck } from "@/lib/decks";
import { db } from "@/lib/firebase";
import { keepLast, lastSeen } from "@/lib/lastSeen";
import { BASIC_OF, COLORS, deckOf } from "@/lib/pools";
import { deckSheet, poolSheet, type SheetLine } from "@/lib/printLists";
import { useBrewApi } from "../brew/useBrewApi";
import { todayDate } from "../collection/ui";
import { longDate } from "../collection/ValueChart";
import { inputCls, labelCls, quietBtn } from "../formStyles";
import { usePoolsApi } from "../pools/usePools";
import { Blank, Paper } from "./Paper";

interface Sheet { deck: Pick<Deck, "name" | "format" | "cards">; back: string; /** From an event pool: its basics, and its day */ pool?: { basics: string[]; on: string; deck: string } }
interface Who { first: string; last: string; id: string }
const WHO = "print-who";
// Tight enough on paper for a 100-card deck or a whole pool to fit one page
const ROW = "flex gap-2 py-0.5 border-b border-neutral-300 break-inside-avoid print:py-0 print:text-[9pt] print:leading-tight";

/** A list for a tournament organizer, of a deck on the Deck Hub, one being built, or an event pool */
export function PrintDeck() {
  const q = useSearchParams(), deckId = q.get("deck"), brewId = q.get("brew"), poolId = q.get("pool"), brews = useBrewApi(), pools = usePoolsApi();
  const [sheet, setSheet] = useState<Sheet | null | undefined>(undefined), [who, setWho] = useState<Who>({ first: "", last: "", id: "" }), [event, setEvent] = useState(""), [on, setOn] = useState(todayDate()), [as, setAs] = useState(true);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- read from this browser's storage
  useEffect(() => { const k = lastSeen<Who>(WHO); if (k) setWho(k); }, []);
  useEffect(() => {
    let gone = false;
    const get = async (): Promise<Sheet | null | undefined> => {
      if (poolId) { if (!pools) return undefined; const p = await pools.one(poolId); return p && { deck: { ...deckOf(p), name: p.name }, back: `/decks/pools/${p.id}`, pool: { basics: COLORS.filter(c => p.basics[c]).map(c => BASIC_OF[c]), on: p.on, deck: p.deck ?? "" } }; }
      // A commander deck's maybeboard isn't a sideboard
      if (brewId) { if (!brews) return undefined; const b = await brews.brews.one(brewId); return b && { deck: { name: b.name, format: b.format, cards: b.cards.filter(c => c.board !== "sideboard" || !/commander|brawl/i.test(b.format)) }, back: `/decks/brew/${b.id}` }; }
      if (!deckId) return null;
      const s = db ? await getDoc(doc(db, "decks", deckId)) : null, d = s?.exists() ? { ...s.data(), id: s.id } as Deck : DEFAULT_DECKS.find(x => x.id === deckId);
      return d ? { deck: d, back: `/decks/${encodeURIComponent(deckId)}` } : null;
    };
    get().then(s => { if (gone || s === undefined) return; setSheet(s); if (s?.pool) { setOn(s.pool.on); setEvent(s.deck.name); } }).catch(() => { if (!gone) setSheet(null); });
    return () => { gone = true; };
  }, [deckId, brewId, poolId, brews, pools]);

  if (sheet === undefined) return <p role="status">Getting the list…</p>;
  if (!sheet) return <p>That deck isn&apos;t there, or couldn&apos;t be loaded. <Link href="/decks" className="underline">All decks</Link></p>;
  const s = deckSheet(sheet.deck), pool = sheet.pool && as ? poolSheet(sheet.deck, sheet.pool.basics) : null;
  const put = (v: Partial<Who>) => { const n = { ...who, ...v }; setWho(n); keepLast(WHO, n); };
  const list = (title: string, l: SheetLine[], n: number) => l.length > 0 && (
    <section className="mt-4 print:mt-2"><h2 className="font-bold border-b-2 border-black flex justify-between"><span>{title}</span><span className="tabular-nums">{n}</span></h2>
      <ol className="columns-1 sm:columns-2 print:columns-2 gap-8">{l.map(x => <li key={x.name} className={ROW}><span className="w-7 shrink-0 text-right tabular-nums font-semibold">{x.qty}</span><span className="min-w-0">{x.name}</span></li>)}</ol></section>
  );
  const field = (id: string, label: string, value: string, set: (v: string) => void, type = "text") => <div><label htmlFor={id} className={labelCls}>{label}</label><input id={id} type={type} value={value} maxLength={80} autoComplete="off" onChange={e => set(e.target.value)} className={inputCls} /></div>;
  return (
    <div data-quiet>
      <Paper controls={<>
        <Link href={sheet.back} className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Back to {sheet.deck.name}</Link>
        <h1 className="text-2xl font-brand font-bold">Deck list to print</h1>
        <p className="text-sm text-paper-600 dark:text-paper-300">Anything left empty prints as a line to fill in by hand. Your name and ID stay in this browser.</p>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">{field("p-first", "First name", who.first, first => put({ first }))}{field("p-last", "Last name", who.last, last => put({ last }))}{field("p-id", "Companion name or ID", who.id, id => put({ id }))}{field("p-event", "Event", event, setEvent)}{field("p-on", "Date", on, setOn, "date")}</div>
        {sheet.pool && <label className="flex items-center gap-2"><input type="checkbox" checked={as} onChange={e => setAs(e.target.checked)} className="w-5 h-5" /> List the whole pool, with what&apos;s played (as sealed events ask)</label>}
      </>}>
        <h2 className="text-lg font-bold">Deck list{sheet.deck.format && `: ${sheet.deck.format}`}</h2>
        <div className="mt-3 grid sm:grid-cols-2 print:grid-cols-2 gap-x-8 gap-y-2"><Blank label="Last name" value={who.last} /><Blank label="First name" value={who.first} /><Blank label="Event" value={event} /><Blank label="Date" value={on ? longDate(on) : ""} /><Blank label="Deck" value={sheet.pool ? sheet.pool.deck : sheet.deck.name} /><Blank label="Companion name or ID" value={who.id} /></div>
        {pool ? (
          <section className="mt-4 print:mt-2"><h2 className="font-bold border-b-2 border-black flex justify-between"><span>Pool</span><span className="tabular-nums">{pool.played} played, {pool.opened} listed</span></h2>
            <ol className="columns-1 sm:columns-2 print:columns-2 gap-8"><li aria-hidden className="flex gap-2 text-xs font-semibold"><span className="w-12 text-right">Played</span><span className="w-10 text-right">Total</span></li>{pool.lines.map(x => <li key={x.name} className={ROW}><span className="w-12 shrink-0 text-right tabular-nums font-semibold">{x.qty || ""}</span><span className="w-10 shrink-0 text-right tabular-nums">{x.pool}</span><span className="min-w-0">{x.name}</span></li>)}</ol></section>
        ) : <>{list(s.commander.length > 1 ? "Commanders" : "Commander", s.commander, s.commander.reduce((n, c) => n + c.qty, 0))}{list("Main deck", s.main, s.mainCount - s.commander.reduce((n, c) => n + c.qty, 0))}{list("Sideboard", s.side, s.sideCount)}
          <p className="mt-4 print:mt-2 font-semibold">Total: {s.mainCount} cards{s.commander.length > 0 && " with the commander"}{s.sideCount > 0 && `, and ${s.sideCount} in the sideboard`}</p></>}
        <div className="mt-6 print:mt-3 grid sm:grid-cols-2 print:grid-cols-2 gap-8 break-inside-avoid"><Blank label="Player's signature" /><Blank label="Checked by" /></div>
      </Paper>
    </div>
  );
}
