"use client";

import React, { useState } from "react";
import { ExternalLink, Trash2 } from "lucide-react";
import { isList, newBinderId, rowKey, type CollectionBinder, type CollectionCard, type CollectionOp } from "@/lib/collection";
import { formatPrice } from "@/lib/cardPrices";
import { dangerBtn, inputCls, labelCls, neutralBtn, primaryBtn } from "../formStyles";
import { PrintingPicker, priceOfPrinting, type Printing } from "./PrintingPicker";
import { BinderOptions, CopyFields, Dialog, NEW_COPY, Problem, cardImage, copyOf, detailsOf, plural, readPaid, todayDate, type CopyDetails } from "./ui";
import type { CollectionStore } from "./useCollection";

const BAD_PRICE = "Type the price as a number, like 4.50, or leave it empty.";

/** One row of a binder: change it, move some copies, or remove it. */
export function CardDialog({ card, binder, binders, price, others: prices, change, onClose }: {
  card: CollectionCard; binder: CollectionBinder; binders: CollectionBinder[]; price: number | null; others: { label: string; price: number | null }[]; change: CollectionStore["change"]; onClose: () => void;
}) {
  const [details, setDetails] = useState(() => detailsOf(card));
  const [printing, setPrinting] = useState<Printing | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [moveTo, setMoveTo] = useState("");
  const [moveQty, setMoveQty] = useState(card.q);
  const [error, setError] = useState<string | null>(null);
  const others = binders.filter(b => b.id !== binder.id);
  const now = { ...card, ...(printing ?? {}) };
  const pick = (q: number) => ({ from: binder.id, key: rowKey(card), q });
  const run = (ops: CollectionOp[], done: string) => { const e = change(ops, done); if (e) setError(e); else onClose(); };

  const save = () => {
    const paid = readPaid(details.paid);
    if (paid === null) return setError(BAD_PRICE);
    if (!details.q) return setError("Type a quantity, or use Remove.");
    const next: CollectionCard = {
      ...card, ...(printing ? { id: printing.id, n: printing.n, s: printing.s, sn: printing.sn, cn: printing.cn, r: printing.r } : {}),
      ...copyOf(details, paid),
    };
    if (rowKey(next) === rowKey(card) && next.q === card.q) return onClose();
    run([{ op: "edit", pick: pick(card.q), card: next }], `Changed ${next.n}`);
  };

  if (choosing) return (
    <Dialog title="Choose the printing" wide onClose={() => setChoosing(false)}>
      <PrintingPicker start={card.n.split(" // ")[0]} onPick={p => { setPrinting(p); setChoosing(false); }} />
    </Dialog>
  );
  return (
    <Dialog title={now.n} onClose={onClose} footer={
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => run([{ op: "remove", picks: [pick(card.q)] }], `Removed ${card.q > 1 ? `${card.q} ` : ""}${card.n}`)} className={dangerBtn}><Trash2 className="w-4 h-4" aria-hidden /> Remove{card.q > 1 ? ` all ${card.q}` : ""}</button>
        <button type="button" onClick={save} className={primaryBtn}>Save</button>
      </div>
    }>
      <div className="space-y-5">
        <div className="flex gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cardImage(now.id, "normal")} alt="" className="w-36 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
          <div className="min-w-0 space-y-2 text-sm">
            <p className="font-medium">{now.sn}</p>
            <p className="text-paper-600 dark:text-paper-300 tabular-nums">{now.s.toUpperCase()} #{now.cn}</p>
            {price !== null && !printing && <p className="tabular-nums"><span className="font-semibold">{formatPrice(price)}</span> <span className="text-paper-600 dark:text-paper-300">each today</span></p>}
            {card.a && <p className="text-paper-600 dark:text-paper-300">Added {new Date(`${card.a}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</p>}
            <button type="button" onClick={() => setChoosing(true)} className={neutralBtn}>Change printing</button>
            <a href={`https://scryfall.com/card/${now.s}/${encodeURIComponent(now.cn)}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 py-1 font-medium text-sakura-700 dark:text-sakura-300 hover:underline underline-offset-2">Scryfall <ExternalLink className="w-3.5 h-3.5" aria-hidden /></a>
          </div>
        </div>
        {!printing && prices.length > 0 && (
          <dl aria-label="Other prices for one copy" className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            {prices.map(p => <div key={p.label}><dt className="text-paper-600 dark:text-paper-300">{p.label}</dt><dd className="font-semibold tabular-nums">{p.price === null ? "No price" : formatPrice(p.price)}</dd></div>)}
          </dl>
        )}
        <CopyFields value={details} onChange={setDetails} finishes={printing?.finishes} />
        {error && <Problem>{error}</Problem>}
        <div className="pt-5 border-t border-paper-100 dark:border-paper-800">
          <label className={labelCls} htmlFor="move-to">Move from {binder.binder}</label>
          <div className="flex flex-wrap gap-2">
            {card.q > 1 && <input type="number" inputMode="numeric" min={1} max={card.q} aria-label="How many to move" value={moveQty || ""} onChange={e => setMoveQty(Math.max(0, Math.min(card.q, Math.floor(Number(e.target.value)) || 0)))} className={`${inputCls} !w-20`} />}
            <select id="move-to" value={moveTo} onChange={e => setMoveTo(e.target.value)} className={`${inputCls} !w-auto flex-1 min-w-40`}>
              <option value="">Choose a binder</option>
              <BinderOptions binders={others} />
            </select>
            <button type="button" disabled={!moveTo || !moveQty} className={neutralBtn}
              onClick={() => run([{ op: "move", picks: [pick(moveQty)], to: moveTo }], `Moved ${moveQty > 1 ? `${moveQty} ` : ""}${card.n} to ${others.find(b => b.id === moveTo)?.binder}`)}>
              Move{card.q > 1 ? ` ${moveQty || ""} of ${card.q}` : ""}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/** Add cards by hand. Stays open, so several can go in one after another; with `start`, it is for that card only and `onAdded` hears how many. */
export function AddCardDialog({ binders, binderId, change, onClose, start, onAdded }: {
  binders: CollectionBinder[]; binderId?: string; change: CollectionStore["change"]; onClose: () => void; start?: { printing: Printing; q: number; f?: "foil" | "etched" }; onAdded?: (q: number) => void;
}) {
  const [printing, setPrinting] = useState<Printing | null>(start?.printing ?? null);
  const [details, setDetails] = useState<CopyDetails>({ ...NEW_COPY, ...(start ? { q: start.q, f: start.f } : {}) });
  const [to, setTo] = useState(binderId ?? binders[0]?.id ?? "");
  const [name, setName] = useState("");
  const [added, setAdded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = () => {
    const paid = readPaid(details.paid);
    if (paid === null) return setError(BAD_PRICE);
    if (!printing || !details.q) return setError("Type a quantity.");
    const id = to || newBinderId(name, binders.map(b => b.id));
    const { n, s, sn, cn, r } = printing;
    const card: CollectionCard = { n, s, sn, cn, r, id: printing.id, a: todayDate(),
      // Without a price paid, today's: gains then count from the day it came in. Nothing is paid for a wish.
      ...copyOf(details, paid ?? (binders.some(b => b.id === to && isList(b)) || details.marks.includes("proxy") ? undefined : priceOfPrinting(printing, details.f))) };
    const where = to ? binders.find(b => b.id === to)?.binder : name.trim();
    const done = `Added ${details.q > 1 ? `${details.q} ` : ""}${printing.n} to ${where}`;
    const e = change([...(to ? [] : [{ op: "create" as const, id, name }]), { op: "add", to: id, cards: [card] }], done);
    if (e) return setError(e);
    if (start) return onAdded?.(details.q);
    setTo(id);
    setAdded(done);
    setPrinting(null);
    setError(null);
  };

  if (!printing) return (
    <Dialog title="Add a card" wide onClose={onClose}>
      {added && <p role="status" className="mb-4 text-sm font-medium text-emerald-700 dark:text-emerald-400">{added}. Search for the next one, or close.</p>}
      <PrintingPicker onPick={p => { setPrinting(p); setDetails(d => ({ ...NEW_COPY, c: d.c, l: d.l, f: p.finishes.includes("nonfoil") ? undefined : p.finishes.includes("foil") ? "foil" : "etched" })); }} />
    </Dialog>
  );
  return (
    <Dialog title={printing.n} onClose={onClose} footer={
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setPrinting(null)} className={neutralBtn}>{start ? "Another printing" : "Back"}</button>
        <button type="button" onClick={add} className={primaryBtn}>Add {details.q > 1 ? plural(details.q, "copy", "copies") : "card"}</button>
      </div>
    }>
      <div className="space-y-5">
        <div className="flex gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cardImage(printing.id, "normal")} alt="" className="w-28 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
          <div className="text-sm"><p className="font-medium">{printing.sn}</p><p className="text-paper-600 dark:text-paper-300 tabular-nums">{printing.s.toUpperCase()} #{printing.cn}</p></div>
        </div>
        <CopyFields value={details} onChange={setDetails} finishes={printing.finishes} paidHint="Today's price" />
        <div>
          <label className={labelCls} htmlFor="add-to">Binder</label>
          <select id="add-to" value={to} onChange={e => setTo(e.target.value)} className={inputCls}>
            <BinderOptions binders={binders} />
            <option value="">New binder…</option>
          </select>
          {!to && <input aria-label="New binder name" value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="New binder name" className={`${inputCls} mt-2`} />}
        </div>
        {error && <Problem>{error}</Problem>}
      </div>
    </Dialog>
  );
}
