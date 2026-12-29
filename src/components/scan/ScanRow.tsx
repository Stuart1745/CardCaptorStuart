"use client";

import React from "react";
import { Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { formatPrice } from "@/lib/cardPrices";
import { neutralBtn } from "../formStyles";
import { aboutCopy, cardImage } from "../collection/ui";
import type { Scanned } from "./ScanView";

export interface ScanRowProps {
  scan: Scanned; price: number | null;
  /** Whether it is already in the collection, and where */
  have: string;
  onDetails: () => void;
  onFix: () => void; onMore: (by: number) => void; onFinish: () => void; onRemove: () => void;
  /** The printing is right as it is */
  onSure: () => void;
  /** Read twice in a row: two cards, or only one */
  onAgain: (two: boolean) => void;
}

/** One scanned card. `photo`, what the camera saw, is shown beside it while reviewing; `place` is where it is in the pile. */
export function ScanRow({ scan: s, price, have, photo, place, onDetails, onFix, onMore, onFinish, onRemove, onSure, onAgain }: ScanRowProps & { photo?: string | null; place?: number }) {
  const picture = "w-full h-fit aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800";
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 py-4">
      <div className={`grid gap-1.5 h-fit ${place ? "grid-cols-2 w-44 sm:w-64 sm:row-span-2" : "w-14 row-span-2"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {place && (photo ? <div className={`${picture} overflow-hidden`}><img src={photo} alt={`Your ${s.card.name}`} className="w-full h-full object-cover scale-[1.34]" /></div> : <div className={`${picture} grid place-content-center p-1 text-center text-xs text-paper-600 dark:text-paper-300`}>No photo</div>)}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cardImage(s.card.id, place ? "normal" : "small")} alt="" loading="lazy" className={picture} />
      </div>
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-2">
          <p className="font-medium min-w-0 break-words">{s.card.name}</p>
          <p className="shrink-0 tabular-nums font-semibold">{price !== null ? formatPrice(price * s.q) : ""}</p>
        </div>
        <button type="button" onClick={onFix} className={`py-1 text-left text-sm underline underline-offset-2 decoration-dotted ${s.unsure ? "font-semibold text-amber-800 dark:text-amber-300" : "text-paper-600 dark:text-paper-300"}`}>
          {s.card.setName} #{s.card.number}{s.doubt ? ": hard to read, check the card" : s.unsure ? ": check the printing" : ""}
        </button>
        {have && <p className="text-sm text-paper-600 dark:text-paper-300">{have}</p>}
        {aboutCopy(s) && <p className="text-sm font-medium">{aboutCopy(s)}</p>}
        {place && <p className="text-sm text-paper-600 dark:text-paper-300 tabular-nums">Card {place} from the top</p>}
        {s.unsure && place && <button type="button" onClick={onSure} className={`${neutralBtn} mt-1.5`}>{s.doubt ? "This card is right" : "This printing is right"}</button>}
        {s.again && (
          <div className="mt-1.5">
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Read twice in a row. Do you have two?</p>
            <div className="flex flex-wrap gap-2 mt-1.5"><button type="button" onClick={() => onAgain(true)} className={neutralBtn}>Yes, two</button><button type="button" onClick={() => onAgain(false)} className={neutralBtn}>No, just one</button></div>
          </div>
        )}
      </div>
      <div className={`flex flex-wrap items-center gap-1.5 mt-2 ${place ? "col-span-2 sm:col-span-1 sm:col-start-2" : ""}`}>
          <button type="button" aria-label={`One less ${s.card.name}`} disabled={s.q <= 1} onClick={() => onMore(-1)} className={`${neutralBtn} !p-2.5`}><Minus className="w-4 h-4" aria-hidden /></button>
          <span className="w-6 text-center tabular-nums font-semibold">{s.q}</span>
          <button type="button" aria-label={`One more ${s.card.name}`} onClick={() => onMore(1)} className={`${neutralBtn} !p-2.5`}><Plus className="w-4 h-4" aria-hidden /></button>
          <button type="button" aria-pressed={!!s.f} disabled={s.card.finishes.length < 2} onClick={onFinish}
            className={`px-3 py-2 rounded-lg text-sm font-medium ${s.f ? "bg-accent text-on-accent" : "bg-paper-100 dark:bg-paper-800 text-paper-700 dark:text-paper-200"} disabled:opacity-70`}>
            {s.f === "etched" ? "Etched" : s.f ? "Foil" : "Normal"}{s.by === "guess" ? "?" : ""}
          </button>
          {place && <button type="button" onClick={onDetails} className={neutralBtn}><Pencil className="w-4 h-4" aria-hidden /> Details</button>}
        <button type="button" aria-label={`Remove ${s.card.name}`} onClick={onRemove} className="ml-auto p-2.5 rounded-lg text-paper-600 dark:text-paper-300 hover:bg-paper-100 dark:hover:bg-paper-800"><Trash2 className="w-4 h-4" aria-hidden /></button>
      </div>
    </li>
  );
}
