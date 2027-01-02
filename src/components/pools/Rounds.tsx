"use client";

// The rounds of an event, kept as they are played: their colors, every game, the cards that were hard to beat,
// and what to do about them before the next game

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, CircleDollarSign, Plus, Trash2, X } from "lucide-react";
import { pictureOf, type BrewCard } from "@/lib/brew";
import { BASIC_OF, COLORS, colorsOf, type Pool, type Round } from "@/lib/pools";
import type { Ratings } from "@/lib/poolAdvice";
import type { Slot } from "@/lib/poolMix";
import { answersTo, bringIn } from "@/lib/poolPrimer";
import { MARKS, choosing, handSize, handText, marksText, putGame, scoreOf, type Game, type Result } from "@/lib/poolRounds";
import { colorWords, names, type Archetype, type Texts } from "@/lib/poolWhy";
import { pairings, tipFor, watchColor, type SetCard } from "@/lib/setCards";
import { good, panelCls, soft, warm } from "../brew/parts";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { ManaIcon } from "../ManaIcon";
import { Colors } from "./PoolList";
import { ColorPart, PairPart } from "./Primer";

const upper = (t: string) => t[0].toUpperCase() + t.slice(1);
const fold = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const scoreText = (r: Pick<Round, "won" | "lost" | "drawn">) => `${r.won}-${r.lost}${r.drawn ? `-${r.drawn}` : ""}`;
const RESULTS: [Result, string][] = [["w", "Won"], ["l", "Lost"], ["d", "Drew"]];

interface Props { pool: Pool; deck: Slot[]; rest: BrewCard[]; /** The weakest cards of the deck, to make room */ weakest: BrewCard[]; ratings: Ratings | null; texts: Texts | null; themes: Archetype[]; set: SetCard[]; /** What the deck should win, 0 to 1 */ odds?: number; /** Shown next to the rounds */ aside?: React.ReactNode; onChange: (r: Round[], what?: string) => void; onNote: (n: string) => void }
export function Rounds(props: Props) {
  const { pool, onChange, onNote } = props, { rounds } = pool, [open, setOpen] = useState<number | null>(rounds.length && !scored(rounds.at(-1)!) ? rounds.length - 1 : null);
  const put = (i: number, v: Partial<Round>, what?: string) => onChange(rounds.map((r, k) => (k === i ? { ...r, ...(r.odds === undefined && props.odds !== undefined ? { odds: props.odds } : {}), ...v } : r)), what);
  const theme = (colors?: string) => (colors?.length === 2 ? props.themes.find(a => a.colors.length === 2 && [...a.colors].every(c => colors.includes(c))) : undefined);
  return (
    <div data-quiet className="grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-6 items-start">
      <div className="space-y-4">
        {rounds.length > 0 && <ol className={`divide-y divide-paper-200 dark:divide-paper-800 ${panelCls}`}>{rounds.map((r, i) => (
          <li key={i}>
            <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className="w-full min-h-14 px-4 py-2 flex items-center justify-between gap-3 text-left hover:bg-paper-50 dark:hover:bg-paper-800/60">
              <span className="min-w-0"><span className="block"><span className="font-semibold">Round {i + 1}</span>{r.vs && <span className={soft}> against {r.vs}</span>}</span>{(r.colors || !!r.hard?.length) && <span className={`flex flex-wrap items-center gap-x-2 text-sm ${soft}`}>{r.colors && <><Colors of={r.colors} />{theme(r.colors)?.name ?? upper(colorWords(r.colors))}</>}</span>}</span>
              <strong className={`shrink-0 tabular-nums ${!scored(r) ? soft : r.won > r.lost ? good : r.won < r.lost ? warm : ""}`}>{scored(r) ? `${r.won > r.lost ? "Won" : r.won < r.lost ? "Lost" : "Tied"} ${scoreText(r)}` : "Playing"}</strong>
            </button>
            {open === i && <div className="px-4 pb-5 pt-1"><OneRound {...props} r={r} n={i + 1} put={(v, what) => put(i, v, what)} onDrop={() => { onChange(rounds.filter((_, k) => k !== i), `removing round ${i + 1}`); setOpen(null); }} onClose={() => setOpen(null)} /></div>}
          </li>
        ))}</ol>}
        {!rounds.length && <p>Start a round when you sit down. Fill in what you see as you play, and this tells you what to change before the next game.</p>}
        <button type="button" onClick={() => { const mine = colorsOf(pool.cards); onChange([...rounds, { vs: "", won: 0, lost: 0, drawn: 0, games: [], ...(mine ? { mine } : {}), ...(props.odds !== undefined ? { odds: props.odds } : {}) }], `starting round ${rounds.length + 1}`); setOpen(rounds.length); }} className={rounds.length && !scored(rounds.at(-1)!) ? neutralBtn : primaryBtn}><Plus className="w-4 h-4" aria-hidden /> Start round {rounds.length + 1}</button>
      </div>
      <div className="space-y-5">{props.aside}<div><label htmlFor="pool-note" className={labelCls}>Notes on the event</label><textarea id="pool-note" rows={6} maxLength={2000} defaultValue={pool.note ?? ""} onBlur={e => { if (e.target.value !== (pool.note ?? "")) onNote(e.target.value); }} placeholder="What worked, what you'd cut, prizes" className={inputCls} /></div></div>
    </div>
  );
}
const scored = (r: Round) => r.won + r.lost + r.drawn > 0;

