"use client";

import React from "react";
import { CloudOff, Loader2, X } from "lucide-react";
import type { CollectionStore } from "./useCollection";
import { plural } from "./ui";

/** Said while the site can't be reached: how old this is, and what is still to be saved */
export function OfflineNote({ store: { asOf, waiting } }: { store: Pick<CollectionStore, "asOf" | "waiting"> }) {
  if (!asOf && !waiting) return null;
  return (
    <p role="status" className="mb-5 flex items-start gap-3 px-4 py-3 rounded-xl bg-paper-100 dark:bg-paper-800 text-sm">
      <CloudOff className="w-5 h-5 shrink-0" aria-hidden />
      <span>No connection to the site.{asOf && ` This is your collection as of ${new Date(asOf).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.`} {waiting ? `${plural(waiting, "change is", "changes are")} on this device and will be saved when you're back online.` : "You can still make changes; they're saved when you're back online."}</span>
    </p>
  );
}

/** What just happened to the collection, with a way to take it back */
export function StoreNotice({ store: { notice, setNotice, saving, change }, onUndo }: { store: CollectionStore; onUndo?: () => void }) {
  if (!notice && !saving) return null;
  return (
    <div role={notice?.bad ? "alert" : "status"} className="w-fit max-w-full mx-auto flex items-center gap-2 pl-4 pr-2 py-1.5 rounded-xl shadow-lg bg-paper-900 dark:bg-paper-100 text-paper-50 dark:text-paper-900 text-sm">
      {saving ? <span className="flex items-center gap-2 py-2 pr-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Saving…</span> : notice && (
        <>
          <span className="py-2">{notice.text}</span>
          {notice.undo && <button type="button" onClick={() => { const e = change(notice.undo!, "Undone", false); if (e) setNotice({ text: e, bad: true }); else onUndo?.(); }} className="px-3 py-2 rounded-lg font-semibold underline underline-offset-2">Undo</button>}
          <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)} className="p-2"><X className="w-4 h-4" aria-hidden /></button>
        </>
      )}
    </div>
  );
}
