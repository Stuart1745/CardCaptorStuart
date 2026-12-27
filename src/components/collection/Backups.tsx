"use client";

import React, { useEffect, useState } from "react";
import { ArrowLeft, History, Loader2 } from "lucide-react";
import type { Backup, BinderDiff } from "@/lib/backups";
import { neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { Dialog, Problem, plural } from "./ui";

export interface BackupsApi { load(): Promise<Backup[]>; now(): Promise<{ made: boolean; backups: Backup[] }>; compare(id: string): Promise<BinderDiff[]>; putBack(id: string, binder?: string): Promise<unknown> }

const day = (b: Backup) => new Date(b.at).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(b.at.slice(0, 4) === new Date().toISOString().slice(0, 4) ? {} : { year: "numeric" }) });
const time = (b: Backup) => new Date(b.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const soft = "text-paper-600 dark:text-paper-300";
const oops = (e: unknown, otherwise: string) => (e instanceof Error ? e.message : otherwise);

/** What putting a binder back does, in words */
const effect = (d: BinderDiff) => d.now === null ? `Deleted since. Brings back ${plural(d.then!, "card")}.`
  : d.then === null ? `Made since. Going back removes it, with ${plural(d.now, "card")}.`
  : [d.back > 0 && `brings back ${plural(d.back, "card")}`, d.away > 0 && `takes away ${plural(d.away, "card")}`, d.renamed && `is called ${d.renamed} now`].filter(Boolean).join(", ").replace(/^./, c => c.toUpperCase()) + ".";

/** The kept copies of the collection, what is different since, and going back to one. */
export function Backups({ api, onBack }: { api: BackupsApi; onBack: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${quietBtn} -ml-3`}><History className="w-4 h-4" aria-hidden /> Backups</button>
      {open && <BackupsDialog api={api} onBack={onBack} onClose={() => setOpen(false)} />}
    </>
  );
}

function BackupsDialog({ api, onBack, onClose }: { api: BackupsApi; onBack: () => Promise<unknown>; onClose: () => void }) {
  const [list, setList] = useState<Backup[] | null>(null), [error, setError] = useState<string | null>(null), [said, setSaid] = useState<string | null>(null), [busy, setBusy] = useState<string | null>(null);
  const [at, setAt] = useState<Backup | null>(null), [diffs, setDiffs] = useState<BinderDiff[] | null>(null), [sure, setSure] = useState<string | null>(null);
  useEffect(() => { let gone = false; api.load().then(l => { if (!gone) setList(l); }, e => { if (!gone) setError(oops(e, "The backups couldn't be loaded.")); }); return () => { gone = true; }; }, [api]);

  const see = async (b: Backup) => {
    setAt(b); setDiffs(null); setError(null); setSaid(null); setSure(null);
    try { setDiffs(await api.compare(b.id)); } catch (e) { setError(oops(e, "That backup couldn't be opened.")); }
  };
  const now = async () => {
    setBusy("now"); setError(null); setSaid(null);
    try { const r = await api.now(); setList(r.backups); setSaid(r.made ? "Backed up." : "Nothing has changed since the last backup."); } catch (e) { setError(oops(e, "That couldn't be backed up.")); }
    setBusy(null);
  };
  /** One binder, or all of them for "*" */
  const back = async (which: string) => {
    if (sure !== which) return setSure(which);
    setBusy(which); setError(null); setSure(null);
    try {
      await api.putBack(at!.id, which === "*" ? undefined : which);
      await onBack();
      setSaid(which === "*" ? `Your collection is as it was on ${day(at!)}. How it was before that is backed up too.` : `${diffs!.find(d => d.id === which)!.name} is as it was on ${day(at!)}.`);
      const [l, d] = await Promise.all([api.load(), api.compare(at!.id)]);
      setList(l); setDiffs(d);
    } catch (e) { setError(oops(e, "That couldn't be put back.")); }
    setBusy(null);
  };
  const label = (which: string, text: string) => (busy === which ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Putting back…</> : sure === which ? "Tap again to go back" : text);

  return (
    <Dialog title={at ? `Backup of ${day(at)}` : "Backups"} onClose={onClose} footer={
      at ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => { setAt(null); setError(null); setSaid(null); }} disabled={!!busy} className={neutralBtn}><ArrowLeft className="w-4 h-4" aria-hidden /> All backups</button>
          {diffs && diffs.length > 0 && <button type="button" onClick={() => void back("*")} disabled={!!busy} className={primaryBtn}>{label("*", "Put everything back")}</button>}
        </div>
      ) : <button type="button" onClick={() => void now()} disabled={!!busy || !list} className={neutralBtn}>{busy === "now" && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Back up now</button>
    }>
      <div aria-live="polite">
        {error && <div className="mb-3"><Problem>{error}</Problem></div>}
        {said && <p role="status" className="mb-3 font-medium">{said}</p>}
        {!at ? (
          <>
            <p className={`text-sm ${soft}`}>A copy is made each morning if anything changed. They&apos;re kept for two weeks, then one a week, then one a month for two years. To keep a copy somewhere else, use Export.</p>
            {!list && !error && <p className={`mt-4 flex items-center gap-2 ${soft}`}><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading…</p>}
            {list?.length === 0 && <p className="mt-4">None yet. The first is made tomorrow morning, or right now with the button below.</p>}
            <ul className="mt-2 divide-y divide-paper-100 dark:divide-paper-800">
              {list?.map(b => (
                <li key={b.id} className="flex items-center justify-between gap-3 py-3">
                  <span className="min-w-0"><span className="block font-medium">{day(b)}, {time(b)}</span><span className={`block text-sm tabular-nums ${soft}`}>{plural(b.cards, "card")} in {plural(b.binders, "binder")}{b.why === "before" && ", from just before you went back"}</span></span>
                  <button type="button" onClick={() => void see(b)} aria-label={`See the backup of ${day(b)}, ${time(b)}`} className={`${neutralBtn} shrink-0`}>See</button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            {!diffs && !error && <p className={`flex items-center gap-2 ${soft}`}><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Comparing it with your collection now…</p>}
            {diffs?.length === 0 && <p>Your collection is just like this now.</p>}
            {diffs && diffs.length > 0 && <p className={`text-sm ${soft}`}>{plural(diffs.length, "binder")} changed since. Put one back, or everything.</p>}
            <ul className="mt-2 divide-y divide-paper-100 dark:divide-paper-800">
              {diffs?.map(d => (
                <li key={d.id} className="flex items-center justify-between gap-3 py-3">
                  <span className="min-w-0"><span className="block font-medium break-words">{d.name}</span><span className={`block text-sm tabular-nums ${soft}`}>{effect(d)}</span></span>
                  <button type="button" onClick={() => void back(d.id)} disabled={!!busy} aria-label={`Put ${d.name} back`} className={`${neutralBtn} shrink-0`}>{label(d.id, "Put back")}</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Dialog>
  );
}