function OneRound({ r, n, put, onDrop, onClose, deck, rest, weakest, ratings, texts, themes, set }: Props & { r: Round; n: number; put: (v: Partial<Round>, what?: string) => void; onDrop: () => void; onClose: () => void }) {
  const id = useId(), colors = r.colors ?? "", games = r.games ?? [], old = !r.games && scored(r);
  const setGames = (g: Game[]) => put({ games: g, ...scoreOf(g) });
  const toggle = (c: string) => put({ colors: COLORS.filter(x => (x === c ? !colors.includes(x) : colors.includes(x))).join("") });
  const set1 = (i: number, v: Partial<Game>) => setGames(putGame(games, i, v));
  // The next game is there to fill in until someone has won two
  const over = r.won >= 2 || r.lost >= 2, shown: Game[] = over || games.length >= 5 || (games.length > 0 && !games.at(-1)!.r) ? games : [...games, {}];
  return (
    <div className="space-y-5">
      <div className="grid sm:grid-cols-2 gap-4">
        <div><label htmlFor={`${id}-vs`} className={labelCls}>Against</label><input id={`${id}-vs`} defaultValue={r.vs} maxLength={60} autoComplete="off" onBlur={e => { const vs = e.target.value.trim(); if (vs !== r.vs) put({ vs }); }} placeholder="Name, if you like" className={inputCls} /></div>
        <div><span className={labelCls}>Their colors</span><div role="group" aria-label="Their colors" className="flex gap-1">{COLORS.map(c => <button key={c} type="button" aria-pressed={colors.includes(c)} aria-label={colorWords(c)} title={BASIC_OF[c]} onClick={() => toggle(c)} className={`p-2 rounded-lg border-2 ${colors.includes(c) ? "border-sakura-500 bg-sakura-100 dark:bg-sakura-900" : "border-transparent opacity-60 hover:bg-paper-100 dark:hover:bg-paper-800"}`}><ManaIcon symbol={c} size={26} /></button>)}</div></div>
      </div>
      {old ? <div className="flex flex-wrap items-center gap-3"><p>{scoreText(r)} in games.</p><button type="button" onClick={() => put({ games: [...Array<Game>(r.won).fill({ r: "w" }), ...Array<Game>(r.lost).fill({ r: "l" }), ...Array<Game>(r.drawn).fill({ r: "d" })] })} className={neutralBtn}>Change the games</button></div>
        : <ol className="divide-y divide-paper-200 dark:divide-paper-800">{shown.map((g, i) => (
          <li key={i} className="py-3 first:pt-0 space-y-2"><div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="w-16 font-semibold">Game {i + 1}</span>
            <span role="group" aria-label={`Game ${i + 1}`} className="inline-flex gap-1">{RESULTS.map(([v, label]) => <button key={v} type="button" aria-pressed={g.r === v} onClick={() => set1(i, { r: g.r === v ? undefined : v })} className={`min-h-11 px-3.5 rounded-lg text-sm font-semibold border-2 ${g.r === v ? "border-sakura-500 bg-sakura-100 dark:bg-sakura-900" : "border-transparent bg-paper-100 dark:bg-paper-800"}`}>{label}</button>)}</span></div>
            <Chooser games={games} i={i} vs={r.vs} put={v => set1(i, v)} />
            <div><span role="group" aria-label={`Play or draw in game ${i + 1}`} className="inline-flex gap-1">{([[true, "On the play"], [false, "On the draw"]] as const).map(([v, label]) => <button key={label} type="button" aria-pressed={g.first === v} onClick={() => set1(i, { first: g.first === v ? undefined : v })} className={`min-h-11 px-3 rounded-lg text-sm border-2 ${g.first === v ? "border-sakura-500 bg-sakura-100 dark:bg-sakura-900 font-semibold" : "border-transparent"}`}>{label}</button>)}</span></div>
            <Hand g={g} n={i + 1} playing={!g.r} put={v => set1(i, v)} />
            <Happened g={g} n={i + 1} put={v => set1(i, v)} />
          </li>
        ))}</ol>}
      <Hard names={r.hard ?? []} set={set} onPut={hard => put({ hard })} />
      <div><label htmlFor={`${id}-note`} className={labelCls}>What did you learn?</label><textarea id={`${id}-note`} rows={2} maxLength={1000} defaultValue={r.note ?? ""} onBlur={e => { const note = e.target.value.trim(); if (note !== (r.note ?? "")) put({ note }); }} placeholder="Kept a slow hand, should have blocked more" className={inputCls} /></div>
      {texts && (colors || !!r.hard?.length) && <Next colors={colors} hard={r.hard ?? []} {...{ deck, rest, weakest, ratings, texts, themes, set }} />}
      <div className="flex flex-wrap justify-between gap-2"><button type="button" onClick={onDrop} aria-label={`Remove round ${n}`} className={`${quietBtn} -ml-3`}><Trash2 className="w-4 h-4" aria-hidden /> Remove</button><button type="button" onClick={onClose} className={neutralBtn}>Done</button></div>
    </div>
  );
}

