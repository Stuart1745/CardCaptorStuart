"use client";

import React, { useEffect, useRef, useState } from "react";
import { FolderPlus, X } from "lucide-react";
import { CONDITIONS, CONDITION_LABEL, LANGUAGES, type CardChange, type CollectionBinder, type CollectionCard } from "@/lib/collection";
import { inputCls, labelCls, neutralBtn, primaryBtn } from "../formStyles";

export type Finish = "foil" | "etched" | undefined;
export const cardImage = (id: string, size: "small" | "normal" | "large") => `https://cards.scryfall.io/${size}/front/${id[0]}/${id[1]}/${id}.jpg`;
export const whole = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
export const upCls = "text-emerald-700 dark:text-emerald-400", downCls = "text-rose-700 dark:text-rose-400";
/** With its sign: +$12 or −$12 */
export const signed = (n: number, show = whole) => `${n >= 0 ? "+" : "−"}${show(Math.abs(n))}`;
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
/** Today in the browser's own time zone, YYYY-MM-DD */
export const todayDate = () => new Date().toLocaleDateString("en-CA");

/** A modal on the browser's own <dialog>: Escape, focus and the backdrop come with it. */
export function Dialog({ title, onClose, wide, children, footer }: {
  title: string; onClose: () => void; wide?: boolean; children: React.ReactNode; footer?: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === ref.current) onClose(); }}
      className={`m-auto p-0 w-[calc(100vw-1rem)] ${wide ? "max-w-3xl" : "max-w-lg"} max-h-[92dvh] rounded-2xl shadow-xl bg-white dark:bg-paper-900 text-paper-900 dark:text-paper-100 backdrop:bg-paper-950/60`}>
      <div className="flex flex-col max-h-[92dvh]">
        <div className="flex items-center justify-between gap-3 pl-5 pr-3 py-3 border-b border-paper-100 dark:border-paper-800">
          <h2 className="text-lg font-semibold min-w-0 truncate">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2.5 rounded-lg text-paper-600 dark:text-paper-300 hover:bg-paper-100 dark:hover:bg-paper-800"><X className="w-5 h-5" aria-hidden /></button>
        </div>
        <div className="overflow-y-auto overscroll-contain p-5">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-paper-100 dark:border-paper-800">{footer}</div>}
      </div>
    </dialog>
  );
}

export const Problem = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className="text-sm text-red-700 dark:text-red-300">{children}</p>
);

/** Binders, then decks, as options of a select */
export function BinderOptions({ binders }: { binders: CollectionBinder[] }) {
  const decks = binders.filter(b => b.kind === "deck"), lists = binders.filter(b => b.kind === "list");
  return (
    <>
      <optgroup label="Binders">{binders.filter(b => b.kind !== "deck" && b.kind !== "list").map(b => <option key={b.id} value={b.id}>{b.binder}</option>)}</optgroup>
      {decks.length > 0 && <optgroup label="Decks">{decks.map(b => <option key={b.id} value={b.id}>{b.binder}</option>)}</optgroup>}
      {lists.length > 0 && <optgroup label="Lists (not owned)">{lists.map(b => <option key={b.id} value={b.id}>{b.binder}</option>)}</optgroup>}
    </>
  );
}

