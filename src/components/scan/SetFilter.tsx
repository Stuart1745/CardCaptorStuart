"use client";

// "Limit to sets" in the scanner: sets in tabs, each picked together with what its boosters hold.

import { useState } from "react";
import { X } from "lucide-react";
import { Dialog } from "../collection/ui";
import { inputCls, neutralBtn, primaryBtn } from "../formStyles";
import { SET_TABS, pickNames, type Release, type SetTab } from "@/lib/scan/sets";

const listOf = new Intl.ListFormat("en-US");
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function SetFilter({ all, picks, onChange, onClose }: { all: Release[]; picks: string[]; onChange: (picks: string[]) => void; onClose: () => void }) {
  const [tab, setTab] = useState<SetTab>("standard"), [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const shown = q ? all.filter(r => r.code === q || r.name.toLowerCase().includes(q)).sort((a, b) => Number(b.code === q) - Number(a.code === q)) : all.filter(r => r.tab === tab);
  const without = (gone: string[]) => picks.filter(p => !gone.includes(p));
  const toggle = (r: Release) => onChange(picks.includes(r.code) ? without([...r.picks, ...r.extras.map(e => e.pick)]) : [...without(r.picks), ...r.picks]);
  const chip = (on: boolean) => `px-2.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap ${on ? "bg-sakura-100 text-sakura-900 dark:bg-sakura-900 dark:text-sakura-50" : "text-paper-600 dark:text-paper-300 hover:bg-paper-100 dark:hover:bg-paper-800"}`;
  return (
    <Dialog title="Limit to sets" onClose={onClose} footer={
      <div className="flex justify-between gap-2"><button type="button" disabled={!picks.length} onClick={() => onChange([])} className={neutralBtn}>Any set</button><button type="button" onClick={onClose} className={primaryBtn}>Done</button></div>
    }>
      <div className="space-y-4">
        <p className="text-sm text-paper-600 dark:text-paper-300">Scanning is quicker, and gets the printing right more often, when it only has to look in a few sets. Picking a set takes everything its boosters hold.</p>
        {picks.length > 0 && (
          <ul aria-label="Picked" className="flex flex-wrap gap-2">{pickNames(picks, all).map(({ pick, name }) => (
            <li key={pick}><button type="button" onClick={() => onChange(without(all.find(r => r.code === pick)?.picks ?? [pick]))} className={neutralBtn}>{name} <X className="w-4 h-4" aria-label="Remove" /></button></li>
          ))}</ul>
        )}
        <input type="search" aria-label="Find a set" value={search} onChange={e => setSearch(e.target.value)} placeholder="Set name or code" className={inputCls} />
        {!q && (
          <div role="group" aria-label="Kind of set" className="flex flex-wrap gap-1">
            {SET_TABS.map(([v, label]) => <button key={v} type="button" aria-pressed={tab === v} onClick={() => setTab(v)} className={chip(tab === v)}>{label}</button>)}
          </div>
        )}
        <ul className="divide-y divide-paper-100 dark:divide-paper-800">
          {shown.map(r => {
            const on = picks.includes(r.code);
            return (
              <li key={r.code} className="py-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input type="checkbox" className="w-5 h-5 mt-0.5" checked={on} onChange={() => toggle(r)} />
                  <span className="flex-1 min-w-0">
                    <span className="block font-medium">{r.name}</span>
                    {r.along.length > 0 && <span className="block text-sm text-paper-600 dark:text-paper-300">with {listOf.format(r.along)}</span>}
                    {r.tab === "soon" && <span className="block text-sm text-paper-600 dark:text-paper-300">Out {day(r.released)}</span>}
                  </span>
                  <span className="text-sm text-paper-600 dark:text-paper-300">{r.code.toUpperCase()}</span>
                </label>
                {on && r.extras.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-2 ml-8">
                    <span className="text-sm">Also:</span>
                    {r.extras.map(e => <button key={e.pick} type="button" aria-pressed={picks.includes(e.pick)} onClick={() => onChange(picks.includes(e.pick) ? without([e.pick]) : [...picks, e.pick])} className={`${chip(picks.includes(e.pick))} border border-paper-200 dark:border-paper-700`}>{e.label}</button>)}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {!shown.length && <p>{q ? "No set by that name." : "Nothing here right now."}</p>}
      </div>
    </Dialog>
  );
}
