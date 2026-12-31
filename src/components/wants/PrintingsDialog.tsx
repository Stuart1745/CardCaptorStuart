"use client";

import React, { useState } from "react";
import { Ban, Check } from "lucide-react";
import { formatPrice } from "@/lib/cardPrices";
import { asWhich, finishesOf, ordinary, type PrintRef, type Want, type WantPrint, type Which } from "@/lib/wants";
import { inputCls, labelCls, neutralBtn, primaryBtn } from "../formStyles";
import { Dialog, Problem, cardImage, plural } from "../collection/ui";

type Mode = "any" | "only" | "not";
const soft = "text-paper-600 dark:text-paper-300";
const MODES: [Mode, string][] = [["any", "Any printing"], ["only", "Only these"], ["not", "Any but these"]];

/** Which printings of a card will do: any, only the ones ticked, or any but those. */
export function PrintingsDialog({ name, prints, f, value, onSave, onClose }: { name: string; /** Every printing, newest first */ prints: WantPrint[]; f?: Want["f"]; value: Which; onSave: (w: Which) => void; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>(value.only || value.some?.length ? "only" : value.not?.length ? "not" : "any");
  const [picked, setPicked] = useState<PrintRef[]>(value.only ? [value.only] : value.some ?? value.not ?? []), [find, setFind] = useState("");
  const has = (id: string) => picked.some(p => p.id === id), q = find.trim().toLowerCase();
  // Copies that can't be played never count as "any", so there is nothing to rule out
  const all = prints.filter(p => (mode !== "not" || ordinary(p) || has(p.id)) && (!f || finishesOf(p, f).length > 0)), shown = all.filter(p => !q || `${p.set_name} ${p.set} ${p.collector_number}`.toLowerCase().includes(q));
  const toggle = (p: WantPrint) => setPicked(l => (has(p.id) ? l.filter(x => x.id !== p.id) : [...l, { id: p.id, s: p.set, sn: p.set_name, cn: p.collector_number }]));
  const sets = [...new Map(shown.map(p => [p.set, p.set_name]))], none = mode === "not" && all.length > 0 && all.every(p => has(p.id));
  const price = (p: WantPrint) => { const l = finishesOf(p, f).map(x => x.usd).filter(u => u !== undefined); return l.length ? formatPrice(Math.min(...l)) : "No price"; };
  return (
    <Dialog title={name} wide onClose={onClose} footer={
      <div className="flex items-center justify-between gap-3">
        <p className={`text-sm tabular-nums ${soft}`} aria-live="polite">{mode === "any" ? "Any that can be played" : `${plural(picked.length, "printing")} ${mode === "only" ? "will do" : "ruled out"}`}</p>
        <button type="button" disabled={(mode !== "any" && !picked.length) || none} onClick={() => onSave(asWhich(mode, picked))} className={primaryBtn}>Use this</button>
      </div>
    }>
      <div role="group" aria-label="Which printings will do" className="grid grid-cols-3 gap-1 rounded-xl border border-paper-200 dark:border-paper-700 p-1 mb-4 bg-paper-50 dark:bg-paper-800">
        {MODES.map(([m, label]) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={`min-h-11 px-1 text-sm font-medium rounded-lg ${mode === m ? "bg-white dark:bg-paper-900 shadow-sm" : soft}`}>{label}</button>)}
      </div>
      {mode === "any" ? <p>The cheapest of its {all.filter(ordinary).length} printings will do. World Championship decks, other languages and oversized cards never count.</p> : (
        <>
          <div className="flex flex-wrap items-end gap-2 mb-4">
            {all.length > 8 && <div className="flex-1 basis-52"><label className={labelCls} htmlFor="pr-find">Find a set</label><input id="pr-find" type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Set name or code" autoComplete="off" className={`${inputCls} min-h-11`} /></div>}
            {q && shown.length > 1 && <button type="button" onClick={() => setPicked(l => [...l, ...shown.filter(p => !has(p.id)).map(p => ({ id: p.id, s: p.set, sn: p.set_name, cn: p.collector_number }))])} className={`${neutralBtn} min-h-11`}>Tick {sets.length === 1 ? `all of ${sets[0][1]}` : `these ${shown.length}`}</button>}
            {picked.length > 0 && <button type="button" onClick={() => setPicked([])} className={`${neutralBtn} min-h-11`}>Untick all</button>}
          </div>
          {none && <div className="mb-3"><Problem>That rules out every printing.</Problem></div>}
          {shown.length === 0 ? <p className={soft}>No printing matches.</p> : (
            <ul className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {shown.map(p => {
                const on = has(p.id), Mark = mode === "only" ? Check : Ban;
                return (
                  <li key={p.id}><button type="button" aria-pressed={on} onClick={() => toggle(p)} className={`w-full h-full p-2 rounded-xl text-left border-2 ${on ? "border-sakura-500 bg-sakura-50 dark:bg-sakura-900/30" : "border-transparent hover:bg-paper-100 dark:hover:bg-paper-800"}`}>
                    <span className="relative block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={cardImage(p.id, "normal")} alt="" loading="lazy" className={`w-full aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800 ${on && mode === "not" ? "opacity-40 grayscale" : ""}`} />
                      {on && <span className="absolute top-2 right-2 grid place-items-center w-8 h-8 rounded-full bg-accent text-on-accent shadow"><Mark className="w-5 h-5" aria-hidden /></span>}
                    </span>
                    <span className="mt-2 block text-sm font-medium leading-snug">{p.set_name}</span>
                    <span className={`block text-xs tabular-nums ${soft}`}>{p.set.toUpperCase()} #{p.collector_number}, {p.released_at.slice(0, 4)}, {price(p)}</span>
                  </button></li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Dialog>
  );
}