export const Languages = ({ also }: { also?: string }) => <>{Object.entries({ ...LANGUAGES, ...(also && !(also in LANGUAGES) ? { [also]: also } : {}) }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</>;

/** Change the same things about many cards. Anything left alone stays as it is on each. */
export function BulkDialog({ title, onSave, onClose }: { title: string; onSave: (set: CardChange) => string | null; onClose: () => void }) {
  const [v, setV] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const field = (k: string, label: string, options: React.ReactNode) => (
    <div>
      <label className={labelCls} htmlFor={`bulk-${k}`}>{label}</label>
      <select id={`bulk-${k}`} value={v[k] ?? ""} onChange={e => setV(o => ({ ...o, [k]: e.target.value }))} className={inputCls}><option value="">Leave as is</option>{options}</select>
    </div>
  );
  const save = () => {
    const paid = readPaid(v.p ?? "");
    if (paid === null) return setError("Type the price as a number, like 4.50, or leave it empty.");
    const set: CardChange = {
      ...(v.f ? { f: v.f === "normal" ? null : v.f as "foil" | "etched" } : {}), ...(v.c ? { c: v.c === "near_mint" ? null : v.c } : {}), ...(v.l ? { l: v.l === "en" ? null : v.l } : {}),
      ...(paid !== undefined ? { p: paid } : {}), ...Object.fromEntries((Object.keys(MARKS) as Mark[]).filter(m => v[m]).map(m => [m, v[m] === "yes"])),
    };
    if (!Object.keys(set).length) return onClose();
    setError(onSave(set));
  };
  return (
    <Dialog title={title} onClose={onClose} footer={<div className="flex justify-end"><button type="button" onClick={save} className={primaryBtn}>Change them</button></div>}>
      <div className="grid grid-cols-2 gap-4">
        {field("f", "Finish", <><option value="normal">Normal</option><option value="foil">Foil</option><option value="etched">Etched foil</option></>)}
        {field("c", "Condition", CONDITIONS.map(c => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>))}
        {field("l", "Language", <Languages />)}
        <div><label className={labelCls} htmlFor="bulk-p">Paid each ($)</label><input id="bulk-p" inputMode="decimal" value={v.p ?? ""} onChange={e => setV(o => ({ ...o, p: e.target.value }))} placeholder="Leave as is" className={inputCls} /></div>
        {(Object.keys(MARKS) as Mark[]).map(m => <React.Fragment key={m}>{field(m, MARKS[m], <><option value="yes">Yes</option><option value="no">No</option></>)}</React.Fragment>)}
      </div>
      {error && <div className="mt-4"><Problem>{error}</Problem></div>}
    </Dialog>
  );
}

/** Pick where cards go, or name a new binder for them. */
export function BinderPicker({ binders, onPick, onNew }: {
  binders: CollectionBinder[]; onPick: (id: string) => void; onNew: (name: string) => string | null;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <form className="space-y-2" onSubmit={e => { e.preventDefault(); setError(onNew(name)); }}>
        <label className={labelCls} htmlFor="new-binder-name">New binder</label>
        <div className="flex gap-2">
          <input id="new-binder-name" value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="Trade binder" className={inputCls} />
          <button type="submit" disabled={!name.trim()} className={`${neutralBtn} shrink-0`}><FolderPlus className="w-4 h-4" aria-hidden /> Create</button>
        </div>
        {error && <Problem>{error}</Problem>}
      </form>
      <ul className="divide-y divide-paper-100 dark:divide-paper-800">
        {binders.map(b => (
          <li key={b.id}>
            <button type="button" onClick={() => onPick(b.id)} className="w-full flex items-baseline justify-between gap-3 px-2 py-3 rounded-lg text-left hover:bg-paper-100 dark:hover:bg-paper-800">
              <span className="font-medium min-w-0 truncate">{b.binder}</span>
              <span className="shrink-0 text-sm tabular-nums text-paper-500 dark:text-paper-400">{b.kind === "deck" ? "Deck, " : b.kind === "list" ? "List, " : ""}{plural(b.cards.reduce((n, c) => n + c.q, 0), "card")}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export const MARKS = { signed: "Signed", altered: "Altered", misprint: "Misprint", proxy: "Proxy" } as const;
export type Mark = keyof typeof MARKS;
/** The things that differ between copies of one printing. `paid` is kept as typed. */
export interface CopyDetails { q: number; f: Finish; c: string; l: string; paid: string; marks: Mark[] }
export const NEW_COPY: CopyDetails = { q: 1, f: undefined, c: "near_mint", l: "en", paid: "", marks: [] };
type Copy = Pick<CollectionCard, "q" | "f" | "c" | "l" | "p" | Mark>;
export const detailsOf = (c: Copy): CopyDetails => ({ q: c.q, f: c.f, c: c.c ?? "near_mint", l: c.l ?? "en", paid: c.p === undefined ? "" : String(c.p), marks: (Object.keys(MARKS) as Mark[]).filter(m => c[m]) });
export const copyOf = (d: CopyDetails, paid: number | undefined): Copy => {
  const has = (m: Mark) => d.marks.includes(m) || undefined;
  return { q: d.q, f: d.f, p: paid, c: d.c === "near_mint" ? undefined : d.c, l: d.l === "en" ? undefined : d.l, signed: has("signed"), altered: has("altered"), misprint: has("misprint"), proxy: has("proxy") };
};
/** "Lightly played, Japanese, signed": what sets a copy apart, or nothing */
export const aboutCopy = (c: Pick<Copy, "c" | "l" | Mark>) => [c.c && (CONDITION_LABEL[c.c] ?? c.c), c.l && (LANGUAGES[c.l] ?? c.l), ...(Object.keys(MARKS) as Mark[]).map(m => c[m] && MARKS[m])].filter(Boolean).join(", ");
export const readPaid = (s: string): number | undefined | null => {
  const t = s.replace(/[$,\s]/g, "");
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? Math.round(n * 100) / 100 : null;
};

export function CopyFields({ value, onChange, finishes, paidHint = "Not recorded" }: { value: CopyDetails; onChange: (v: CopyDetails) => void; finishes?: string[]; paidHint?: string }) {
  const set = (v: Partial<CopyDetails>) => onChange({ ...value, ...v });
  const has = (f: string) => !finishes || finishes.includes(f) || (value.f ?? "nonfoil") === f;
  return (
    <div className="grid grid-cols-2 gap-4">
      <div>
        <label className={labelCls} htmlFor="copy-q">Quantity</label>
        <input id="copy-q" type="number" inputMode="numeric" min={1} max={9999} value={value.q || ""} onChange={e => set({ q: Math.max(0, Math.min(9999, Math.floor(Number(e.target.value)) || 0)) })} className={inputCls} />
      </div>
      <div>
        <label className={labelCls} htmlFor="copy-f">Finish</label>
        <select id="copy-f" value={value.f ?? ""} onChange={e => set({ f: (e.target.value || undefined) as Finish })} className={inputCls}>
          {has("nonfoil") && <option value="">Normal</option>}
          {has("foil") && <option value="foil">Foil</option>}
          {has("etched") && <option value="etched">Etched foil</option>}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="copy-c">Condition</label>
        <select id="copy-c" value={value.c} onChange={e => set({ c: e.target.value })} className={inputCls}>
          {CONDITIONS.map(c => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="copy-p">Paid each ($)</label>
        <input id="copy-p" inputMode="decimal" value={value.paid} onChange={e => set({ paid: e.target.value })} placeholder={paidHint} className={inputCls} />
      </div>
      <div>
        <label className={labelCls} htmlFor="copy-l">Language</label>
        <select id="copy-l" value={value.l} onChange={e => set({ l: e.target.value })} className={inputCls}><Languages also={value.l} /></select>
      </div>
      <fieldset className="col-span-2">
        <legend className="sr-only">Marks</legend>
        <div className="flex flex-wrap gap-x-5">
          {(Object.keys(MARKS) as Mark[]).map(m => <label key={m} className="flex items-center gap-2 py-2 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={value.marks.includes(m)} onChange={e => set({ marks: e.target.checked ? [...value.marks, m] : value.marks.filter(x => x !== m) })} /> {MARKS[m]}</label>)}
        </div>
      </fieldset>
    </div>
  );
}