const chip = (on: boolean) => `min-h-11 px-3 rounded-lg text-sm font-semibold border-2 ${on ? "border-sakura-500 bg-sakura-100 dark:bg-sakura-900" : "border-transparent bg-paper-100 dark:bg-paper-800"}`;
/** Who chooses to play or draw: a coin for the first game, or how the roll at the table went, and the loser after that */
function Chooser({ games, i, vs, put }: { games: Game[]; i: number; vs: string; put: (v: Partial<Game>) => void }) {
  const mine = choosing(games, i), them = vs || "They", [turning, setTurning] = useState(false), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (i > 0) return mine === null || games[i]?.r ? null : <p className="text-sm">{games[i - 1].r === "d" ? "After a draw the same player chooses again" : games[i - 1].r === "l" ? "You lost the last game" : "They lost the last game"}: <strong>{mine ? "you choose" : vs ? `${vs} chooses` : "they choose"}</strong> to play or draw.</p>;
  // Once the game is over it only matters if it was filled in
  if (games[0]?.r && mine === null) return null;
  // The coin has fallen before it is shown, so nothing tapped meanwhile is lost
  const flip = () => { put({ choice: crypto.getRandomValues(new Uint8Array(1))[0] < 128 }); setTurning(true); clearTimeout(timer.current); timer.current = setTimeout(() => setTurning(false), 900); };
  return (
    <div>
      <span className={labelCls}>Who chooses to play or draw?</span>
      <div role="group" aria-label="Who chooses to play or draw" className="flex flex-wrap items-center gap-1">
        <button type="button" disabled={turning} onClick={flip} className={`${neutralBtn} min-h-11`}><CircleDollarSign className={`w-5 h-5 ${turning ? "animate-spin motion-reduce:animate-none" : ""}`} aria-hidden /> {turning ? "Flipping…" : "Flip a coin"}</button>
        {([[true, "I do"], [false, "They do"]] as const).map(([v, label]) => <button key={label} type="button" disabled={turning} aria-pressed={!turning && mine === v} onClick={() => put({ choice: mine === v ? undefined : v })} className={chip(!turning && mine === v)}>{label}</button>)}
      </div>
      <p role="status" className={`min-h-8 pt-1 text-lg font-brand font-bold ${turning ? "invisible" : ""}`}>{turning || mine === null ? "" : mine ? "You choose" : vs ? `${them} chooses` : "They choose"}</p>
    </div>
  );
}
/** What happened in a game, a tap for each. Open for a game played while the page is open, a line of words later. */
function Happened({ g, n, put }: { g: Game; n: number; put: (v: Partial<Game>) => void }) {
  const [fresh] = useState(!g.r), [asked, setAsked] = useState<boolean | null>(null), open = asked ?? (fresh && Object.keys(g).length > 0), said = marksText(g), had = g.marks ?? [];
  const group = (who: "me" | "them" | "both", title: string, more?: React.ReactNode) => <div role="group" aria-label={`${title}, game ${n}`}><span className={labelCls}>{title}</span><div className="flex flex-wrap gap-1">{MARKS.filter(m => m.who === who).map(m => <button key={m.id} type="button" aria-pressed={had.includes(m.id)} onClick={() => put({ marks: had.includes(m.id) ? had.filter(x => x !== m.id) : [...had, m.id] })} className={chip(had.includes(m.id))}>{m.label}</button>)}{more}</div></div>;
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setAsked(!open)} className="min-h-11 w-full flex items-center justify-between gap-3 text-left text-sm"><span className="min-w-0"><span className="font-semibold">What happened</span>{said && <span>: {said[0].toLowerCase() + said.slice(1)}</span>}</span><ChevronDown aria-hidden className={`w-5 h-5 shrink-0 ${open ? "rotate-180" : ""}`} /></button>
      {open && <div className="pt-1 pb-2 space-y-3">
        {group("me", "Me")}
        {group("them", "Them", <button type="button" aria-pressed={!!g.theirs} onClick={() => put({ theirs: (g.theirs ?? 0) >= 4 ? undefined : (g.theirs ?? 0) + 1 })} className={chip(!!g.theirs)}>{g.theirs ? `Mulligan to ${7 - g.theirs}` : "Mulligan"}</button>)}
        {group("both", "The game")}
        <p className={`text-sm ${soft}`}>Tap their mulligan again for each one more.</p>
      </div>}
    </div>
  );
}

