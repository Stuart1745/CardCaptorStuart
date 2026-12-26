"use client";

import React, { useState } from "react";
import { openingProblem, type Day, type Opening } from "@/lib/boxResults";
import { formatPrice } from "@/lib/cardPrices";
import { inputCls, labelCls, primaryBtn } from "../formStyles";
import { Dialog, Problem, plural, readPaid, todayDate } from "../collection/ui";
import { longDate } from "../collection/ValueChart";

const soft = "text-paper-600 dark:text-paper-300";
export interface OpeningFields { packs: string; on: string; paid: string }

/** How many packs, when, and what they cost. `share` is what they'd cost at the box's price. */
export function OpeningInputs({ value, onChange, share }: { value: OpeningFields; onChange: (v: Partial<OpeningFields>) => void; share: number | null }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
      <div><label className={labelCls} htmlFor="open-packs">Packs</label><input id="open-packs" inputMode="numeric" value={value.packs} onChange={e => onChange({ packs: e.target.value.replace(/\D/g, "").slice(0, 4) })} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor="open-on">Opened on</label><input id="open-on" type="date" max={todayDate()} value={value.on} onChange={e => onChange({ on: e.target.value })} className={inputCls} /></div>
      <div className="col-span-2 sm:col-span-1">
        <label className={labelCls} htmlFor="open-paid">Paid for these packs ($)</label>
        <input id="open-paid" inputMode="decimal" value={value.paid} onChange={e => onChange({ paid: e.target.value })} aria-describedby="open-paid-hint" className={inputCls} />
        <p id="open-paid-hint" className={`mt-1 text-xs ${soft}`}>{share !== null ? `Empty: ${formatPrice(share)}, their share of the box.` : "Leave it empty to use the box's price."}</p>
      </div>
    </div>
  );
}

/** What was typed, checked: the numbers, or what is wrong with them */
export function readOpening(v: OpeningFields, cards: number): { packs: number; on: string; paid?: number } | string {
  const packs = Number(v.packs || 0), paid = readPaid(v.paid), wrong = openingProblem({ packs, on: v.on, cards }, todayDate());
  if (wrong) return wrong;
  if (paid === null) return "Type what you paid as a number, like 24.50, or leave it empty.";
  return { packs, on: v.on, ...(paid === undefined ? {} : { paid }) };
}

export function EditOpening({ opening, perPack, onSave, onClose }: { opening: Opening; perPack: number | null; onSave: (v: { packs: number; on: string; paid?: number }) => Promise<string | null>; onClose: () => void }) {
  const [v, setV] = useState<OpeningFields>({ packs: String(opening.packs), on: opening.on, paid: opening.paid === undefined ? "" : String(opening.paid) });
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const save = async () => {
    const read = readOpening(v, opening.cards.length);
    if (typeof read === "string") return setError(read);
    setBusy(true); setError(await onSave(read)); setBusy(false);
  };
  return (
    <Dialog title="Change this opening" onClose={onClose} footer={<div className="flex justify-end"><button type="button" onClick={() => void save()} disabled={busy} className={primaryBtn}>Save</button></div>}>
      <OpeningInputs value={v} onChange={c => setV(o => ({ ...o, ...c }))} share={perPack && v.packs ? perPack * Number(v.packs) : null} />
      {opening.took > 0 && <p className={`mt-4 text-sm ${soft}`}>The box&apos;s packs left change with it.</p>}
      {error && <div className="mt-4"><Problem>{error}</Problem></div>}
    </Dialog>
  );
}

/** Cards that are in the collection already, by the day they were added. */
export function DaysDialog({ days, used, onPick, onClose }: { days: Day[]; used: Set<string>; onPick: (days: Day[]) => void; onClose: () => void }) {
  const [picked, setPicked] = useState<string[]>([]), chosen = days.filter(d => picked.includes(d.key)), count = chosen.reduce((n, d) => n + d.count, 0);
  return (
    <Dialog title="Cards you already added" onClose={onClose} footer={<div className="flex justify-end"><button type="button" disabled={!count} onClick={() => onPick(chosen)} className={primaryBtn}>{count ? `Use ${plural(count, "card")}` : "Use them"}</button></div>}>
      <p className={`text-sm mb-3 ${soft}`}>Pick the days whose cards came out of these packs. They stay where they are. Cards you&apos;ve sold or traded since aren&apos;t here, and singles you bought that day are. If you added the rares on one day and the commons on another, pick both.</p>
      {days.length === 0 ? <p>You have no cards from this set yet.</p> : (
        <ul className="divide-y divide-paper-100 dark:divide-paper-800">
          {days.map(d => (
            <li key={d.key}>
              <label className={`flex items-start gap-3 py-3 ${used.has(d.key) ? "" : "cursor-pointer"}`}>
                <input type="checkbox" className="w-5 h-5 mt-0.5 shrink-0" disabled={used.has(d.key)} checked={picked.includes(d.key)} onChange={e => setPicked(p => (e.target.checked ? [...p, d.key] : p.filter(k => k !== d.key)))} />
                <span className="flex-1 min-w-0"><span className="block font-medium">{longDate(d.on)}</span><span className={`block text-sm break-words ${soft}`}>{d.binder}{used.has(d.key) && ", already in your results"}</span></span>
                <span className="shrink-0 text-right tabular-nums"><span className="block">{plural(d.count, "card")}</span><span className={`block text-sm ${soft}`}>{d.rares ? `${d.rares} rare or mythic` : "no rares"}</span></span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
