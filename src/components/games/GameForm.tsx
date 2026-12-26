"use client";

import React, { useId, useState } from "react";
import { Plus, X } from "lucide-react";
import type { Deck } from "@/lib/decks";
import { problemWith, tidy, type Game, type GamePlayer } from "@/lib/games";
import { Dialog, Problem, todayDate } from "../collection/ui";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";

/** `typed` while the deck is one that isn't on the site */
type Row = GamePlayer & { typed?: boolean };
const EMPTY: Row = { name: "", deck: "" };
const MOST = 8;

/**
 * Log a game, or change one. `start` fills in the table: the same players again, a deck, or who signed
 * up for an event.
 */
export function GameForm({ was, filled, start, last, names, decks, onSave, onClose }: {
  was?: Game; /** The rest of a new game, from the life counter */ filled?: Partial<Pick<Game, "on" | "winner" | "first" | "turns" | "minutes">>; start: GamePlayer[]; /** The last table, to use again */ last?: GamePlayer[]; names: string[]; decks: Deck[];
  onSave: (g: Game) => Promise<void>; onClose: () => void;
}) {
  const id = useId();
  const [rows, setRows] = useState<Row[]>(() => {
    const from: Row[] = (was?.players ?? start).map(p => ({ ...p, typed: !p.deckId && !!p.deck }));
    return was || filled ? from : [...from, ...Array.from({ length: Math.max(0, 4 - from.length) }, () => ({ ...EMPTY }))];
  });
  /** -1 until someone is picked */
  const [winner, setWinner] = useState<number | null>(was ? was.winner : filled?.winner === undefined ? -1 : filled.winner);
  const [first, setFirst] = useState<number | undefined>((was ?? filled)?.first);
  const [on, setOn] = useState((was ?? filled)?.on ?? todayDate());
  const [turns, setTurns] = useState(String((was ?? filled)?.turns ?? "")), [minutes, setMinutes] = useState(String((was ?? filled)?.minutes ?? "")), [notes, setNotes] = useState(was?.notes ?? "");
  const [error, setError] = useState<string | null>(null), [saving, setSaving] = useState(false);

  const set = (i: number, v: Partial<Row>) => setRows(l => l.map((r, k) => (k === i ? { ...r, ...v } : r)));
  const drop = (i: number) => {
    const after = (n: number | null | undefined) => (n === null || n === undefined || n < i ? n : n === i ? undefined : n - 1);
    setRows(l => l.filter((_, k) => k !== i)); setWinner(w => (w === null ? null : after(w) ?? -1)); setFirst(f => after(f) ?? undefined);
  };
  const number = (s: string) => { const n = Math.round(Number(s)); return s.trim() && n > 0 && n < 1000 ? n : undefined; };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const game: Game = tidy({
      id: was?.id ?? crypto.randomUUID(), at: was?.at ?? new Date().toISOString(), on, winner, first, turns: number(turns), minutes: number(minutes), notes: notes.trim() || undefined,
      players: rows.map(({ name, deck, deckId }) => ({ name, deck, deckId })),
    });
    const wrong = problemWith(game);
    if (wrong) return setError(wrong);
    setSaving(true); setError(null);
    try { await onSave(game); } catch { setError("That couldn't be saved. Check your connection and try again."); setSaving(false); }
  };
  const named = (r: Row, i: number) => r.name.trim() || `Player ${i + 1}`;
  const untouched = rows.every(r => !r.name.trim() && !r.deckId && !r.deck.trim());

  return (
    <Dialog title={was ? "Change this game" : "Log a game"} wide onClose={onClose} footer={<div className="flex flex-wrap items-center justify-end gap-2">{error && <div className="mr-auto"><Problem>{error}</Problem></div>}<button type="button" onClick={onClose} className={quietBtn}>Cancel</button><button type="submit" form={`${id}-form`} disabled={saving} className={primaryBtn}>{saving ? "Saving…" : was ? "Save changes" : "Save game"}</button></div>}>
      <form id={`${id}-form`} onSubmit={e => void save(e)} noValidate>
        {!was && untouched && last && <button type="button" onClick={() => setRows(last.map(p => ({ ...p, typed: !p.deckId && !!p.deck })))} className={`${neutralBtn} mb-4`}>Same table as last time</button>}
        <datalist id={`${id}-names`}>{names.map(n => <option key={n} value={n} />)}</datalist>
        <fieldset>
          <legend className="sr-only">Players</legend>
          <ul className="divide-y divide-paper-200 dark:divide-paper-800 border-y border-paper-200 dark:border-paper-800">
            {rows.map((r, i) => (
              <li key={i} className="py-3 grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] gap-2 items-center">
                <input aria-label={`Player ${i + 1}`} placeholder={`Player ${i + 1}`} value={r.name} list={`${id}-names`} maxLength={40} autoComplete="off" autoCapitalize="words" onChange={e => set(i, { name: e.target.value })} className={inputCls} />
                <div className="col-start-1 sm:col-start-2 min-w-0 flex flex-col gap-2">
                  <select aria-label={`${named(r, i)}'s deck`} value={r.typed ? "other" : r.deckId ?? ""} className={inputCls}
                    onChange={e => { const v = e.target.value, d = decks.find(x => x.id === v); set(i, v === "other" ? { typed: true, deckId: undefined, deck: "" } : { typed: false, deckId: d?.id, deck: d?.name ?? "" }); }}>
                    <option value="">Deck not noted</option>
                    <option value="other">Another deck…</option>
                    {r.deckId && !decks.some(d => d.id === r.deckId) && <option value={r.deckId}>{r.deck}</option>}
                    <optgroup label="Decks on the site">{decks.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</optgroup>
                  </select>
                  {r.typed && <input aria-label={`Name of ${named(r, i)}'s deck`} placeholder="Deck or commander" value={r.deck} maxLength={80} onChange={e => set(i, { deck: e.target.value })} className={inputCls} />}
                </div>
                <div className="row-start-1 col-start-2 sm:col-start-3 flex items-center">
                  <label className={`flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-semibold cursor-pointer ${winner === i ? "bg-sakura-50 dark:bg-sakura-950 text-sakura-800 dark:text-sakura-200" : "text-paper-700 dark:text-paper-200"}`}>
                    <input type="radio" name={`${id}-won`} checked={winner === i} onChange={() => setWinner(i)} aria-label={`${named(r, i)} won`} className="w-5 h-5 accent-sakura-700 dark:accent-sakura-400" /> Won
                  </label>
                  <button type="button" onClick={() => drop(i)} disabled={rows.length <= 2} aria-label={`Take out ${named(r, i)}`} className={`${quietBtn} !px-2`}><X className="w-4 h-4" aria-hidden /></button>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 py-2">
            {rows.length < MOST ? <button type="button" onClick={() => setRows(l => [...l, { ...EMPTY }])} className={`${quietBtn} -ml-3`}><Plus className="w-4 h-4" aria-hidden /> Another player</button> : <span />}
            <label className="flex items-center gap-2 px-3 py-2.5 text-sm font-semibold cursor-pointer"><input type="radio" name={`${id}-won`} checked={winner === null} onChange={() => setWinner(null)} className="w-5 h-5 accent-sakura-700 dark:accent-sakura-400" /> It was a draw</label>
          </div>
        </fieldset>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-3">
          <div><label className={labelCls} htmlFor={`${id}-on`}>Played on</label><input id={`${id}-on`} type="date" value={on} max={todayDate()} onChange={e => setOn(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls} htmlFor={`${id}-first`}>Went first</label>
            <select id={`${id}-first`} value={first ?? ""} onChange={e => setFirst(e.target.value === "" ? undefined : Number(e.target.value))} className={inputCls}><option value="">Not noted</option>{rows.map((r, i) => <option key={i} value={i}>{named(r, i)}</option>)}</select></div>
          <div><label className={labelCls} htmlFor={`${id}-turns`}>Turns</label><input id={`${id}-turns`} inputMode="numeric" value={turns} onChange={e => setTurns(e.target.value)} placeholder="Optional" className={inputCls} /></div>
          <div><label className={labelCls} htmlFor={`${id}-minutes`}>Minutes</label><input id={`${id}-minutes`} inputMode="numeric" value={minutes} onChange={e => setMinutes(e.target.value)} placeholder="Optional" className={inputCls} /></div>
          <div className="col-span-full"><label className={labelCls} htmlFor={`${id}-notes`}>Notes</label><textarea id={`${id}-notes`} rows={2} maxLength={1000} value={notes} onChange={e => setNotes(e.target.value)} placeholder="How it was won, what to change" className={inputCls} /></div>
        </div>
      </form>
    </Dialog>
  );
}
