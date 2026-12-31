"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { keepLast, lastSeen } from "@/lib/lastSeen";
import { neutralBtn } from "../formStyles";
import { Dialog, Problem } from "./ui";

export interface AppChange { id: string; at: string; app: string; action: string; undone: boolean }
export interface AppChangesApi { load(): Promise<AppChange[]>; undo(id: string): Promise<unknown> }

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** What connected AI apps did to the collection, each with a way to take it back. Nothing until one has. */
export function AppChanges({ api, onUndone }: { api: AppChangesApi; onUndone: () => Promise<unknown> }) {
  // As they were last time until today's are in: this line is above the cards, which would jump down
  const [list, setList] = useState<AppChange[]>(() => lastSeen<AppChange[]>("app-changes") ?? []), [open, setOpen] = useState(false), [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.load().then(l => { setList(l); keepLast("app-changes", l); }, () => { /* the collection works without it */ }), [api]);
  useEffect(() => { void load(); }, [load]);
  const last = list.find(c => !c.undone);
  if (!list.length) return null;
  const undo = async (id: string) => {
    setBusy(id); setError(null);
    try { await api.undo(id); await Promise.all([load(), onUndone()]); } catch (e) { setError(e instanceof Error ? e.message : "That couldn't be undone."); } finally { setBusy(null); }
  };
  return (
    <>
      <p className="mb-5 text-sm text-paper-600 dark:text-paper-300">
        {last && <>{last.app}, {when(last.at)}: {last.action}. </>}
        <button type="button" onClick={() => setOpen(true)} className="py-1.5 font-semibold underline underline-offset-2 text-paper-800 dark:text-paper-100">Changes by apps</button>
      </p>
      {open && (
        <Dialog title="Changes by apps" onClose={() => setOpen(false)}>
          <p className="text-sm text-paper-600 dark:text-paper-300">What Claude, Gemini or Antigravity changed when you asked. Undo the newest first if several touched the same binder.</p>
          {error && <div className="mt-3"><Problem>{error}</Problem></div>}
          <ul className="mt-2 divide-y divide-paper-100 dark:divide-paper-800">
            {list.map(c => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-3">
                <span className="min-w-0"><span className={`block break-words ${c.undone ? "line-through text-paper-500 dark:text-paper-400" : ""}`}>{c.action}</span><span className="block text-sm text-paper-600 dark:text-paper-300">{c.app}, {when(c.at)}</span></span>
                {c.undone ? <span className="shrink-0 text-sm text-paper-600 dark:text-paper-300">Undone</span> : <button type="button" disabled={!!busy} onClick={() => void undo(c.id)} aria-label={`Undo: ${c.action}`} className={`${neutralBtn} shrink-0`}>{busy === c.id && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Undo</button>}
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </>
  );
}
