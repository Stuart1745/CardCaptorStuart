"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CircleCheck, Target, X } from "lucide-react";
import { LIMITS, MOST_THEMES, aimCheck, asksOf, deckThemes, hasTheme, plural, themeLabel } from "@/lib/aim";
import type { Brew, BrewCard } from "@/lib/brew";
import { cardKey } from "@/lib/cardName";
import type { Facts } from "@/lib/deckIdeas";
import { BRACKETS, BRACKET_SUMMARY, bracketLabel, gameChangersIn, requestBracketEstimate, type BracketEstimate } from "@/lib/decks";
import { Dialog } from "../collection/ui";
import { inputCls, labelCls, neutralBtn, primaryBtn } from "../formStyles";
import { frontOf, panelCls, soft } from "./parts";

const checked = new Map<string, BracketEstimate>();
/** What Commander Spellbook finds in the deck: combos, extra turns, land denial. Asked once the deck has been left alone for a moment; `est` is only ever for the cards as they are. */
export function useBracketCheck(cards: BrewCard[], wanted: boolean): { est: BracketEstimate | null; failed: boolean } {
  const key = cards.filter(c => c.board !== "sideboard").map(c => `${c.board[0]}${c.name}`).sort().join("|"), [failed, setFailed] = useState(""), [, setDone] = useState("");
  useEffect(() => {
    if (!wanted || !key || checked.has(key)) return;
    let live = true;
    const t = setTimeout(() => void requestBracketEstimate(cards).then(e => { if (e) checked.set(key, e); if (live) { if (e) setDone(key); else setFailed(key); } }), 1500);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands in for the cards
  }, [key, wanted]);
  return { est: wanted ? checked.get(key) ?? null : null, failed: failed === key };
}

const chip = (on: boolean) => `min-h-11 px-4 inline-flex items-center gap-1.5 rounded-full border text-sm font-medium transition-colors ${on ? "border-sakura-600 bg-sakura-100 dark:bg-sakura-950 dark:border-sakura-400" : "border-paper-300 dark:border-paper-700"}`;

/** Pick what the deck is about: what its commander asks for and its own cards say come first, then everything there is */
export function ThemePicker({ value, onChange, facts, commanders, cards = [] }: { value: string[]; onChange: (themes: string[]) => void; facts: Facts; commanders: string[]; /** Names of what is in the deck */ cards?: string[] }) {
  const [text, setText] = useState(""), who = commanders.join("|"), what = cards.join("|"), q = text.trim().toLowerCase(), full = value.length >= MOST_THEMES;
  const asks = useMemo(() => asksOf(who ? who.split("|") : [], facts), [who, facts]), about = useMemo(() => deckThemes(what ? what.split("|") : [], facts).slice(0, 6), [what, facts]);
  const all = [...Object.keys(facts.kinds), ...facts.types].filter(t => !value.includes(t)), found = q ? all.filter(t => themeLabel(t, facts).toLowerCase().includes(q) || t.toLowerCase().includes(q)).slice(0, 24) : null;
  // What is picked is shown above, so it isn't here a second time
  const button = (t: string, n?: number) => <button key={t} type="button" disabled={full} onClick={() => { onChange([...value, t]); setText(""); }} className={`${chip(false)} disabled:opacity-50`}>{themeLabel(t, facts)}{n !== undefined && <span className={`font-normal tabular-nums ${soft}`}>{n}</span>}</button>, left = (l: string[]) => l.filter(t => !value.includes(t));
  const row = (title: string, l: React.ReactNode[]) => l.length > 0 && <div key={title}><p className={`mb-2 text-sm ${soft}`}>{title}</p><div className="flex flex-wrap gap-2">{l}</div></div>;
  return (
    <div className="space-y-4">
      <Themes value={value} facts={facts} onRemove={t => onChange(value.filter(x => x !== t))} />
      <input type="search" aria-label="Find a theme or a creature type" value={text} onChange={e => setText(e.target.value)} placeholder="Goblins, artifacts, life gain" className={inputCls} />
      {full && <p className="text-sm">That&apos;s the most a deck can have here. Take one off to pick another.</p>}
      {found ? (found.length ? row("Found", found.map(t => button(t))) : <p className={`text-sm ${soft}`}>No theme or creature type by that name.</p>) : <>
        {row(commanders.length > 1 ? "Your commanders ask for" : "Your commander asks for", left(asks).map(t => button(t)))}
        {row("This deck already has a lot of", about.filter(a => !asks.includes(a.theme) && !value.includes(a.theme)).map(a => button(a.theme, a.cards)))}
        {row("Any deck", left(Object.keys(facts.kinds)).filter(t => !asks.includes(t) && !about.some(a => a.theme === t)).map(t => button(t)))}
        <p className={`text-sm ${soft}`}>For a creature type like Dragons, type its name.</p>
      </>}
    </div>
  );
}
/** The themes picked so far, each with a way to take it off */
export function Themes({ value, facts, onRemove }: { value: string[]; facts: Facts | null; onRemove: (theme: string) => void }) {
  if (!value.length) return null;
  return <ul aria-label="Picked themes" className="flex flex-wrap gap-2">{value.map(t => { const l = facts ? themeLabel(t, facts) : t.length > 1 ? plural(t) : "…"; return <li key={t}><button type="button" aria-label={`Take off ${l}`} onClick={() => onRemove(t)} className={chip(true)}>{l}<X className="w-4 h-4" aria-hidden /></button></li>; })}</ul>;
}

