"use client";

import React, { useEffect, useState } from "react";
import { ArrowLeft, Pencil, Plus } from "lucide-react";
import type { CollectionBinder } from "@/lib/collection";
import { formatPrice } from "@/lib/cardPrices";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { BinderOptions, Problem, plural } from "../collection/ui";
import { ScanRow, type ScanRowProps } from "./ScanRow";
import type { Scanned } from "./ScanView";

/** Go through everything that was scanned, each card beside its photo, before any of it is saved. */
export function ReviewScans({ tray, photos, row, binders, to, onTo, worth, error, undo, onAdd, onChangeAll, onBack, onSave, saveLabel, fields }: {
  tray: Scanned[]; photos: Record<string, string>; row: (s: Scanned) => ScanRowProps;
  binders: CollectionBinder[] | null; to: string; onTo: (id: string) => void; worth: number; error: string | null;
  undo: { text: string; onUndo: () => void } | null; onAdd: () => void;
  /** Change the same things about every card shown (their keys) */
  onChangeAll: (keys: string[]) => void; onBack: () => void; onSave: () => void;
  /** Instead of saving to a binder */
  saveLabel?: string;
  /** What they cost together */
  fields?: React.ReactNode;
}) {
  const [only, setOnly] = useState(false);
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const count = tray.reduce((n, s) => n + s.q, 0), check = tray.filter(s => s.unsure || s.again).length;
  // Newest first, the way a dealt pile lies: the last card scanned is on top
  const places = tray.reduce<number[]>((l, s, i) => [...l, i ? l[i - 1] + tray[i - 1].q : 1], []);
  const shown = tray.map((s, i) => ({ s, place: places[i] })).filter(({ s }) => !only || !check || s.unsure || s.again);
  return (
    <section aria-label="Review your scans">
      <button type="button" onClick={onBack} className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Keep scanning</button>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 mt-2">
        <h2 className="text-xl font-semibold">{tray.length ? `Review ${plural(count, "card")}` : "Nothing to review"}</h2>
        {worth > 0 && <p className="font-semibold tabular-nums">{formatPrice(worth)}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-3">
        {check > 0 && (
          <div role="group" aria-label="Show" className="inline-flex rounded-lg border border-paper-200 dark:border-paper-700 p-0.5 bg-paper-50 dark:bg-paper-800">
            {([[false, "All"], [true, `To check (${check})`]] as const).map(([v, label]) => (
              <button key={label} type="button" aria-pressed={only === v} onClick={() => setOnly(v)} className={`px-3 py-1.5 text-sm font-medium rounded-md ${only === v ? "bg-white dark:bg-paper-900 shadow-sm" : "text-paper-600 dark:text-paper-300"}`}>{label}</button>
            ))}
          </div>
        )}
        <button type="button" onClick={() => { setOnly(false); onAdd(); }} className={neutralBtn}><Plus className="w-4 h-4" aria-hidden /> Add a missed card</button>
        {shown.length > 0 && <button type="button" onClick={() => onChangeAll(shown.map(({ s }) => s.key))} className={neutralBtn}><Pencil className="w-4 h-4" aria-hidden /> Edit all</button>}
      </div>
      {undo && <p role="status" className="mt-3 text-sm">{undo.text}. <button type="button" onClick={undo.onUndo} className="py-1 font-semibold underline underline-offset-2">Undo</button></p>}
      <ul className="mt-2 divide-y divide-paper-200 dark:divide-paper-800">
        {shown.map(({ s, place }) => <ScanRow key={s.key} {...row(s)} photo={photos[s.key] ?? null} place={place} />)}
      </ul>
      {tray.length > 0 && fields && <div className="pt-4 border-t border-paper-200 dark:border-paper-800">{fields}</div>}
      {tray.length > 0 && (
        <div className="sticky bottom-0 -mx-4 md:mx-0 mt-4 px-4 pt-3 border-t border-paper-200 dark:border-paper-800 bg-paper-50 dark:bg-paper-950" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 12px)" }}>
          {error && <div className="mb-2"><Problem>{error}</Problem></div>}
          <div className="flex items-end gap-3">
            {!saveLabel && <div className="flex-1 min-w-0">
              <label className={labelCls} htmlFor="scan-to">Save to</label>
              <select id="scan-to" value={to} onChange={e => onTo(e.target.value)} className={inputCls}>{binders?.length ? <BinderOptions binders={binders} /> : <option value="">Scanned (new binder)</option>}</select>
            </div>}
            <button type="button" onClick={onSave} disabled={!binders && !saveLabel} className={`${primaryBtn} ${saveLabel ? "flex-1" : "shrink-0"} min-h-11`}>{saveLabel ?? `Save ${plural(count, "card")}`}</button>
          </div>
          {check > 0 && <p className="mt-2 text-sm text-paper-600 dark:text-paper-300">{plural(check, "card")} still to check.</p>}
        </div>
      )}
    </section>
  );
}
