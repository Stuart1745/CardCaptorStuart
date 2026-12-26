"use client";

import React, { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { collectionCall } from "@/lib/cardPrices";
import { isList, type CollectionBinder, type CollectionCard } from "@/lib/collection";
import { MAX_WANTS, oracleOf, priced, printsOf, utcDay, type Want } from "@/lib/wants";
import { inputCls, labelCls, primaryBtn } from "../formStyles";
import { Dialog, Problem, plural, todayDate } from "../collection/ui";
import { search } from "./WantDialog";

/** Put a whole list of the collection on the want list, each card to wait for a price below today's. */
export function FromListDialog({ binders, start, wants, onAdd, onClose }: { binders: CollectionBinder[]; start: string | null; wants: Want[]; onAdd: (w: Want[], said: string) => Promise<string | null>; onClose: () => void }) {
  const lists = binders.filter(isList), [id, setId] = useState(lists.find(l => l.id === start)?.id ?? lists[0]?.id ?? "");
  const [less, setLess] = useState("10"), [exact, setExact] = useState(false), [skip, setSkip] = useState(true);
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const owned = useMemo(() => new Set(binders.filter(b => !isList(b)).flatMap(b => b.cards.map(c => c.n))), [binders]);
  const cards = (lists.find(l => l.id === id)?.cards ?? []).filter(c => !skip || !owned.has(c.n)), names = new Set(cards.map(c => c.n)).size;

  const add = async () => {
    setError(null); setBusy("Looking up the cards…");
    try {
      const oracle = new Map<string, string>(), ids = [...new Set(cards.map(c => c.id))];
      for (let i = 0; i < ids.length; i += 75) for (const p of await collectionCall<{ id: string; oracle_id?: string; card_faces?: { oracle_id?: string }[] }>(ids.slice(i, i + 75).map(x => ({ id: x })))) oracle.set(p.id, oracleOf(p));
      // One line a card, or a printing and finish when it has to be that one
      const lines = new Map<string, { c: CollectionCard; o: string; q: number }>(), have = new Set(wants.map(w => w.o));
      let already = 0;
      for (const c of cards) {
        const o = oracle.get(c.id);
        if (!o) continue;
        if (have.has(o)) { already++; continue; }
        const k = exact ? `${c.id}|${c.f ?? ""}` : o, l = lines.get(k);
        if (l) l.q += c.q; else lines.set(k, { c, o, q: c.q });
      }
      if (!lines.size) { setBusy(null); return setError(already ? "Every card there is on your want list already." : "Those cards couldn't be found on Scryfall."); }
      if (wants.length + lines.size > MAX_WANTS) { setBusy(null); return setError(`The want list holds ${MAX_WANTS} cards, and this would make ${wants.length + lines.size}.`); }
      const prints = await printsOf([...lines.values()].map(l => l.o), search, (done, total) => setBusy(`Getting prices: ${done} of ${total}`)), day = utcDay(), off = Number(less) / 100;
      const made = [...lines.values()].map(({ c, o, q }): Want => {
        const w: Want = { id: crypto.randomUUID(), n: c.n, o, img: c.id, q: Math.min(q, 99), a: todayDate(), ...(exact ? { only: { id: c.id, s: c.s, sn: c.sn, cn: c.cn }, f: c.f ? "foil" as const : "normal" as const } : {}) };
        const first = priced(w, prints.get(o) ?? [], day).want;
        return less && first.now ? { ...first, target: Math.max(0.01, Math.round(first.now.usd * (1 - off) * 100) / 100) } : first;
      });
      setBusy("Saving…");
      const e = await onAdd(made, `Added ${plural(made.length, "card")}${already ? `. ${already} were there already` : ""}.`);
      if (e) { setError(e); setBusy(null); }
    } catch { setError("Scryfall stopped answering. Nothing was added; try again in a minute."); setBusy(null); }
  };
  return (
    <Dialog title="Add from a list" onClose={onClose} footer={<div className="flex items-center justify-end gap-3">{busy && <p role="status" className="text-sm tabular-nums">{busy}</p>}<button type="button" onClick={() => void add()} disabled={!!busy || !names} className={primaryBtn}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Add {plural(names, "card")}</button></div>}>
      <div className="space-y-5">
        <div><label className={labelCls} htmlFor="from-list">List</label><select id="from-list" value={id} onChange={e => setId(e.target.value)} className={inputCls}>{lists.map(l => <option key={l.id} value={l.id}>{l.binder}</option>)}</select></div>
        <div><label className={labelCls} htmlFor="from-less">Tell me when a card is</label><select id="from-less" value={less} onChange={e => setLess(e.target.value)} className={inputCls}>{[5, 10, 15, 20, 30, 50].map(p => <option key={p} value={p}>{p}% cheaper than today</option>)}<option value="">Don&apos;t set a price</option></select></div>
        <div>
          <label className="flex items-center gap-2 py-2 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={skip} onChange={e => setSkip(e.target.checked)} /> Leave out cards I already own</label>
          <label className="flex items-center gap-2 py-2 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={exact} onChange={e => setExact(e.target.checked)} /> Only the printings on the list</label>
        </div>
        {error && <Problem>{error}</Problem>}
      </div>
    </Dialog>
  );
}