/** The opening hand of a game: mulligans, lands against spells, and a word about it. Open while the game is on. */
function Hand({ g, n, playing, put }: { g: Game; n: number; playing: boolean; put: (v: Partial<Game>) => void }) {
  const id = useId(), [asked, setAsked] = useState<boolean | null>(null), open = asked ?? playing, size = handSize(g), said = handText(g);
  const pick = (label: string, group: string, on: boolean, go: () => void, full: string) => <button key={label} type="button" aria-pressed={on} aria-label={`${full}, ${group}`} onClick={go} className={`min-h-11 rounded-lg text-sm font-semibold tabular-nums border-2 ${on ? "border-sakura-500 bg-sakura-100 dark:bg-sakura-900" : "border-transparent bg-paper-100 dark:bg-paper-800"}`}>{label}</button>;
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setAsked(!open)} className="min-h-11 w-full flex items-center justify-between gap-3 text-left text-sm"><span className="min-w-0"><span className="font-semibold">Opening hand</span>{said && <span>: {said[0].toLowerCase() + said.slice(1)}</span>}{!open && g.hand && <span className={`block ${soft}`}>{g.hand}</span>}</span><ChevronDown aria-hidden className={`w-5 h-5 shrink-0 ${open ? "rotate-180" : ""}`} /></button>
      {open && <div className="pt-1 pb-2 space-y-3 max-w-md">
        <div role="group" aria-label={`Mulligans in game ${n}`}><span className={labelCls}>Mulligans</span><div className="grid grid-cols-8 gap-1">{[0, 1, 2, 3, 4].map(m => pick(`${m}`, `game ${n}`, g.mull === m, () => put({ mull: g.mull === m ? undefined : m }), m === 1 ? "1 mulligan" : `${m} mulligans`))}</div></div>
        <div role="group" aria-label={`Lands kept in game ${n}`}><span className={labelCls}>Lands in the {size} you kept</span><div className="grid grid-cols-8 gap-1">{Array.from({ length: size + 1 }, (_, k) => pick(`${k}`, `game ${n}`, g.lands === k, () => put({ lands: g.lands === k ? undefined : k }), k === 1 ? "1 land" : `${k} lands`))}</div></div>
        <div><label htmlFor={`${id}-hand`} className={labelCls}>About that hand</label><input id={`${id}-hand`} key={g.hand ?? ""} defaultValue={g.hand ?? ""} maxLength={300} autoComplete="off" onBlur={e => { const hand = e.target.value.trim(); if (hand !== (g.hand ?? "")) put({ hand }); }} placeholder="Two cheap creatures, no blue mana" className={inputCls} /></div>
      </div>}
    </div>
  );
}

