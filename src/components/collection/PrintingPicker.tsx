"use client";

import React, { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import type { CollectionCard } from "@/lib/collection";
import { formatPrice, scryfallGet } from "@/lib/cardPrices";
import { inputCls, labelCls, primaryBtn } from "../formStyles";
import { Problem, cardImage } from "./ui";

export interface ScryPrint {
  id: string; name: string; set: string; set_name: string; collector_number: string; rarity: string; released_at: string;
  finishes: string[]; prices: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null };
  oracle_id?: string; card_faces?: { oracle_id?: string }[];
}
/** A printing as the collection stores it, without what differs between copies */
export type Printing = Pick<CollectionCard, "id" | "n" | "s" | "sn" | "cn" | "r"> & { finishes: string[]; prices?: ScryPrint["prices"] };
/** What a printing goes for today in a finish */
export const priceOfPrinting = (p: Printing, f?: "foil" | "etched") => { const v = f === "etched" ? p.prices?.usd_etched ?? p.prices?.usd_foil : f ? p.prices?.usd_foil : p.prices?.usd; return v ? parseFloat(v) : undefined; };
export const toPrinting = (c: ScryPrint): Printing => ({
  id: c.id, n: c.name, s: c.set, sn: c.set_name, cn: c.collector_number, finishes: c.finishes, prices: c.prices,
  r: ({ common: "C", uncommon: "U", rare: "R", mythic: "M", special: "S", bonus: "B" } as Record<string, string>)[c.rarity] ?? "",
});

/** "fdn 123", "FDN #123" */
const SET_NUMBER = /^([a-z0-9]{3,6})\s+#?(\d+[a-z★†]?)$/i;

/** Find a card by name (or set code and number), then choose which printing of it, or with `onAny` that it doesn't matter. */
export function PrintingPicker({ start = "", onPick, onAny }: { start?: string; onPick: (p: Printing, print: ScryPrint) => void; onAny?: (print: ScryPrint) => void }) {
  const [text, setText] = useState(start);
  /** The exact name whose printings are shown */
  const [name, setName] = useState(start);
  const [names, setNames] = useState<string[]>([]);
  const [prints, setPrints] = useState<{ of: string; list: ScryPrint[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = text.trim(), byNumber = q.match(SET_NUMBER);
    if (q.length < 2) return;
    const stop = new AbortController();
    const t = setTimeout(async () => {
      setBusy(true);
      setError(null);
      try {
        if (name === q || byNumber) {
          const query = name === q ? `!"${q.replaceAll('"', "")}"` : `set:${byNumber![1]} number:${byNumber![2]}`;
          const list: ScryPrint[] = [];
          // Basic lands have hundreds of printings: the newest 525 are enough to choose from
          for (let page = 1; page <= 3; page++) {
            const r = await scryfallGet<{ data: ScryPrint[]; has_more: boolean }>(`/cards/search?unique=prints&order=released&include_extras=true&page=${page}&q=${encodeURIComponent(`${query} game:paper`)}`, stop.signal);
            list.push(...(r?.data ?? []));
            if (!r?.has_more) break;
          }
          setPrints({ of: q, list });
          setNames([]);
        } else {
          const r = await scryfallGet<{ data: string[] }>(`/cards/autocomplete?q=${encodeURIComponent(q)}`, stop.signal);
          setNames(r?.data ?? []);
          setPrints(null);
          if (!r?.data.length) setError("No card by that name.");
        }
      } catch {
        if (!stop.signal.aborted) setError("Scryfall didn't answer. Try again in a moment.");
      } finally {
        if (!stop.signal.aborted) setBusy(false);
      }
    }, name === q ? 0 : 250);
    return () => { clearTimeout(t); stop.abort(); };
  }, [text, name]);

  const shown = prints && prints.of === text.trim() ? prints.list : null;
  return (
    <div className="space-y-4">
      <div>
        <label className={labelCls} htmlFor="printing-search">Card name, or set code and number</label>
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-paper-500" aria-hidden />
          <input id="printing-search" type="search" autoFocus autoComplete="off" value={text} onChange={e => { setText(e.target.value); setName(""); }} placeholder="Sol Ring, or FDN 123" className={`${inputCls} pl-9`} />
          {busy && <Loader2 className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-paper-500" aria-label="Searching" />}
        </div>
      </div>
      {error && <Problem>{error}</Problem>}
      {names.length > 0 && !shown && (
        <ul className="divide-y divide-paper-100 dark:divide-paper-800">
          {names.map(n => (
            <li key={n}><button type="button" onClick={() => { setText(n); setName(n); }} className="w-full px-2 py-2.5 rounded-lg text-left font-medium hover:bg-paper-100 dark:hover:bg-paper-800">{n}</button></li>
          ))}
        </ul>
      )}
      {onAny && shown && shown.length > 0 && <button type="button" onClick={() => onAny(shown[0])} className={`${primaryBtn} w-full`}>Any printing will do</button>}
      {shown && (shown.length === 0 ? <p className="text-sm text-paper-600 dark:text-paper-300">No printing found.</p> : (
        <ul className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {shown.map(c => {
            const price = c.prices.usd ?? c.prices.usd_foil ?? c.prices.usd_etched;
            return (
              <li key={c.id}>
                <button type="button" onClick={() => onPick(toPrinting(c), c)} className="w-full h-full p-2 rounded-xl text-left hover:bg-paper-100 dark:hover:bg-paper-800">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={cardImage(c.id, "normal")} alt="" loading="lazy" className="w-full aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
                  <span className="mt-2 block text-sm font-medium leading-snug">{c.set_name}</span>
                  <span className="block text-xs text-paper-600 dark:text-paper-300 tabular-nums">{c.set.toUpperCase()} #{c.collector_number}, {c.released_at.slice(0, 4)}{price ? `, ${formatPrice(parseFloat(price))}` : ""}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ))}
    </div>
  );
}