export function BracketField({ id, value, onChange }: { id: string; value: number | undefined; onChange: (bracket: number | undefined) => void }) {
  return (
    <div>
      <label className={labelCls} htmlFor={id}>Bracket to aim for</label>
      <select id={id} value={value ?? ""} onChange={e => onChange(e.target.value ? Number(e.target.value) : undefined)} className={inputCls}>
        <option value="">Any</option>{Object.keys(BRACKETS).map(n => <option key={n} value={n}>{bracketLabel(Number(n))}</option>)}
      </select>
    </div>
  );
}

/** Change what a deck is built towards */
export function AimDialog({ deck, facts, onSave, onClose }: { deck: Brew; facts: Facts | null; onSave: (a: Pick<Brew, "themes" | "aim">) => void; onClose: () => void }) {
  const [themes, setThemes] = useState(deck.themes ?? []), [aim, setAim] = useState(deck.aim), at = (b: BrewCard["board"]) => deck.cards.filter(c => c.board === b).map(c => c.name);
  return (
    <Dialog title="What it's built towards" wide onClose={onClose} footer={<div className="flex justify-end"><button type="button" onClick={() => onSave({ themes, aim })} className={primaryBtn}>Use these</button></div>}>
      <div className="space-y-6">
        <div><BracketField id="aim-bracket" value={aim} onChange={setAim} /><p className={`mt-1.5 text-sm ${soft}`}>{aim ? `${BRACKET_SUMMARY[aim][0].toUpperCase()}${BRACKET_SUMMARY[aim].slice(1)}.` : "Suggestions then may hold cards for any bracket."}</p></div>
        <div><span className={labelCls}>Themes</span>{facts ? <ThemePicker value={themes} onChange={setThemes} facts={facts} commanders={at("commander")} cards={at("main")} /> : <p role="status" className={soft}>Loading the themes…</p>}</div>
      </div>
    </Dialog>
  );
}

/** How the deck stands against its themes and bracket, and what is over the line */
export function AimPanel({ deck, facts, est, failed, onChange, onOpen }: { deck: Brew; facts: Facts | null; est: BracketEstimate | null; /** The combos couldn't be looked up */ failed: boolean; onChange: () => void; onOpen: (c: BrewCard) => void }) {
  const themes = deck.themes ?? [], { aim } = deck, spells = deck.cards.filter(c => c.board !== "sideboard" && !/\bLand\b/.test(c.type));
  if (!themes.length && !aim) return (
    <button type="button" onClick={onChange} className={`${neutralBtn} min-h-11 w-full sm:w-auto`}><Target className="w-4 h-4" aria-hidden /> Pick themes and a bracket</button>
  );
  const r = aim ? aimCheck(deck.cards, aim, est) : null, room = aim ? LIMITS[aim].changers - gameChangersIn(deck.cards).length : 0;
  const count = (t: string) => (facts ? spells.reduce((n, c) => { const f = facts.card(c.name); return n + (f && hasTheme(f, t, facts) ? c.qty : 0); }, 0) : null);
  const name = (n: string) => { const c = deck.cards.find(x => x.board !== "sideboard" && cardKey(x.name) === cardKey(n)); return c ? <button type="button" onClick={() => onOpen(c)} className="font-medium underline underline-offset-2">{frontOf(n)}</button> : frontOf(n); };
  return (
    <section aria-label="What it's built towards" className={`p-4 ${panelCls}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          {themes.length > 0 && <ul className="flex flex-wrap gap-x-4 gap-y-1">{themes.map(t => { const n = count(t); return <li key={t} className="font-semibold">{facts ? themeLabel(t, facts) : t.length > 1 ? plural(t) : "…"} {n !== null && <span className={`font-normal text-sm tabular-nums ${soft}`}>{n} {n === 1 ? "card" : "cards"}</span>}</li>; })}</ul>}
          {r && <p className="font-semibold flex items-center gap-2">{r.over.length ? <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden /> : <CircleCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />}{r.over.length ? `Over ${bracketLabel(aim!)}` : `Within ${bracketLabel(aim!)}`}</p>}
        </div>
        <button type="button" onClick={onChange} className={`${neutralBtn} shrink-0`}>Change</button>
      </div>
      {r && r.over.length > 0 && <ul className="mt-2 space-y-2 text-sm">{r.over.map((o, k) => <li key={k}><strong>{o.title}:</strong> {o.cards.map((n, i) => <React.Fragment key={n}><span className="whitespace-nowrap">{name(n)}{i < o.cards.length - 1 && ","}</span> </React.Fragment>)}</li>)}</ul>}
      {r && <p className={`mt-2 text-sm ${soft}`}>{[
        !r.over.length && (aim === 3 || aim === 4) && room > 0 && `Room for ${room} ${room === 1 ? "more Game Changer" : "Game Changers"}.`,
        est ? "Combos were checked with Commander Spellbook." : failed ? "Combos couldn't be checked just now, so this goes by Game Changers alone." : "Checking for combos…",
        aim! < 5 && "How fast and how hard the deck plays is yours to judge.",
      ].filter(Boolean).join(" ")}</p>}
    </section>
  );
}
