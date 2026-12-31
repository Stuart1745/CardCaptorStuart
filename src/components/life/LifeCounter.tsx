"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, getDocs } from "firebase/firestore";
import { Coins, Dices, LogOut, Maximize, Menu, Pencil, RotateCcw, Trophy, Undo2, Users } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { isAdminUser } from "@/lib/admin";
import type { Deck } from "@/lib/decks";
import { db } from "@/lib/firebase";
import { keepPages } from "@/lib/offline";
import { FINISHED, alive, goFirst, lastOne, newLife, places, toGame, type Life } from "@/lib/life";
import { Dialog, todayDate } from "../collection/ui";
import { neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { SeatPanel } from "./SeatPanel";
import { SetupGame, type Setup } from "./SetupGame";

const KEEP = "ccs-life", LAST = "ccs-life-setup";
/** Taps close together are undone together */
const TOGETHER = 1500;
type Saved = { now: Life; past: Life[] };
const random = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const read = <T,>(key: string): T | null => { try { return JSON.parse(localStorage.getItem(key) ?? "null") as T | null; } catch { return null; } };
const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode: it lasts until the page is closed */ } };

/** A life counter for one phone in the middle of the table. */
export function LifeCounter() {
  const { user } = useAuth(), router = useRouter(), isOwner = isAdminUser(user);
  const [state, setState] = useState<Saved | null>(null), [ready, setReady] = useState(false);
  const [setup, setSetup] = useState(false), [menu, setMenu] = useState(false), [ending, setEnding] = useState(false), [rolled, setRolled] = useState<string | null>(null);
  /** Who was the last one standing when the winner was waved off, so it isn't said again */
  const [playOn, setPlayOn] = useState<number | null>(null);
  const [decks, setDecks] = useState<Deck[]>([]), [before, setBefore] = useState<Setup | null>(null);
  const last = useRef({ key: "", at: 0 });

  /* eslint-disable react-hooks/set-state-in-effect -- read from this browser's storage */
  useEffect(() => { setState(read<Saved>(KEEP)); setBefore(read<Setup>(LAST)); setReady(true); }, []);
  /* eslint-enable react-hooks/set-state-in-effect */
  useEffect(() => { if (ready) write(KEEP, state && { ...state, past: state.past.slice(-20) }); }, [state, ready]);
  useEffect(() => { if (db) void getDocs(collection(db, "decks")).then(s => setDecks(s.docs.map(d => ({ id: d.id, ...d.data() }) as Deck).filter(d => !d.apart).sort((a, b) => a.name.localeCompare(b.name))), () => { /* names can be typed */ }); }, []);

  const playing = !!state;
  useEffect(() => { if (playing) void keepPages(); }, [playing]);
  // Keep the screen on. The browser lets go whenever the page is hidden, so ask again each time it's back.
  useEffect(() => {
    if (!playing || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null, gone = false;
    const ask = () => { if (document.visibilityState === "visible") void navigator.wakeLock.request("screen").then(l => { if (gone) void l.release(); else lock = l; }, () => { /* low battery */ }); };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => { gone = true; document.removeEventListener("visibilitychange", ask); void lock?.release(); };
  }, [playing]);

  /** Change the game. The same `key` again within a moment is one step to undo. */
  const change = useCallback((to: (l: Life) => Life, key = "") => {
    const at = Date.now(), same = !!key && last.current.key === key && at - last.current.at < TOGETHER;
    last.current = { key, at };
    setState(s => { if (!s) return s; const now = to(s.now); return now === s.now ? s : { now, past: same ? s.past : [...s.past, s.now].slice(-100) }; });
  }, []);
  const undo = () => { last.current.key = ""; setState(s => (s?.past.length ? { now: s.past.at(-1)!, past: s.past.slice(0, -1) } : s)); };
  const begin = (g: Setup) => { write(LAST, g); setBefore(g); setState({ now: newLife(g.who, g.start, g.sides, new Date().toISOString()), past: [] }); setSetup(false); setMenu(false); setPlayOn(null); setRolled(null); };
  const leave = () => { if (document.fullscreenElement) void document.exitFullscreen(); router.push("/decks"); };

  if (!ready) return <main className="flex-1 min-h-dvh" />;
  if (!state || setup) return <SetupGame before={before} decks={decks} running={!!state} onStart={begin} onBack={() => (state ? setSetup(false) : leave())} />;

  const game = state.now, n = game.seats.length, spots = places(n, game.sides), rows = Math.max(...spots.map(p => p.row));
  const winner = lastOne(game), name = (i: number) => game.seats[i].name || `Player ${i + 1}`;
  const finish = (w: number | null) => {
    write(FINISHED, toGame(game, w, new Date(), todayDate()));
    setState(null);
    if (document.fullscreenElement) void document.exitFullscreen();
    router.push("/decks/games?from=life");
  };
  const again = () => begin({ who: game.seats.map(({ name, deck, deckId, art, two }) => ({ name, deck, deckId, art, two })), start: game.start, sides: game.sides });
  const roll = (sides: number) => setRolled(sides === 2 ? (random(2) ? "Heads" : "Tails") : `${random(sides) + 1}`);
  const over = winner !== null && playOn !== winner;
  if (winner === null && playOn !== null) setPlayOn(null);

  return (
    <main className="fixed inset-0 z-[90] bg-black text-white select-none overflow-hidden touch-manipulation" style={{ padding: "env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)" }}>
      <h1 className="sr-only">Life counter</h1>
      <div className="grid grid-cols-2 gap-1 h-full" style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
        {game.seats.map((s, i) => <SeatPanel key={i} game={game} index={i} place={spots[i]} change={change} />)}
      </div>
      <button type="button" onClick={() => { setRolled(null); setMenu(true); }} aria-label="Menu" style={{ top: rows === 3 ? "66.67%" : "50%" }}
        className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-14 h-14 rounded-full border-4 border-black bg-white text-black flex items-center justify-center"><Menu className="w-6 h-6" aria-hidden /></button>

      {menu && (
        <Dialog title={`${game.turn === undefined ? "Game" : `Round ${game.round}`}`} onClose={() => setMenu(false)}>
          {rolled && <p role="status" className="mb-4 text-center text-6xl font-bold tabular-nums">{rolled}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={!state.past.length} onClick={undo} className={neutralBtn}><Undo2 className="w-4 h-4" aria-hidden /> Undo</button>
            <button type="button" onClick={() => { const a = alive(game); if (!a.length) return; const i = a[random(a.length)]; change(l => goFirst(l, i)); setRolled(`${name(i)} goes first`); }} className={neutralBtn}><Users className="w-4 h-4" aria-hidden /> Who goes first?</button>
            <button type="button" onClick={() => roll(20)} className={neutralBtn}><Dices className="w-4 h-4" aria-hidden /> Roll a d20</button>
            <button type="button" onClick={() => roll(6)} className={neutralBtn}><Dices className="w-4 h-4" aria-hidden /> Roll a d6</button>
            <button type="button" onClick={() => roll(2)} className={neutralBtn}><Coins className="w-4 h-4" aria-hidden /> Flip a coin</button>
            <button type="button" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => {}); setMenu(false); }} className={neutralBtn}><Maximize className="w-4 h-4" aria-hidden /> Full screen</button>
          </div>
          <div className="mt-5 pt-5 border-t border-paper-200 dark:border-paper-800 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => { setMenu(false); setEnding(true); }} className={primaryBtn}><Trophy className="w-4 h-4" aria-hidden /> End the game</button>
            <button type="button" onClick={() => { setMenu(false); setSetup(true); }} className={neutralBtn}><Pencil className="w-4 h-4" aria-hidden /> New game</button>
            <button type="button" onClick={leave} className={`${quietBtn} justify-center col-span-2`}><LogOut className="w-4 h-4" aria-hidden /> Leave; the game stays here</button>
          </div>
        </Dialog>
      )}
      {(ending || over) && (
        <Dialog title={over && !ending ? `${name(winner!)} wins` : "Who won?"} onClose={() => { setEnding(false); setPlayOn(winner); }}>
          {over && !ending ? (
            <div className="flex flex-wrap gap-2">
              {isOwner && <button type="button" onClick={() => finish(winner)} className={primaryBtn}>Log this game</button>}
              <button type="button" onClick={again} className={isOwner ? neutralBtn : primaryBtn}><RotateCcw className="w-4 h-4" aria-hidden /> Play again</button>
              <button type="button" onClick={() => setPlayOn(winner)} className={quietBtn}>Not over yet</button>
            </div>
          ) : isOwner ? (
            <>
              <ul className="space-y-2">{game.seats.map((s, i) => <li key={i}><button type="button" onClick={() => finish(i)} className={`${neutralBtn} w-full`}>{name(i)}{s.deck && `, ${s.deck}`}</button></li>)}<li><button type="button" onClick={() => finish(null)} className={`${neutralBtn} w-full`}>It was a draw</button></li></ul>
              <p className="mt-4 text-sm text-paper-600 dark:text-paper-300">Next you can check it and add notes before it goes in the game log.</p>
              <button type="button" onClick={() => { setEnding(false); again(); }} className={`${quietBtn} -ml-3 mt-2`}>Start over without logging it</button>
            </>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { setEnding(false); again(); }} className={primaryBtn}><RotateCcw className="w-4 h-4" aria-hidden /> Play again</button>
              <button type="button" onClick={() => { setEnding(false); setState(null); }} className={neutralBtn}>Clear the table</button>
            </div>
          )}
        </Dialog>
      )}
    </main>
  );
}
