"use client";

import { useEffect, useState } from "react";
import { keepLast, lastSeen, useBeforePaint } from "@/lib/lastSeen";
import { ChevronDown } from "lucide-react";
import type { ContentNotes } from "@/lib/contentNotes";

type Notes = ContentNotes | "failed" | null;

/** The warnings for a box or deck: at once when this browser has seen them before, then today's. Null while they load. */
export function useContentNotes(kind: "box" | "deck", id: string, version?: string): Notes {
  const [found, setFound] = useState<{ key: string; notes: Notes } | null>(null), key = `notes-${kind}-${id}`;
  useBeforePaint(() => { const was = lastSeen<ContentNotes>(key); if (was) setFound({ key, notes: was }); }, [key]);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/content-notes?${new URLSearchParams({ [kind]: id, ...(version ? { v: version } : {}) })}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((notes: ContentNotes) => { if (!cancelled) { setFound({ key, notes }); keepLast(key, notes); } })
      .catch(() => { if (!cancelled) setFound(was => (was?.key === key ? was : { key, notes: "failed" })); });
    return () => { cancelled = true; };
  }, [kind, id, version, key]);
  return found?.key === key ? found.notes : null;
}

export function ContentWarnings({ version, ...p }: { kind: "box" | "deck"; id: string; version?: string; className?: string }) {
  return <WarningsLine kind={p.kind} notes={useContentNotes(p.kind, p.id, version)} className={p.className} />;
}

/**
 * What in a box's or deck's card art someone may want to know about first. Closed, it names the
 * topics; open, the cards. Names only, never a picture or a hover preview: the picture is the
 * thing being warned about.
 */
export function WarningsLine({ kind, notes, className = "" }: { kind: "box" | "deck"; notes: Notes; className?: string }) {
  const line = `text-sm text-paper-700 dark:text-paper-200 ${className}`;
  const heading = "font-semibold text-paper-900 dark:text-paper-100";
  // Held in place while loading, so the page below doesn't jump down when it arrives
  if (!notes) return <p className={`${line} py-1 min-h-12 sm:min-h-0`} aria-busy="true"><span className={heading}>Content warnings:</span> checking…</p>;
  if (notes === "failed") return <p className={`${line} py-1`}><span className={heading}>Content warnings</span> couldn&apos;t be loaded. Reload the page to try again.</p>;
  if (!notes.checked) return <p className={`${line} py-1`}><span className={heading}>Content warnings:</span> this set hasn&apos;t been checked.</p>;
  if (!notes.warnings.length) return <p className={`${line} py-1`}><span className={heading}>Content warnings:</span> none found in the card art.</p>;

  return (
    <details className={`group ${line}`}>
      <summary className="flex items-start gap-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden rounded-md py-1 hover:text-paper-900 dark:hover:text-paper-50">
        <ChevronDown className="w-4 h-4 mt-0.5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
        <span className="min-w-0"><span className={heading}>Content warnings:</span> {notes.warnings.map(w => w.label).join(", ")}</span>
      </summary>
      <div className="mt-2 ml-6">
        <dl className="grid gap-x-5 gap-y-2.5 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-y-2">
          {notes.warnings.map(w => (
            <div key={w.id} className="sm:contents">
              <dt className={heading}>{w.label} <span className="font-normal tabular-nums text-paper-600 dark:text-paper-300">({w.cards.length})</span></dt>
              <dd className="break-words">{w.cards.join("; ")}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 max-w-prose text-paper-600 dark:text-paper-300">
          Card names only, no pictures. {kind === "box" ? "Any one pack holds only a few of these. " : ""}Most come from how Scryfall&apos;s volunteers tag card art, so some will be missing.
        </p>
      </div>
    </details>
  );
}
