"use client";

import { useState } from "react";
import { EXTRAS, type Extra, type ExtraKind, type Side } from "@/lib/trade";
import { inputCls, labelCls, primaryBtn } from "../formStyles";
import { Dialog, Problem } from "./ui";

/** Cash, store credit, a sealed box or anything else, for one side of a trade. */
export function ExtraDialog({ side, was, onSave, onClose }: { side: Side; was?: Extra; onSave: (x: Extra) => void; onClose: () => void }) {
  const [kind, setKind] = useState<ExtraKind>(was?.kind ?? "cash"), [name, setName] = useState(was?.name ?? "");
  const [each, setEach] = useState(was ? String(was.each) : ""), [q, setQ] = useState(was ? String(was.q) : "1"), [error, setError] = useState<string | null>(null);
  const money = kind === "cash" || kind === "credit";
  return (
    <Dialog title={side === "give" ? "Something else you give" : "Something else you get"} onClose={onClose}>
      <form className="space-y-4" onSubmit={e => {
        e.preventDefault();
        const value = Number(each), n = money ? 1 : Number(q);
        if (!each.trim() || !Number.isFinite(value) || value < 0 || value > 1_000_000 || (money && !value)) return setError("Type what it's worth in dollars, like 25 or 7.50.");
        if (!Number.isInteger(n) || n < 1 || n > 999) return setError("How many is a whole number, 1 or more.");
        if (kind === "item" && !name.trim()) return setError("Say what it is.");
        onSave({ id: was?.id ?? crypto.randomUUID(), side, kind, name: name.trim(), q: n, each: Math.round(value * 100) / 100 });
      }}>
        <fieldset className="grid grid-cols-2 gap-x-4">
          <legend className="sr-only">What it is</legend>
          {Object.entries(EXTRAS).map(([k, label]) => <label key={k} className="flex items-center gap-3 py-2 cursor-pointer"><input type="radio" name="extra" className="w-5 h-5 shrink-0" checked={kind === k} onChange={() => { setKind(k as ExtraKind); setError(null); }} />{label}</label>)}
        </fieldset>
        {kind !== "cash" && (
          <div><label className={labelCls} htmlFor="extra-name">{kind === "credit" ? "Which store (optional)" : "What it is"}</label>
            <input id="extra-name" value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder={kind === "sealed" ? "Bloomburrow play booster box" : kind === "item" ? "Deck box, sleeves, playmat" : ""} className={inputCls} /></div>
        )}
        <div className="flex gap-4">
          <div className="flex-1"><label className={labelCls} htmlFor="extra-each">{money ? "Amount ($)" : "Worth each ($)"}</label><input id="extra-each" type="number" inputMode="decimal" min={0} step="any" value={each} onChange={e => setEach(e.target.value)} className={inputCls} /></div>
          {!money && <div className="flex-1"><label className={labelCls} htmlFor="extra-q">How many</label><input id="extra-q" type="number" inputMode="numeric" min={1} value={q} onChange={e => setQ(e.target.value)} className={inputCls} /></div>}
        </div>
        {error && <Problem>{error}</Problem>}
        <button type="submit" className={primaryBtn}>{was ? "Save" : "Add to the trade"}</button>
      </form>
    </Dialog>
  );
}
