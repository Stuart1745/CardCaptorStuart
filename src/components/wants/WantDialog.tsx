"use client";

import React, { useEffect, useState } from "react";
import { ExternalLink, Loader2, PackageCheck, Trash2 } from "lucide-react";
import { formatPrice, scryfallGet } from "@/lib/cardPrices";
import { WORST } from "@/lib/shopping";
import { GRADE_LABEL } from "@/lib/storePrices";
import { atTarget, cheapest, oracleOf, priced, printsOf, sameWhich, utcDay, whichSays, type Search, type Want, type WantPrint, type Which } from "@/lib/wants";
import { PrintingsDialog } from "./PrintingsDialog";
import { dangerBtn, inputCls, labelCls, neutralBtn, primaryBtn } from "../formStyles";
import { PrintingPicker } from "../collection/PrintingPicker";
import { longDate } from "../collection/ValueChart";
import { Dialog, Problem, cardImage, readPaid, todayDate } from "../collection/ui";

export const search: Search = path => scryfallGet(path);
export const finishName = (f?: "foil" | "etched") => (f === "etched" ? "etched foil" : f ?? "");

/** Add a card to the want list, or change one: which printing, which finish, and the price to wait for. */
export function WantDialog({ was, start, onSave, onRemove, onGot, onClose }: {
  was?: Want; /** The card to add, when it is known already */ start?: Pick<Want, "n" | "o" | "img">; onSave: (w: Want) => Promise<string | null>; onRemove?: () => void; onGot?: (print: WantPrint, f?: "foil" | "etched") => void; onClose: () => void;
}) {
  const [card, setCard] = useState(was ? { n: was.n, o: was.o, img: was.img } : start), [which, setWhich] = useState<Which>({ only: was?.only, some: was?.some, not: was?.not }), { only } = which, [printings, setPrintings] = useState(false);
  const [f, setF] = useState<Want["f"]>(was?.f), [c, setC] = useState(was?.c), [q, setQ] = useState(was?.q ?? 1), [target, setTarget] = useState(was?.target === undefined ? "" : String(was.target));
  const [picking, setPicking] = useState(!was && !start), [prints, setPrints] = useState<{ of: string; list: WantPrint[] | null } | null>(null);
  const [saving, setSaving] = useState(false), [error, setError] = useState<string | null>(null);

  const oracle = card?.o;
  useEffect(() => {
    if (!oracle) return;
    let gone = false;
    printsOf([oracle], search).then(m => { if (!gone) setPrints({ of: oracle, list: m.get(oracle) ?? [] }); }, () => { if (!gone) setPrints({ of: oracle, list: null }); });
    return () => { gone = true; };
  }, [oracle]);

  if (picking || !card) return (
    <Dialog title={was ? "Choose the printing" : "Add to your want list"} wide onClose={card ? () => setPicking(false) : onClose}>
      <PrintingPicker start={card?.n.split(" // ")[0]}
        onAny={p => { setCard({ n: p.name, o: oracleOf(p), img: p.id }); setWhich({}); setPicking(false); }}
        onPick={(p, print) => { setCard({ n: p.n, o: oracleOf(print), img: p.id }); setWhich({ only: { id: p.id, s: p.s, sn: p.sn, cn: p.cn } }); setPicking(false); }} />
    </Dialog>
  );

  const known = prints?.of === card.o ? prints.list : undefined, now = known ? cheapest({ ...which, f }, known) : undefined;
  if (printings && known) return <PrintingsDialog name={card.n} prints={known} f={f} value={which} onSave={w => { setWhich(w); setPrintings(false); setError(null); }} onClose={() => setPrintings(false)} />;
  const wish = readPaid(target), nothing = known && !now;
  const save = async () => {
    if (wish === null) return setError("Type your price as a number, like 4.50, or leave it empty.");
    if (!q) return setError("Type a quantity.");
    const same = was && was.o === card.o && sameWhich(was, which) && was.f === f;
    let w: Want = { id: was?.id ?? crypto.randomUUID(), a: was?.a ?? todayDate(), ...card, q, ...which, f, c, target: wish, ...(same ? { on: was.on, now: was.now, low: was.low, shop: was.shop, hit: was.target === wish ? was.hit : undefined } : {}) };
    // Already at the price: seen here, so there is no alert about it
    if (known) w = priced(w, known, utcDay()).want;
    else if (atTarget(w)) w.hit = utcDay();
    setSaving(true);
    const e = await onSave(w);
    if (e) { setError(e); setSaving(false); }
  };
  const got = now && known?.find(p => p.id === now.id) || known?.find(p => p.id === (only?.id ?? card.img));
  return (
    <Dialog title={card.n} onClose={onClose} footer={
      <div className="flex flex-wrap items-center justify-between gap-2">
        {onRemove ? <button type="button" onClick={onRemove} className={dangerBtn}><Trash2 className="w-4 h-4" aria-hidden /> Remove</button> : <button type="button" onClick={() => (start ? onClose() : setPicking(true))} className={neutralBtn}>{start ? "Cancel" : "Back"}</button>}
        <div className="flex gap-2">
          {onGot && <button type="button" onClick={() => got && onGot(got, now?.f)} disabled={!got} className={neutralBtn}><PackageCheck className="w-4 h-4" aria-hidden /> Got it</button>}
          <button type="button" onClick={() => void save()} disabled={saving} className={primaryBtn}>{saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} {was ? "Save" : "Add"}</button>
        </div>
      </div>
    }>
      <div className="space-y-5">
        <div className="flex gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cardImage(only?.id ?? now?.id ?? card.img, "normal")} alt="" className="w-28 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
          <div className="min-w-0 text-sm space-y-2" aria-live="polite">
            <p className="font-medium">{only ? `${only.sn}, ${only.s.toUpperCase()} #${only.cn}` : whichSays(which).replace(/^./, x => x.toUpperCase())}</p>
            {known === undefined ? <p className="flex items-center gap-2 text-paper-600 dark:text-paper-300"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Getting today&apos;s price…</p>
              : known === null ? <Problem>Scryfall didn&apos;t answer, so today&apos;s price isn&apos;t known. You can still save.</Problem>
              : now ? <p><span className="text-lg font-bold tabular-nums">{formatPrice(now.usd)}</span> today{!only && <span className="block text-paper-600 dark:text-paper-300">{now.sn} #{now.cn}{now.f && `, ${finishName(now.f)}`}</span>}{only && now.f && `, ${finishName(now.f)}`}</p>
              : <p>No price today{f ? ` in ${f === "foil" ? "foil" : "normal"}` : ""}.</p>}
            {was?.low && <p className="text-paper-600 dark:text-paper-300">Lowest since you added it: {formatPrice(was.low.usd)} on {longDate(was.low.on)}</p>}
            {now?.t && <a href={`https://www.tcgplayer.com/product/${now.t}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 py-1 font-medium text-sakura-700 dark:text-sakura-300 hover:underline underline-offset-2">See it on TCGplayer <ExternalLink className="w-3.5 h-3.5" aria-hidden /></a>}
          </div>
        </div>
        <div>
          <label className={labelCls} htmlFor="want-target">Tell me when it costs this or less ($)</label>
          <input id="want-target" inputMode="decimal" value={target} onChange={e => { setTarget(e.target.value); setError(null); }} placeholder="No alert" className={inputCls} />
          {now && <div className="mt-2 flex flex-wrap gap-2">{[10, 20, 30].map(p => <button key={p} type="button" onClick={() => setTarget((now.usd * (1 - p / 100)).toFixed(2))} className={neutralBtn}>{p}% less</button>)}</div>}
          {wish !== null && wish !== undefined && now && now.usd <= wish && <p className="mt-2 text-sm">It&apos;s at that price already. You&apos;d get an alert only if it goes up and comes back down.</p>}
          {nothing && <p className="mt-2 text-sm text-paper-600 dark:text-paper-300">An alert can only come once it has a price.</p>}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelCls} htmlFor="want-f">Finish</label>
            <select id="want-f" value={f ?? ""} onChange={e => setF((e.target.value || undefined) as Want["f"])} className={inputCls}><option value="">Either</option><option value="normal">Normal only</option><option value="foil">Foil only</option></select>
          </div>
          <div>
            <label className={labelCls} htmlFor="want-q">Copies</label>
            <input id="want-q" type="number" inputMode="numeric" min={1} max={99} value={q || ""} onChange={e => setQ(Math.max(0, Math.min(99, Math.floor(Number(e.target.value)) || 0)))} className={inputCls} />
          </div>
          <div className="col-span-2">
            <label className={labelCls} htmlFor="want-c">Condition</label>
            <select id="want-c" value={c ?? ""} onChange={e => setC((e.target.value || undefined) as Want["c"])} className={inputCls}><option value="">As set for orders</option>{WORST.map(g => <option key={g} value={g}>{g === "NM" ? "Near mint only" : `${GRADE_LABEL[g]} or better`}</option>)}</select>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!known?.length} onClick={() => setPrintings(true)} className={`${neutralBtn} min-h-11`}>Choose printings</button>
          <p className="basis-full text-sm text-paper-600 dark:text-paper-300">Pick the ones that will do, or rule out the ones you don&apos;t want.</p>
        </div>
        {error && <Problem>{error}</Problem>}
      </div>
    </Dialog>
  );
}
