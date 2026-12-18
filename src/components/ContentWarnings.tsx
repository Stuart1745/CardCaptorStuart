"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ContentNotes } from "@/lib/contentNotes";

/**
 * What in a box's or deck's card art someone may want to know about first. Closed, it names the
 * topics; open, the cards. Names only, never a picture or a hover preview: the picture is the
 * thing being warned about.
 */
export function ContentWarnings({ kind, id, version, className = "" }: { kind: "box" | "deck"; id: string; version?: string; className?: string }) {
  const [notes, setNotes] = useState<ContentNotes | "failed" | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/content-notes?${new URLSearchParams({ [kind]: id, ...(version ? { v: version } : {}) })}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: ContentNotes) => { if (!cancelled) setNotes(d); })
      .catch(() => { if (!cancelled) setNotes("failed"); });
    return () => { cancelled = true; };
  }, [kind, id, version]);

  const line = `text-sm text-paper-700 dark:text-paper-200 ${className}`;
  const heading = "font-semibold text-paper-900 dark:text-paper-100";
  // Held in place while loading, so the page below doesn't jump down when it arrives
  if (!notes) return <p className={line} aria-busy="true"><span className={heading}>Content warnings:</span> checking…</p>;
  if (notes === "failed") return <p className={line}><span className={heading}>Content warnings</span> couldn&apos;t be loaded. Reload the page to try again.</p>;
  if (!notes.checked) return <p className={line}><span className={heading}>Content warnings:</span> this set hasn&apos;t been checked.</p>;
  if (!notes.warnings.length) return <p className={line}><span className={heading}>Content warnings:</span> none found in the card art.</p>;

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
