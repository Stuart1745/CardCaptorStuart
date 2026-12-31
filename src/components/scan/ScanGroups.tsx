"use client";

import React, { useMemo, useState } from "react";
import { Archive, Trash2 } from "lucide-react";
import { cardPrice, formatPrice, pricePrintings } from "@/lib/cardPrices";
import type { CollectionBinder, CollectionOp } from "@/lib/collection";
import { addedDays, costGroup, costOps, shareDay, type CostGroup, type GroupInfo, type SavedGroup } from "@/lib/scan/groups";
import { inputCls, labelCls, neutralBtn, primaryBtn } from "../formStyles";
import { Dialog, Problem, downCls, plural, readPaid, signed, upCls } from "../collection/ui";
import type { Scanned } from "./ScanView";

export const dayName = (on: string) => new Date(on.length > 10 ? on : `${on}T12:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(on.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: "numeric" }) });

/** What the scans being worked on cost together, their name, and putting them away for later. */
export function GroupFields({ id, group, onChange, worth, suggested, onLater, busy }: {
  id: string; group: GroupInfo; onChange: (g: Partial<GroupInfo>) => void; worth: number; suggested: string; onLater?: () => void; busy?: boolean;
}) {
  const cost = readPaid(group.cost);
  return (
    <div className="mb-4">
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
        <div><label className={labelCls} htmlFor={`${id}-cost`}>Cost of all ($)</label><input id={`${id}-cost`} inputMode="decimal" value={group.cost} onChange={e => onChange({ cost: e.target.value })} placeholder="Not set" aria-describedby={`${id}-hint`} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor={`${id}-name`}>Group name</label><input id={`${id}-name`} value={group.name} maxLength={60} onChange={e => onChange({ name: e.target.value })} placeholder={suggested} className={inputCls} /></div>
      </div>
      <p id={`${id}-hint`} className="mt-1.5 text-sm text-paper-600 dark:text-paper-300">
        {cost === null ? <span className="font-medium text-red-700 dark:text-red-300">Type the cost as a number, like 41 or 41.50.</span>
          : cost === undefined ? "Without a cost, each card is saved at today's price."
          : <>Shared over the cards by what they&apos;re worth. {worth > 0 && <>Today: <span className={`font-semibold ${worth >= cost ? upCls : downCls}`}>{signed(worth - cost, formatPrice)}</span>.</>}</>}
      </p>
      {onLater && <button type="button" onClick={onLater} disabled={busy} className={`${neutralBtn} mt-3 min-h-11 w-full sm:w-auto`}><Archive className="w-4 h-4" aria-hidden /> {busy ? "Saving…" : "Save for later"}</button>}
    </div>
  );
}

/** Groups that were put away */
export function SavedGroups({ groups, onResume, onDelete, busy }: { groups: SavedGroup<Scanned>[]; onResume: (g: SavedGroup<Scanned>) => void; onDelete: (g: SavedGroup<Scanned>) => void; busy: boolean }) {
  const [sure, setSure] = useState<string | null>(null);
  return (
    <ul className="divide-y divide-paper-200 dark:divide-paper-800">
      {groups.map(g => (
        <li key={g.id} className="py-3">
          <p className="font-medium break-words">{g.name}</p>
          <p className="text-sm text-paper-600 dark:text-paper-300">{plural(g.count, "card")}{readPaid(g.cost) != null ? `, cost ${formatPrice(readPaid(g.cost)!)}` : ""}, saved {dayName(g.at)}</p>
          {sure === g.id ? (
            <div className="mt-2"><p className="text-sm font-medium">Delete these {plural(g.count, "scan")}? They aren&apos;t in your collection.</p>
              <div className="flex gap-2 mt-1.5"><button type="button" onClick={() => { setSure(null); onDelete(g); }} className={neutralBtn}>Delete them</button><button type="button" onClick={() => setSure(null)} className={neutralBtn}>Keep them</button></div></div>
          ) : (
            <div className="flex gap-2 mt-2">
              <button type="button" disabled={busy} onClick={() => onResume(g)} className={`${primaryBtn} min-h-11`}>Keep scanning</button>
              <button type="button" aria-label={`Delete ${g.name}`} onClick={() => setSure(g.id)} className={`${neutralBtn} min-h-11`}><Trash2 className="w-4 h-4" aria-hidden /></button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** What cards that are already in the collection cost together, by the day they were added. */
export function DayCost({ binders, onSave, onClose }: { binders: CollectionBinder[]; /** Without `ops` every card had its share already */ onSave: (ops: CollectionOp[], done: string, group: CostGroup) => string | null; onClose: () => void }) {
  const days = useMemo(() => addedDays(binders), [binders]);
  const [key, setKey] = useState(days[0]?.key ?? ""), [cost, setCost] = useState(""), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const day = days.find(d => d.key === key), suggested = day ? `${day.sets[0] ?? "Cards"}, ${dayName(day.on)}` : "";
  const save = async () => {
    const total = readPaid(cost);
    if (!day) return;
    if (total === null || total === undefined) return setError("Type what they cost as a number, like 41 or 41.50.");
    setBusy(true); setError(null);
    try {
      const { rows } = await pricePrintings([...new Set(day.cards.map(c => c.id))]);
      const each = shareDay(day, total, c => cardPrice(rows, c));
      const problem = onSave(costOps(day, each), `${plural(day.count, "card")} from ${dayName(day.on)} now cost ${formatPrice(total)} together`,
        costGroup({ id: `day-${day.on}-${day.from}`, name: name.trim() || suggested, cost: total, on: day.on, to: day.from }, day.cards.map((c, i) => ({ ...c, p: each[i] }))));
      if (problem) setError(problem); else onClose();
    } catch { setError("Today's prices couldn't be loaded, so the cost can't be shared out. Try again in a minute."); }
    setBusy(false);
  };
  return (
    <Dialog title="What did they cost?" onClose={onClose} footer={<div className="flex justify-end"><button type="button" onClick={() => void save()} disabled={busy || !day} className={primaryBtn}>{busy ? "Saving…" : "Save the cost"}</button></div>}>
      <p className="text-sm text-paper-600 dark:text-paper-300">For cards already in your collection. This replaces what is recorded as paid for each of them.</p>
      <div className="mt-4 grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
        <div><label className={labelCls} htmlFor="day-cost">Cost of all ($)</label><input id="day-cost" inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="day-name">Group name</label><input id="day-name" value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder={suggested} className={inputCls} /></div>
      </div>
      {error && <div className="mt-3"><Problem>{error}</Problem></div>}
      <fieldset className="mt-4"><legend className={labelCls}>Added on</legend>
        <ul className="divide-y divide-paper-200 dark:divide-paper-800">
          {days.map(d => (
            <li key={d.key}><label className="flex items-start gap-3 py-3 cursor-pointer">
              <input type="radio" name="day" checked={key === d.key} onChange={() => setKey(d.key)} className="mt-1 w-5 h-5 shrink-0" />
              <span className="min-w-0"><span className="block font-medium">{dayName(d.on)}: {plural(d.count, "card")} in {d.binder}</span><span className="block text-sm text-paper-600 dark:text-paper-300">{d.sets.slice(0, 2).join(", ")}{d.sets.length > 2 ? ` and ${plural(d.sets.length - 2, "more set")}` : ""}. Paid {formatPrice(d.paid)}</span></span>
            </label></li>
          ))}
        </ul>
      </fieldset>
    </Dialog>
  );
}
