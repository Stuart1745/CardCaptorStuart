"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, HeartPulse, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import type { Deck } from "@/lib/decks";
import { byDeck, byPlayer, deckName, newestFirst, percent, podsOf, type Game, type GamePlayer, type Tally } from "@/lib/games";
import type { EventView } from "@/lib/events";
import { FINISHED, type toGame } from "@/lib/life";
import { useEventsApi } from "../useEventsApi";
import { dangerBtn, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { Problem, plural } from "../collection/ui";
import { longDate } from "../collection/ValueChart";
import { GameForm } from "./GameForm";
import type { GamesApi } from "./useGames";

const PAGE = 30, soft = "text-paper-600 dark:text-paper-300";

/** Every game played: who wins, with what, and in which pod. */
export function GameLog({ api }: { api: GamesApi }) {
  const [games, setGames] = useState<Game[] | null>(null), [decks, setDecks] = useState<Deck[]>([]), [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{ was?: Game; filled?: ReturnType<typeof toGame>; start: GamePlayer[] } | null>(null);
  /** A game from the life counter that isn't in the log yet */
  const [left, setLeft] = useState<ReturnType<typeof toGame> | null>(null);
  const [pod, setPod] = useState<string | null>(null), [shown, setShown] = useState(PAGE);
  const [removed, setRemoved] = useState<Game | null>(null), [problem, setProblem] = useState<string | null>(null);
  const params = useSearchParams(), forDeck = params.get("deck"), forEvent = params.get("event"), fromLife = params.get("from") === "life";
  const { call, isHost } = useEventsApi();

  const load = useCallback(async () => {
    setError(null);
    try { const [g, d] = await Promise.all([api.load(), api.decks()]); setGames(newestFirst(g)); setDecks(d); return d; }
    catch { setError("The game log couldn't be loaded. Check your connection and try again."); return null; }
  }, [api]);
  useEffect(() => {
    let gone = false;
    void (async () => {
      const d = await load();
      if (!d || gone) return;
      // Opened from a deck or an event: straight to the form, with that filled in
      const deck = d.find(x => x.id === forDeck);
      if (deck) setForm({ start: [{ name: "", deckId: deck.id, deck: deck.name }] });
      else if (forEvent && isHost) {
        const e = await call<{ event: EventView }>(`/${encodeURIComponent(forEvent)}`).then(r => r.event).catch(() => null);
        if (!gone) setForm({ start: (e?.people ?? []).filter(p => !p.waiting).slice(0, 8).map(p => ({ name: p.name, deck: p.deck?.name ?? "", ...(d.some(x => x.id === p.deck?.id) ? { deckId: p.deck!.id } : {}) })) });
      }
      // Played on the life counter. It waits there until it is saved here, or let go.
      let filled: ReturnType<typeof toGame> | null = null;
      try { filled = JSON.parse(localStorage.getItem(FINISHED) ?? "null"); } catch { /* nothing to fill in */ }
      if (filled) { setLeft(filled); if (fromLife) setForm({ filled, start: filled.players }); }
      if (deck || forEvent || fromLife) window.history.replaceState(null, "", window.location.pathname);
    })();
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the address is only read once, on the way in
  }, [load, isHost]);

  const pods = useMemo(() => { const n = new Map<string, number>(); for (const g of games ?? []) for (const p of podsOf(g, decks)) n.set(p, (n.get(p) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1]); }, [games, decks]);
  const list = useMemo(() => (games ?? []).filter(g => !pod || podsOf(g, decks).includes(pod)), [games, decks, pod]);
  const names = useMemo(() => byPlayer(games ?? []).map(p => p.label), [games]);

  const letGo = () => { setLeft(null); try { localStorage.removeItem(FINISHED); } catch { /* private mode */ } };
  const save = async (g: Game) => { await api.save(g); if (form?.filled) letGo(); setGames(l => newestFirst([...(l ?? []).filter(x => x.id !== g.id), g])); setForm(null); setRemoved(null); };
  const remove = async (g: Game) => {
    setProblem(null);
    try { await api.remove(g.id); setGames(l => (l ?? []).filter(x => x.id !== g.id)); setRemoved(g); } catch { setProblem("That game couldn't be deleted. Try again."); }
  };
  const undo = async () => { if (removed) try { await save(removed); } catch { setProblem("That couldn't be undone. Try again."); } };

  const table = (title: string, what: string, rows: Tally[], none: string) => (
    <section className="min-w-0">
      <h2 className="text-lg font-semibold mb-2">{title}</h2>
      {rows.length === 0 ? <p className={`text-sm ${soft}`}>{none}</p> : (
        <table className="w-full tabular-nums">
          <thead><tr className={`text-xs text-left ${soft}`}><th scope="col" className="py-1.5 pr-3 font-semibold">{what}</th><th scope="col" className="py-1.5 px-3 font-semibold text-right">Won</th><th scope="col" className="py-1.5 px-3 font-semibold text-right">Win rate</th><th scope="col" className="py-1.5 pl-3 font-semibold text-right">Even share</th></tr></thead>
          <tbody>{rows.map(t => (
            <tr key={t.key} className="border-t border-paper-200 dark:border-paper-800">
              <th scope="row" className="py-2.5 pr-3 text-left font-medium break-words">{t.deckId ? <Link href={`/decks/${t.deckId}`} className="hover:underline underline-offset-2">{t.label}</Link> : t.label}</th>
              <td className="py-2.5 px-3 text-right whitespace-nowrap">{t.wins} of {t.games}</td>
              <td className="py-2.5 px-3 text-right font-semibold">{percent(t.wins, t.games)}</td>
              <td className={`py-2.5 pl-3 text-right ${soft}`}>{percent(t.even, t.games)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </section>
  );
  const chip = (value: string | null, label: string, n: number) => (
    <button key={label} type="button" aria-pressed={pod === value} onClick={() => { setPod(value); setShown(PAGE); }}
      className={`text-sm px-3 py-1.5 rounded-full border font-medium transition-colors ${pod === value ? "gel-circle bg-transparent border-transparent text-sakura-700 dark:text-sakura-300" : "bg-white dark:bg-paper-900 border-paper-200 dark:border-paper-700 text-paper-700 dark:text-paper-300 hover:bg-paper-50 dark:hover:bg-paper-800"}`}>
      {label} <span className={pod === value ? "opacity-75" : soft}>{n}</span>
    </button>
  );
  const about = (g: Game) => [g.first !== undefined && g.players[g.first] && `${g.players[g.first].name} went first`, g.turns && plural(g.turns, "turn"), g.minutes && plural(g.minutes, "minute"), ...podsOf(g, decks)].filter(Boolean).join(", ");

  return (
    <>
      <Link href="/decks" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Decks</Link>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-3xl font-brand font-bold"><span className="washi">Game log</span></h1>
        {games && <div className="flex flex-wrap gap-2"><Link href="/life" className={neutralBtn}><HeartPulse className="w-4 h-4" aria-hidden /> Life counter</Link><button type="button" onClick={() => setForm({ start: [] })} className={primaryBtn}><Plus className="w-4 h-4" aria-hidden /> Log a game</button></div>}
      </div>
      {error && <div className="space-y-3"><Problem>{error}</Problem><button type="button" onClick={() => void load()} className={neutralBtn}>Try again</button></div>}
      {!games && !error && <p role="status" className={`flex items-center gap-2 ${soft}`}><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading games…</p>}
      {problem && <Problem>{problem}</Problem>}
      {removed && <p role="status" className="mb-5 flex flex-wrap items-center gap-3">Game deleted. <button type="button" onClick={() => void undo()} className={neutralBtn}>Undo</button></p>}
      {games && left && !form && <p role="status" className="mb-5 flex flex-wrap items-center gap-3">A game from the life counter isn&apos;t in the log yet. <button type="button" onClick={() => setForm({ filled: left, start: left.players })} className={neutralBtn}>Log it</button><button type="button" onClick={letGo} className={quietBtn}>Leave it out</button></p>}
      {games?.length === 0 && <p className="max-w-prose">No games yet. After a game, log who played, what they played and who won. Win rates for each deck, player and pod build up from there. Only you can see them.</p>}
      {games && games.length > 0 && (
        <>
          {pods.length > 0 && <div role="group" aria-label="Pod" className="flex flex-wrap items-center gap-2 mb-6">{chip(null, "Every game", games.length)}{pods.map(([p, n]) => chip(p, p, n))}</div>}
          <div className="grid lg:grid-cols-2 gap-x-12 gap-y-8">
            {table("Decks", "Deck", byDeck(list, decks), "No decks were noted in these games.")}
            {table("Players", "Player", byPlayer(list), "")}
          </div>
          <p className={`mt-4 text-sm max-w-prose ${soft}`}>Even share is the win rate if everyone at the table were as likely to win: 25% with four players. A handful of games says little either way.</p>
          <section className="mt-10">
            <h2 className="text-lg font-semibold mb-1">{pod ? `${pod} games` : "Games"}</h2>
            <ul className="divide-y divide-paper-200 dark:divide-paper-800">
              {list.slice(0, shown).map(g => (
                <li key={g.id} className="py-4 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
                  <div className="min-w-0 flex-1 basis-64">
                    <p className={`text-sm ${soft}`}>{longDate(g.on)}</p>
                    <p className="font-semibold break-words">{g.winner === null ? "A draw" : <>{g.players[g.winner].name} won{deckName(g.players[g.winner], decks) && ` with ${deckName(g.players[g.winner], decks)}`}</>}</p>
                    <p className="text-sm break-words">{g.winner === null ? "Played by " : "Against "}{g.players.filter((_, i) => i !== g.winner).map(p => `${p.name}${deckName(p, decks) ? ` (${deckName(p, decks)})` : ""}`).join(", ")}</p>
                    {about(g) && <p className={`text-sm ${soft}`}>{about(g)}</p>}
                    {g.notes && <p className="mt-1.5 text-sm max-w-prose whitespace-pre-line break-words">{g.notes}</p>}
                  </div>
                  <div className="flex gap-1 -ml-3 sm:ml-0">
                    <button type="button" onClick={() => setForm({ was: g, start: [] })} className={quietBtn}><Pencil className="w-4 h-4" aria-hidden /> Change</button>
                    <button type="button" onClick={() => void remove(g)} className={dangerBtn}><Trash2 className="w-4 h-4" aria-hidden /> Delete</button>
                  </div>
                </li>
              ))}
            </ul>
            {list.length > shown && <button type="button" onClick={() => setShown(n => n + PAGE)} className={`${neutralBtn} mt-3`}>Show more</button>}
          </section>
        </>
      )}
      {form && <GameForm key={form.was?.id ?? "new"} was={form.was} filled={form.filled} start={form.start} last={games?.[0]?.players} names={names} decks={decks} onSave={save} onClose={() => setForm(null)} />}
    </>
  );
}
