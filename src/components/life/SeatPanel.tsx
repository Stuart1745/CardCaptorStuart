"use client";

import React, { useEffect, useRef, useState } from "react";
import { Crown, DoorOpen, Minus, Plus, Shield, SkipForward, X } from "lucide-react";
import { COUNTERS, MARKERS, addCounter, addHit, addLife, goFirst, hold, outBecause, passTurn, say, type Counter, type Life, type Marker, type Place } from "@/lib/life";

/** One color a seat, dark enough for white numbers */
const COLORS = ["#8a1f52", "#1c4f8c", "#2a6339", "#6d4308", "#51328a", "#155e63"];
type Change = (to: (l: Life) => Life, key?: string) => void;

/** Tap for one; hold for ten, and ten more for as long as it is held. */
function useHold(act: (by: number) => void) {
  const timer = useRef<ReturnType<typeof setInterval> | null>(null), held = useRef(false), latest = useRef(act);
  useEffect(() => { latest.current = act; });
  const stop = () => { if (timer.current) clearInterval(timer.current); timer.current = null; };
  useEffect(() => stop, []);
  return {
    onPointerDown: () => { held.current = false; stop(); timer.current = setInterval(() => { held.current = true; latest.current(10); }, 600); },
    onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClick: () => { if (!held.current) latest.current(1); held.current = false; },
  };
}