/** The cards that were hard to beat, found by typing part of the name */
function Hard({ names: had, set, onPut }: { names: string[]; set: SetCard[]; onPut: (l: string[]) => void }) {
  const id = useId(), [q, setQ] = useState(""), find = fold(q.trim());
  const hits = find ? set.filter(c => !had.includes(c.n) && fold(c.n).includes(find)).sort((a, b) => Number(fold(b.n).startsWith(find)) - Number(fold(a.n).startsWith(find)) || a.n.localeCompare(b.n)).slice(0, 6) : [];
  const add = (name: string) => { if (!had.includes(name)) onPut([...had, name]); setQ(""); };
  return (
    <div>
      <label htmlFor={`${id}-q`} className={labelCls}>Cards that were hard to deal with</label>
      {had.length > 0 && <ul className="mb-2 flex flex-wrap gap-1.5">{had.map(n => <li key={n} className="inline-flex items-center rounded-lg bg-paper-100 dark:bg-paper-800 pl-3 text-sm font-medium">{n}<button type="button" onClick={() => onPut(had.filter(x => x !== n))} aria-label={`Take ${n} off`} className="p-2.5"><X className="w-4 h-4" aria-hidden /></button></li>)}</ul>}
      <input id={`${id}-q`} value={q} maxLength={80} autoComplete="off" enterKeyHint="done" onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (q.trim()) add(hits[0]?.n ?? q.trim()); } }} placeholder="Type part of a card's name" className={inputCls} />
      {find && <ul className="mt-1 divide-y divide-paper-100 dark:divide-paper-800">{hits.map(c => <li key={c.id}><button type="button" onClick={() => add(c.n)} className="w-full min-h-11 px-2 flex items-center justify-between gap-3 text-left rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800">{c.n}<span className={`text-sm ${soft}`}>{c.type.split(" — ")[0].replace(/^Legendary /, "")}</span></button></li>)}
        {!hits.length && <li><button type="button" onClick={() => add(q.trim())} className="w-full min-h-11 px-2 text-left rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800">Add &ldquo;{q.trim()}&rdquo; as typed</button></li>}</ul>}
    </div>
  );
}

/** What to do about this opponent before the next game */
function Next({ colors, hard, deck, rest, weakest, ratings, texts, themes, set }: { colors: string; hard: string[]; texts: Texts } & Omit<Props, "pool" | "onChange" | "onNote" | "texts" | "odds" | "aside">) {
  const pair = useMemo(() => (colors.length === 2 ? pairings(set, ratings, themes).find(p => [...p.colors].every(c => colors.includes(c))) ?? null : null), [colors, set, ratings, themes]);
  const cards = hard.flatMap(n => { const c = set.find(x => x.n === n); return c ? [{ c, ...answersTo(c, deck, rest, ratings, texts) }] : []; });
  const bring = [...new Map([...cards.flatMap(x => x.bring), ...(pair ? bringIn(pair.styles, deck, rest, ratings, texts) : [])].map(c => [c.name, c])).values()].slice(0, 5);
  return (
    <section aria-label="Before the next game" className="pt-4 border-t border-paper-200 dark:border-paper-800 space-y-4">
      <h4 className="text-lg font-brand font-bold">Before the next game</h4>
      {bring.length > 0 && <div className="text-sm"><p><strong>Bring in:</strong> {names(bring)}.</p>{weakest.length > 0 && <p className={soft}>To make room, take out one of your weakest: {names(weakest)}.</p>}</div>}
      {cards.length > 0 && <ul className="space-y-3">{cards.map(({ c, have, bring: more }) => (
        <li key={c.id} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-3 text-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pictureOf(c.id)} alt="" loading="lazy" className="w-full aspect-[488/680] object-cover rounded-[4.5%/3.2%] bg-paper-200 dark:bg-paper-800" />
          <div className="space-y-1"><p className="font-semibold">{c.n}</p><p>{tipFor(c)}</p>
            {c.type.includes("Instant") || c.type.includes("Sorcery") ? have.length > 0 && <p>In your deck to stop it: {names(have, 6)}.</p> : <p>{have.length ? <>In your deck against it: {names(have, 6)}.</> : "Nothing in your deck removes it."}{more.length > 0 && <> Waiting in your pool: {names(more)}.</>}</p>}</div>
        </li>
      ))}</ul>}
      {pair && <div><h5 className="mb-1 font-semibold flex items-center gap-2"><Colors of={pair.colors} /> {pair.theme?.name ?? upper(colorWords(pair.colors))}</h5><PairPart p={pair} bring={[]} /></div>}
      {colors && set.length > 0 && <details><summary className="min-h-11 flex items-center cursor-pointer text-sm font-semibold text-sakura-700 dark:text-sakura-300">What they can do with mana open</summary><div className="grid sm:grid-cols-2 gap-x-6 gap-y-4 pt-1">{[...colors].map(c => <div key={c}><h5 className="mb-1 font-semibold flex items-center gap-2"><Colors of={c} /> {upper(colorWords(c))}</h5><ColorPart w={watchColor(c, set, ratings)} /></div>)}</div></details>}
    </section>
  );
}
