"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Folder, FolderPlus, Inbox, Layers, ListChecks, Search } from "lucide-react";
import { countOf, isList, type CollectionBinder } from "@/lib/collection";
import { homes, isPile, mainSet, type SetFacts } from "@/lib/putAway";
import { inputCls, labelCls } from "../formStyles";
import { knownRules, useSets } from "./putAwayApi";
import { Dialog, Problem, plural } from "./ui";

/** A set's symbol in the color of the text around it */
export function SetSymbol({ set, sets, className = "w-6 h-6" }: { set: string; sets: SetFacts | null; className?: string }) {
  const mask = `url(https://svgs.scryfall.io/sets/${encodeURIComponent(sets?.[set]?.i ?? set)}.svg) center / contain no-repeat`;
  return <span aria-hidden className={`block shrink-0 bg-current ${className}`} style={{ mask, WebkitMask: mask }} />;
}
/** What a binder is told by: the symbol of the set it holds, or what kind it is */
export function BinderMark({ binder, sets, className = "w-6 h-6" }: { binder: Pick<CollectionBinder, "binder" | "kind" | "cards">; sets: SetFacts | null; className?: string }) {
  const set = useMemo(() => (binder.kind === "binder" && !isPile(binder) ? mainSet(binder) : undefined), [binder]);
  if (set) return <SetSymbol set={set} sets={sets} className={className} />;
  const Icon = isPile(binder) ? Inbox : binder.kind === "deck" ? Layers : isList(binder) ? ListChecks : Folder;
  return <Icon aria-hidden className={`shrink-0 ${className}`} strokeWidth={1.75} />;
}

const RECENT = "ccs-recent-binders";
const recent = (): string[] => { try { const l = JSON.parse(localStorage.getItem(RECENT) ?? "[]"); return Array.isArray(l) ? l : []; } catch { return []; } };
const used = (id: string) => { try { localStorage.setItem(RECENT, JSON.stringify([id, ...recent().filter(x => x !== id)].slice(0, 8))); } catch { /* private mode */ } };

export interface PickerProps {
  binders: CollectionBinder[]; onPick: (id: string) => void;
  /** Make a binder with this name. Returns what is wrong with it. Left out: only what is there can be picked. */
  onNew?: (name: string) => string | null;
  /** The cards that are going there, to suggest where */
  cards?: { s: string; sn?: string; q: number }[];
  /** Other answers than a binder, shown first */
  extra?: { value: string; label: string }[];
  value?: string;
}

