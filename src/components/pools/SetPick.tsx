"use client";

// Which set an event is played with: the newest ones to tap, the rest in a list

import React, { useEffect, useState } from "react";
import type { DraftSet } from "@/app/api/sets/route";
import { labelCls, inputCls } from "../formStyles";
import { soft } from "../brew/parts";

const SHOWN = 6;
let had: DraftSet[] | null = null;
/** The draftable sets, newest first. null while they load, empty when they can't be had. */
export function useDraftSets(): DraftSet[] | null {
  const [sets, setSets] = useState(had);
  useEffect(() => { if (had) return; let gone = false; fetch("/api/sets").then(async r => { const d = await r.json() as { sets?: DraftSet[] }; if (d.sets?.length) had = d.sets; if (!gone) setSets(had ?? []); }).catch(() => { if (!gone) setSets([]); }); return () => { gone = true; }; }, []);
  return sets;
}

/** `value`: a set code in small letters, or "" */
export function SetPick({ sets, value, onPick }: { sets: DraftSet[] | null; value: string; onPick: (code: string) => void }) {
  const now = value.toUpperCase(), old = sets?.slice(SHOWN) ?? [];
  return (
    <fieldset>
      <legend className={labelCls}>Set</legend>
      {!sets && <p role="status" className="text-sm">Loading the sets…</p>}
      {sets?.length === 0 && <p className={`text-sm ${soft}`}>The sets couldn&apos;t be loaded. You can pick it later, in Details.</p>}
      {!!sets?.length && <>
        <div className="grid grid-cols-2 gap-2">{sets.slice(0, SHOWN).map(s => (
          <button key={s.code} type="button" aria-pressed={s.code === now} onClick={() => onPick(s.code === now ? "" : s.code.toLowerCase())} className={`min-h-12 px-3 py-2 flex items-center gap-2.5 rounded-lg border-2 text-left text-sm font-medium leading-tight ${s.code === now ? "border-sakura-500 bg-sakura-50 dark:bg-sakura-950" : "border-paper-200 dark:border-paper-700 hover:bg-paper-50 dark:hover:bg-paper-800"}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {s.iconUrl && <img src={s.iconUrl} alt="" className="w-6 h-6 shrink-0 object-contain dark:invert" />}
            <span className="min-w-0 break-words">{s.name}{s.upcoming && <span className={`block text-xs font-normal ${soft}`}>Not out yet</span>}</span>
          </button>
        ))}</div>
        {old.length > 0 && <select aria-label="An older set" value={old.some(s => s.code === now) ? now : ""} onChange={e => onPick(e.target.value.toLowerCase())} className={`${inputCls} mt-2`}><option value="">An older set…</option>{old.map(s => <option key={s.code} value={s.code}>{s.name} ({s.releasedAt.slice(0, 4)})</option>)}</select>}
      </>}
    </fieldset>
  );
}
