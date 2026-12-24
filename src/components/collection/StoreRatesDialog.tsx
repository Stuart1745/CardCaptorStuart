"use client";

// The rates a local store buys at, for the cash and credit values in the collection.

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { LANGUAGES } from "@/lib/collection";
import { GRADES, GRADE_LABEL, NO_RATES, type StoreRates } from "@/lib/storePrices";
import { inputCls, labelCls, neutralBtn, primaryBtn } from "../formStyles";
import { Dialog, Problem } from "./ui";

interface Range { from: string; cash: string; credit: string }
const text = (n: number) => (n ? String(n) : "");
const BULK = [["thousand", "1,000 commons and uncommons"], ["rare", "One rare or mythic"], ["foil", "One foil"]] as const;

export function StoreRatesDialog({ rates, onSave, onClose }: { rates: StoreRates | null; onSave: (r: StoreRates) => Promise<void>; onClose: () => void }) {
  const was = rates ?? NO_RATES;
  const [name, setName] = useState(was.name);
  const [ranges, setRanges] = useState<Range[]>(was.ranges.length ? was.ranges.map(r => ({ from: String(r.from), cash: text(r.cash), credit: text(r.credit) })) : [{ from: "0", cash: "", credit: "" }]);
  const [grades, setGrades] = useState(() => Object.fromEntries(GRADES.map(g => [g, String(was.grades[g])])));
  const [under, setUnder] = useState(text(was.bulkUnder));
  const [bulk, setBulk] = useState(() => Object.fromEntries(BULK.map(([k]) => [k, { cash: text(was.bulk[k].cash), credit: text(was.bulk[k].credit) }])));
  const [languages, setLanguages] = useState(was.languages);
  const [error, setError] = useState<string | null>(null), [saving, setSaving] = useState(false);

  const save = async () => {
    const n = (s: string) => (s.trim() ? Number(s) : 0), good = (v: number, max = 1_000_000) => Number.isFinite(v) && v >= 0 && v <= max;
    const made: StoreRates = {
      name: name.trim(),
      ranges: ranges.map(r => ({ from: n(r.from), cash: n(r.cash), credit: n(r.credit) })).filter(r => r.cash || r.credit).sort((a, b) => a.from - b.from),
      grades: Object.fromEntries(GRADES.map(g => [g, n(grades[g])])) as StoreRates["grades"],
      bulkUnder: n(under),
      bulk: Object.fromEntries(BULK.map(([k]) => [k, { cash: n(bulk[k].cash), credit: n(bulk[k].credit) }])) as StoreRates["bulk"],
      languages,
    };
    if (!made.ranges.length) return setError("Fill in the cash or credit percentage for at least one range.");
    if (![...made.ranges.flatMap(r => [r.cash, r.credit]), ...Object.values(made.grades)].every(v => good(v, 200))) return setError("Percentages are numbers from 0 to 200.");
    if (![made.bulkUnder, ...made.ranges.map(r => r.from), ...Object.values(made.bulk).flatMap(o => [o.cash, o.credit])].every(v => good(v))) return setError("Amounts are dollars, like 0.10.");
    setSaving(true); setError(null);
    try { await onSave(made); onClose(); } catch { setError("That couldn't be saved. Check your connection and try again."); setSaving(false); }
  };
  const num = (label: string, value: string, set: (v: string) => void, unit: "$" | "%") => (
    <label className="flex-1 min-w-20 flex items-center gap-1.5">
      {unit === "$" && <span aria-hidden>$</span>}<input type="number" inputMode="decimal" min={0} step="any" aria-label={label} value={value} onChange={e => set(e.target.value)} className={`${inputCls} min-w-0`} />{unit === "%" && <span aria-hidden>%</span>}
    </label>
  );
  const heads = <div aria-hidden className="flex gap-3 text-sm text-paper-600 dark:text-paper-300"><span className="flex-1">Cash</span><span className="flex-1">Credit</span></div>;
  return (
    <Dialog title="What your store pays" onClose={onClose} footer={<div className="flex justify-end"><button type="button" disabled={saving} onClick={() => void save()} className={primaryBtn}>Save</button></div>}>
      <div className="space-y-7">
        <div>
          <label className={labelCls} htmlFor="store-name">Store</label>
          <input id="store-name" value={name} onChange={e => setName(e.target.value)} maxLength={60} className={inputCls} />
        </div>

        <fieldset className="space-y-3">
          <legend className="font-semibold">Percent of the market price</legend>
          <p className="text-sm text-paper-600 dark:text-paper-300">Many stores pay a bigger share for pricier cards. Add a range for each step.</p>
          {ranges.map((r, i) => {
            const set = (v: Partial<Range>) => setRanges(all => all.map((x, k) => (k === i ? { ...x, ...v } : x)));
            return (
              <div key={i} className="space-y-2 pb-3 border-b border-paper-100 dark:border-paper-800">
                <div className="flex items-center gap-2 text-sm"><span className="shrink-0">Cards worth</span><span className="w-28">{num("Worth at least", r.from, v => set({ from: v }), "$")}</span><span className="flex-1">or more</span>
                  {ranges.length > 1 && <button type="button" aria-label="Remove this range" onClick={() => setRanges(all => all.filter((_, k) => k !== i))} className={neutralBtn}><X className="w-4 h-4" aria-hidden /></button>}</div>
                {heads}
                <div className="flex gap-3">{num(`Cash percent from $${r.from || 0}`, r.cash, v => set({ cash: v }), "%")}{num(`Credit percent from $${r.from || 0}`, r.credit, v => set({ credit: v }), "%")}</div>
              </div>
            );
          })}
          <button type="button" onClick={() => setRanges(r => [...r, { from: "", cash: "", credit: "" }])} className={neutralBtn}><Plus className="w-4 h-4" aria-hidden /> Add a range</button>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="font-semibold">Bulk</legend>
          <div className="flex items-center gap-2 text-sm"><span className="shrink-0">Cards under</span><span className="w-28">{num("Bulk is under", under, setUnder, "$")}</span><span>are bulk</span></div>
          {BULK.map(([k, label]) => (
            <div key={k} className="space-y-1"><p className="text-sm font-medium">{label}</p>{k === "thousand" && heads}
              <div className="flex gap-3">{num(`${label}, cash`, bulk[k].cash, v => setBulk(b => ({ ...b, [k]: { ...b[k], cash: v } })), "$")}{num(`${label}, credit`, bulk[k].credit, v => setBulk(b => ({ ...b, [k]: { ...b[k], credit: v } })), "$")}</div></div>
          ))}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="font-semibold">Condition</legend>
          <p className="text-sm text-paper-600 dark:text-paper-300">Percent of the near mint price.</p>
          {GRADES.map(g => <div key={g} className="flex items-center gap-3"><span className="flex-1 text-sm">{GRADE_LABEL[g]}</span><span className="w-28">{num(GRADE_LABEL[g], grades[g], v => setGrades(x => ({ ...x, [g]: v })), "%")}</span></div>)}
        </fieldset>

        <fieldset>
          <legend className="font-semibold">Languages it buys</legend>
          <p className="mb-2 text-sm text-paper-600 dark:text-paper-300">Leave all of them off if it buys any.</p>
          <div className="flex flex-wrap gap-x-5">{Object.entries(LANGUAGES).map(([code, label]) => (
            <label key={code} className="flex items-center gap-2 py-1.5 text-sm cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={languages.includes(code)} onChange={() => setLanguages(l => (l.includes(code) ? l.filter(x => x !== code) : [...l, code]))} />{label}</label>
          ))}</div>
        </fieldset>
        {error && <Problem>{error}</Problem>}
      </div>
    </Dialog>
  );
}