/** Pick a binder: likely ones first, then all of them, by name. Typing narrows it down or names a new one. */
export function BinderPicker({ binders, onPick, onNew, cards, extra = [], value }: PickerProps) {
  const sets = useSets(), [query, setQuery] = useState(""), [error, setError] = useState<string | null>(null), [lately] = useState(recent), box = useRef<HTMLInputElement>(null);
  // Not where that would open a keyboard over the binders
  useEffect(() => { if (matchMedia("(hover: hover)").matches) box.current?.focus(); }, []);
  const suggested = useMemo(() => {
    if (!cards?.length || !sets) return [];
    const at = homes(binders, sets, knownRules()), n = new Map<string, number>();
    for (const c of cards) { const id = at(c.s, c.sn); if (id) n.set(id, (n.get(id) ?? 0) + c.q); }
    return [...n].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => binders.find(b => b.id === id)!);
  }, [cards, sets, binders]);
  const q = query.trim(), low = q.toLowerCase();
  const match = (b: CollectionBinder) => b.binder.toLowerCase().includes(low) || mainSet(b) === low;
  const starts = (b: CollectionBinder) => Number(b.binder.toLowerCase().replace(/^\W+|^the /, "").startsWith(low));
  const found = low ? binders.filter(match).sort((a, b) => starts(b) - starts(a)) : [];
  const late = lately.map(id => binders.find(b => b.id === id)).filter((b): b is CollectionBinder => !!b && !suggested.includes(b)).slice(0, 4 - suggested.length);
  const canMake = !!onNew && !!q && !binders.some(b => b.binder.toLowerCase() === low);
  const pick = (b: CollectionBinder) => { used(b.id); onPick(b.id); };
  const make = () => setError(onNew!(q));

  const tile = (b: CollectionBinder) => {
    const on = value === b.id;
    return (
      <li key={b.id}>
        <button type="button" aria-pressed={value === undefined ? undefined : on} onClick={() => pick(b)}
          className={`w-full h-full min-h-14 flex items-center gap-3 px-3 py-2 rounded-xl border text-left transition-colors ${on ? "border-sakura-600 dark:border-sakura-400 bg-sakura-50 dark:bg-sakura-950" : "border-paper-200 dark:border-paper-800 hover:border-sakura-300 dark:hover:border-sakura-700 hover:bg-paper-50 dark:hover:bg-paper-800"}`}>
          <BinderMark binder={b} sets={sets} className="w-6 h-6 text-sakura-700 dark:text-sakura-300" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium leading-snug break-words">{b.binder}</span>
            <span className="block text-xs tabular-nums text-paper-600 dark:text-paper-300">{plural(countOf(b.cards), "card")}</span>
          </span>
          {on && <Check className="w-4 h-4 shrink-0 text-sakura-700 dark:text-sakura-300" aria-hidden />}
        </button>
      </li>
    );
  };
  const group = (title: string, list: CollectionBinder[]) => list.length > 0 && (
    <section key={title} aria-label={title}>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <ul className="grid grid-cols-2 gap-2">{list.map(tile)}</ul>
    </section>
  );
  return (
    <div className="space-y-5">
      <div>
        <label className="relative block">
          <span className="sr-only">{onNew ? "Find a binder, or name a new one" : "Find a binder"}</span>
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-paper-500 dark:text-paper-400" aria-hidden />
          <input ref={box} type="search" value={query} maxLength={80} autoComplete="off" enterKeyHint="go" placeholder={onNew ? "Find a binder, or name a new one" : "Find a binder"}
            onChange={e => { setQuery(e.target.value); setError(null); }}
            onKeyDown={e => { if (e.key !== "Enter") return; e.preventDefault(); if (found.length) pick(found[0]); else if (canMake) make(); }}
            className={`${inputCls} !pl-9 min-h-11 placeholder:text-paper-600 dark:placeholder:text-paper-300`} />
        </label>
        {error && <div className="mt-2"><Problem>{error}</Problem></div>}
      </div>
      {low ? (
        <>
          {found.length > 0 ? <ul aria-label="Binders found" className="grid grid-cols-2 gap-2">{found.map(tile)}</ul> : <p className="text-sm text-paper-600 dark:text-paper-300">No binder is called that.</p>}
          {canMake && (
            <button type="button" onClick={make} className="w-full min-h-12 flex items-center gap-3 px-3 py-2 rounded-xl border border-dashed border-paper-400 dark:border-paper-600 text-left text-sm font-medium hover:bg-paper-50 dark:hover:bg-paper-800">
              <FolderPlus className="w-6 h-6 shrink-0 text-sakura-700 dark:text-sakura-300" strokeWidth={1.75} aria-hidden /><span className="min-w-0 break-words">Make a new binder called &ldquo;{q}&rdquo;</span>
            </button>
          )}
        </>
      ) : (
        <>
          {extra.length > 0 && (
            <ul className="space-y-2">{extra.map(x => (
              <li key={x.value}><button type="button" aria-pressed={value === x.value} onClick={() => onPick(x.value)} className={`w-full min-h-11 flex items-center justify-between gap-3 px-3 py-2 rounded-xl border text-left text-sm font-medium ${value === x.value ? "border-sakura-600 dark:border-sakura-400 bg-sakura-50 dark:bg-sakura-950" : "border-paper-200 dark:border-paper-800 hover:bg-paper-50 dark:hover:bg-paper-800"}`}>{x.label}{value === x.value && <Check className="w-4 h-4 shrink-0" aria-hidden />}</button></li>
            ))}</ul>
          )}
          {group("Suggested", binders.length > 8 ? [...suggested, ...late] : suggested)}
          {group("Binders", binders.filter(b => b.kind !== "deck" && !isList(b)))}
          {group("Decks", binders.filter(b => b.kind === "deck"))}
          {group("Lists (cards you want)", binders.filter(isList))}
        </>
      )}
    </div>
  );
}

/** A form field that opens the picker */
export function BinderField({ label, title = label, onPick, onNew, placeholder = "Choose a binder", disabled, className = "", ...rest }: PickerProps & { label: string; /** The picker's heading */ title?: string; placeholder?: string; disabled?: boolean; className?: string }) {
  const [open, setOpen] = useState(false), id = useId(), sets = useSets();
  const { binders, value, extra } = rest, at = binders.find(b => b.id === value), other = extra?.find(x => x.value === value);
  return (
    <div className={className}>
      <span id={`${id}-l`} className={labelCls}>{label}</span>
      <button type="button" id={`${id}-b`} aria-labelledby={`${id}-l ${id}-b`} aria-haspopup="dialog" disabled={disabled} onClick={() => setOpen(true)} className={`${inputCls} min-h-11 flex items-center gap-2.5 text-left disabled:opacity-50`}>
        {at && <BinderMark binder={at} sets={sets} className="w-5 h-5 text-sakura-700 dark:text-sakura-300" />}
        <span className="min-w-0 flex-1 truncate">{at?.binder ?? other?.label ?? placeholder}</span>
        <ChevronDown className="w-4 h-4 shrink-0" aria-hidden />
      </button>
      {open && (
        <Dialog title={title} onClose={() => setOpen(false)}>
          <BinderPicker {...rest} onPick={v => { onPick(v); setOpen(false); }} onNew={onNew && (name => { const e = onNew(name); if (!e) setOpen(false); return e; })} />
        </Dialog>
      )}
    </div>
  );
}