/** One player's part of the screen, turned to face them. */
export function SeatPanel({ game, index: i, place, change }: { game: Life; index: number; place: Place; change: Change }) {
  const s = game.seats[i], name = s.name || `Player ${i + 1}`, out = outBecause(s), mine = game.turn === i, sideways = Math.abs(place.turn) === 90;
  const [open, setOpen] = useState(false), [delta, setDelta] = useState(0);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (settle.current) clearTimeout(settle.current); }, []);
  const step = (by: number) => {
    change(l => addLife(l, i, by), `life ${i}`);
    setDelta(d => d + by);
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => setDelta(0), 1500);
  };
  const down = useHold(n => step(-n)), up = useHold(n => step(n));
  const hits = s.hits.flatMap((h, from) => h.map((n, which) => ({ from, n, which }))).filter(h => h.n), most = Math.max(0, ...hits.map(h => h.n));
  const chips = [...(most ? [`${most} from a commander`] : []), ...(Object.keys(COUNTERS) as Counter[]).filter(c => s.counters[c]).map(c => (c === "tax" ? `Tax ${s.counters.tax * 2}` : `${COUNTERS[c]} ${s.counters[c]}`)), ...(Object.keys(MARKERS) as Marker[]).filter(m => game.holds[m] === i).map(m => MARKERS[m])];
  const small = "pointer-events-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-black/45 text-sm font-semibold active:bg-black/70";

  return (
    <section aria-label={name} className="relative overflow-hidden rounded-xl" style={{ gridColumn: place.wide ? "1 / -1" : place.col, gridRow: place.row, background: COLORS[i], containerType: "size" }}>
      <div className="absolute left-1/2 top-1/2" style={{ width: sideways ? "100cqh" : "100cqw", height: sideways ? "100cqw" : "100cqh", transform: `translate(-50%, -50%) rotate(${place.turn}deg)`, containerType: "size" }}>
        {s.art && <div aria-hidden className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `linear-gradient(rgb(0 0 0 / .5), rgb(0 0 0 / .5)), url("${s.art}")` }} />}
        {mine && <div aria-hidden className="absolute inset-0 z-[1] rounded-xl ring-inset ring-[5px] ring-white pointer-events-none" />}
        {open ? <Details game={game} i={i} name={name} wide={!!place.wide} change={change} onClose={() => setOpen(false)} /> : (
          <>
            <button type="button" {...down} aria-label={`${name}: lose 1 life`} className="absolute inset-y-0 left-0 w-1/2 flex items-center justify-start pl-[4cqw] active:bg-black/20"><Minus className="w-8 h-8 opacity-80" aria-hidden /></button>
            <button type="button" {...up} aria-label={`${name}: gain 1 life`} className="absolute inset-y-0 right-0 w-1/2 flex items-center justify-end pr-[4cqw] active:bg-black/20"><Plus className="w-8 h-8 opacity-80" aria-hidden /></button>
            <div className={`absolute inset-0 pointer-events-none flex flex-col items-center justify-between pb-2.5 px-3 text-center ${place.wide ? "pt-9" : "pt-2.5"} ${out ? "bg-black/65" : ""}`}>
              <p className="max-w-full truncate font-semibold [text-shadow:0_1px_3px_rgb(0_0_0/.8)]">{name}{s.deck && s.name && <span className="font-normal">, {s.deck}</span>}</p>
              <div className="relative">
                <p className="font-bold leading-none tabular-nums [text-shadow:0_2px_8px_rgb(0_0_0/.7)]" style={{ fontSize: "min(42cqh, 34cqw)" }} aria-live="polite">{s.life}</p>
                {delta !== 0 && <p aria-hidden className="absolute left-full top-0 ml-2 text-2xl font-bold tabular-nums">{delta > 0 ? `+${delta}` : `−${-delta}`}</p>}
              </div>
              <div className="flex max-w-full flex-col items-center gap-1.5">
                {(out || chips.length > 0) && <p className="max-w-full truncate text-sm font-semibold [text-shadow:0_1px_3px_rgb(0_0_0/.8)]">{out ? (/life|game/.test(out) ? `Out: ${out.replace("Out of the game", "conceded")}` : `Out: ${out}`) : chips.join(", ")}</p>}
                <div className="flex gap-2">
                  <button type="button" onClick={() => setOpen(true)} aria-label={`${name}: damage and counters`} className={small}><Shield className="w-4 h-4" aria-hidden /> Counters</button>
                  {mine && <button type="button" onClick={() => change(passTurn)} className={`${small} !bg-white !text-black`}><SkipForward className="w-4 h-4" aria-hidden /> Pass turn</button>}
                  {game.turn === undefined && !out && <button type="button" onClick={() => change(l => goFirst(l, i))} aria-label={`${name} goes first`} className={small}>I go first</button>}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

/** Commander damage from each opponent, other counters, and the monarch and initiative. */
function Details({ game, i, name, wide, change, onClose }: { game: Life; i: number; name: string; wide: boolean; change: Change; onClose: () => void }) {
  const s = game.seats[i], out = outBecause(s);
  const row = (key: string, label: string, n: number, by: (d: number) => (l: Life) => Life, full?: number, color?: string) => (
    <li key={key} className="flex items-center gap-1 py-0.5">
      {color && <span aria-hidden className="mr-0.5 w-3 h-3 shrink-0 rounded-full border border-white/70" style={{ background: color }} />}
      <span className="flex-1 min-w-0 text-[13px] leading-tight line-clamp-2 [overflow-wrap:anywhere]">{label}</span>
      <button type="button" disabled={!n} onClick={() => change(by(-1), key)} aria-label={`One less: ${label}`} className="p-2.5 rounded-full bg-white/15 active:bg-white/30 disabled:opacity-30"><Minus className="w-4 h-4" aria-hidden /></button>
      <span className={`w-7 text-center text-lg font-bold tabular-nums ${full && n >= full ? "text-amber-300" : ""}`}>{n}</span>
      <button type="button" onClick={() => change(by(1), key)} aria-label={`One more: ${label}`} className="p-2.5 rounded-full bg-white/15 active:bg-white/30"><Plus className="w-4 h-4" aria-hidden /></button>
    </li>
  );
  const pill = "inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-semibold";
  return (
    <div className="absolute inset-0 z-[2] flex flex-col bg-black/85">
      {/* Room for the menu button, which covers the corner or the middle of this edge */}
      <div className={`flex items-center justify-between pt-1.5 ${wide ? "gap-16 pl-3 pr-1.5" : "gap-2 px-9"}`}>
        <p className="min-w-0 truncate font-semibold">{name}: <span className="tabular-nums">{s.life}</span></p>
        <button type="button" onClick={onClose} aria-label={`Close ${name}'s counters`} className="p-2.5 rounded-full bg-white/15 active:bg-white/30"><X className="w-4 h-4" aria-hidden /></button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pb-3 touch-auto">
        <div className="grid gap-x-6 gap-y-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 10.5rem), 1fr))" }}>
        <div><h2 className="text-xs font-semibold text-white/80">Commander damage taken from</h2>
        <ul>{game.seats.flatMap((from, k) => ([0, 1] as const).filter(w => !w || from.two).map(w => row(`hit ${i} ${k} ${w}`, `${k === i ? "Yours" : from.name || `Player ${k + 1}`}${from.two ? (w ? ", second" : ", first") : ""}`, s.hits[k][w], d => l => addHit(l, i, k, w, d), 21, COLORS[k])))}</ul></div>
        <div><h2 className="text-xs font-semibold text-white/80">Counters</h2>
        <ul>{(Object.keys(COUNTERS) as Counter[]).map(c => row(`${c} ${i}`, c === "tax" ? `Commander casts${s.counters.tax ? ` (${s.counters.tax * 2} more)` : ""}` : COUNTERS[c], s.counters[c], d => l => addCounter(l, i, c, d), c === "poison" ? 10 : undefined))}</ul></div>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {(Object.keys(MARKERS) as Marker[]).map(m => <button key={m} type="button" aria-pressed={game.holds[m] === i} onClick={() => change(l => hold(l, m, i))} className={`${pill} ${game.holds[m] === i ? "bg-white text-black" : "bg-white/15"}`}><Crown className="w-4 h-4" aria-hidden /> {MARKERS[m]}</button>)}
          <button type="button" onClick={() => { change(l => say(l, i)); onClose(); }} className={`${pill} bg-white/15`}><DoorOpen className="w-4 h-4" aria-hidden /> {out ? "Still in the game" : "Out of the game"}</button>
        </div>
      </div>
    </div>
  );
}
