"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import { countOf, isList, newBinderId, type CollectionBinder, type CollectionCard } from "@/lib/collection";
import { collectionCall } from "@/lib/cardPrices";
import { parseDecklist } from "@/lib/decks";
import { inputCls, labelCls, primaryBtn } from "../formStyles";
import { priceOfPrinting, toPrinting, type ScryPrint } from "./PrintingPicker";
import { BinderOptions, Problem, plural, todayDate } from "./ui";
import type { CollectionStore } from "./useCollection";

/** Add cards from a pasted list: "2 Sol Ring (C21) 263 *F*", or just names. */
export function PasteList({ binders, change, onDone }: { binders: CollectionBinder[]; change: CollectionStore["change"]; onDone: () => void }) {
  const [text, setText] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    const lines = parseDecklist(text);
    if (!lines.length) return setError("There are no cards in that.");
    setBusy(true); setError(null);
    try {
      const cards: CollectionCard[] = [], lost: string[] = [], wanted = binders.some(b => b.id === to && isList(b));
      for (let i = 0; i < lines.length; i += 75) {
        const part = lines.slice(i, i + 75), found = await collectionCall<ScryPrint>(part.map(l => (l.set && l.number ? { set: l.set, collector_number: l.number } : l.set ? { name: l.name, set: l.set } : { name: l.name })));
        const same = (c: ScryPrint, name: string) => c.name.toLowerCase() === name.toLowerCase() || c.name.toLowerCase().split(" // ").includes(name.toLowerCase());
        for (const l of part) {
          const c = found.find(x => (l.set && l.number ? x.set === l.set && x.collector_number.toLowerCase() === l.number.toLowerCase() : same(x, l.name) && (!l.set || x.set === l.set)));
          if (!c) { lost.push(l.name); continue; }
          const p = toPrinting(c), f = !p.finishes.includes("nonfoil") || (l.foil && p.finishes.length > 1) ? (p.finishes.includes("foil") ? "foil" as const : "etched" as const) : undefined;
          cards.push({ id: p.id, n: p.n, s: p.s, sn: p.sn, cn: p.cn, r: p.r, q: l.qty, a: todayDate(), f, p: wanted ? undefined : priceOfPrinting(p, f) });
        }
      }
      // All or nothing, so fixing a line and trying again can't add the rest twice
      if (lost.length) return setError(`Scryfall doesn't know: ${lost.slice(0, 8).join(", ")}${lost.length > 8 ? ` and ${lost.length - 8} more` : ""}. Fix or remove those lines. Nothing was added yet.`);
      const id = to || newBinderId("Pasted list", binders.map(b => b.id)), name = binders.find(b => b.id === to)?.binder ?? "Pasted list";
      const e = change([...(to ? [] : [{ op: "create" as const, id, name }]), { op: "add", to: id, cards }], `Added ${plural(countOf(cards), "card")} to ${name}`);
      if (e) setError(e); else onDone();
    } catch { setError("Scryfall didn't answer. Try again in a moment. Nothing was added."); }
    finally { setBusy(false); }
  };

  return (
    <div className="mt-6 pt-5 border-t border-paper-100 dark:border-paper-800 space-y-4">
      <div>
        <label className={labelCls} htmlFor="paste">Or paste a list</label>
        <textarea id="paste" rows={5} value={text} onChange={e => setText(e.target.value)} placeholder={"2 Sol Ring (C21) 263\n1 Arcane Signet"} className={inputCls} />
        <p className="mt-1 text-sm text-paper-600 dark:text-paper-300">Add *F* to a line for foil. Without a set, Scryfall picks the printing.</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-44">
          <label className={labelCls} htmlFor="paste-to">Add to</label>
          <select id="paste-to" value={to} onChange={e => setTo(e.target.value)} className={inputCls}><option value="">New binder: Pasted list</option><BinderOptions binders={binders} /></select>
        </div>
        <button type="button" disabled={busy || !text.trim()} onClick={() => void add()} className={primaryBtn}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Add these</button>
      </div>
      {error && <Problem>{error}</Problem>}
    </div>
  );
}
