"use client";

import React, { useState } from "react";
import { ExternalLink, Heart, Loader2, Minus, PackagePlus, Plus, Trash2 } from "lucide-react";
import type { BrewCard, Have, Package } from "@/lib/brew";
import { formatPrice } from "@/lib/cardPrices";
import { isCommanderDeck, type Board } from "@/lib/decks";
import { PrintingPicker } from "../collection/PrintingPicker";
import { Dialog, plural } from "../collection/ui";
import { dangerBtn, inputCls, labelCls, neutralBtn } from "../formStyles";
import { Built, Choices, and, frontOf, good } from "./parts";

/** One card of the deck: how many, where, what for, which printing, and whether the owner has it */
export function CardDialog({ card, format, have, price, categories, packages, canPair, wanted, onChange, onLead, onRemove, onPack, onWant, onClose }: {
  card: BrewCard; format: string; have?: Have; price?: number; categories: string[]; packages: Package[]; /** Another card leads already */ canPair: boolean; wanted: boolean;
  onChange: (patch: Partial<BrewCard>, said: string) => void; onLead: (together: boolean) => void; onRemove: () => void; onPack: (id: string) => void; onWant: () => Promise<string | null>; onClose: () => void;
}) {
  const [picking, setPicking] = useState(false), [tag, setTag] = useState(card.tags?.[0] ?? ""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const one = isCommanderDeck({ format }), name = frontOf(card.name), leads = card.board === "commander";
  const boards: [Board, string][] = [["main", "Deck"], ["sideboard", one ? "Maybeboard" : "Sideboard"]];
  const saveTag = () => { const t = tag.trim().slice(0, 40); if (t !== (card.tags?.[0] ?? "")) onChange({ tags: t ? [t, ...(card.tags ?? []).slice(1).filter(x => x !== t)] : [] }, `${name} moved`); };
  if (picking) return <Dialog title={`Printings of ${name}`} wide onClose={() => setPicking(false)}><PrintingPicker start={card.name} onPick={p => { onChange({ printing: p.id, set: p.s, cn: p.cn, foil: p.finishes.includes("nonfoil") ? undefined : true }, `Printing of ${name} changed`); setPicking(false); }} /></Dialog>;
  return (
    <Dialog title={card.name} onClose={() => { saveTag(); onClose(); }} footer={<div className="flex flex-wrap items-center justify-between gap-2"><button type="button" onClick={onRemove} className={dangerBtn}><Trash2 className="w-4 h-4" aria-hidden /> Take it out</button><a href={`/cards/${card.printing}`} target="_blank" rel="noopener" className={neutralBtn}>Rulings and more <ExternalLink className="w-4 h-4" aria-hidden /></a></div>}>
      <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] sm:grid-cols-[12rem_minmax(0,1fr)] gap-4">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={card.image} alt="" className="w-full aspect-[488/680] rounded-[4.5%/3.2%] bg-paper-200 dark:bg-paper-800" />
          <button type="button" onClick={() => setPicking(true)} className={`${neutralBtn} w-full mt-2`}>Printing</button>
        </div>
        <div className="space-y-4 min-w-0">
          <div className="text-sm">
            {!have ? null : have.missing <= 0 ? <p className={`font-semibold ${good}`}>{have.at.length ? `You have it, in ${and(have.at.map(a => a.binder))}` : "A basic land, so you have it"}</p>
              : <>
                  <p className="font-semibold">{have.have ? `You have ${have.have} of ${card.qty}` : have.decks.length ? "Not free" : "You don't have it"}{price !== undefined && `, ${formatPrice(price)} to buy`}</p>
                  {have.decks.length > 0 && <p className="mt-0.5"><Built>Yours is in {and(have.decks.map(d => d.binder))}. Take that deck apart to use it here.</Built></p>}
                  {wanted ? <p className={`mt-1 font-medium ${good}`}>On your want list</p> : <button type="button" disabled={busy} onClick={async () => { setBusy(true); setError(await onWant()); setBusy(false); }} className={`${neutralBtn} mt-2`}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Heart className="w-4 h-4" aria-hidden />} Add to my want list</button>}
                  {error && <p role="alert" className="mt-1 text-red-700 dark:text-red-300">{error}</p>}
                </>}
          </div>
          {!leads && (
            <>
              <div>
                <span className={labelCls}>Copies</span>
                <div className="flex items-center gap-1">
                  <button type="button" aria-label="One less" disabled={card.qty <= 1} onClick={() => onChange({ qty: card.qty - 1 }, `One less ${name}`)} className={`${neutralBtn} w-11 h-11 !px-0`}><Minus className="w-4 h-4" aria-hidden /></button>
                  <output aria-live="polite" className="w-10 text-center text-lg font-semibold tabular-nums">{card.qty}</output>
                  <button type="button" aria-label="One more" disabled={card.qty >= 99} onClick={() => onChange({ qty: card.qty + 1 }, `One more ${name}`)} className={`${neutralBtn} w-11 h-11 !px-0`}><Plus className="w-4 h-4" aria-hidden /></button>
                </div>
              </div>
              <Choices label="Where it is" className="flex w-full" options={boards} value={card.board} onPick={board => { if (board !== card.board) onChange({ board }, `${name} moved`); }} />
            </>
          )}
          {one && (leads ? <button type="button" onClick={() => onChange({ board: "main" }, `${name} moved into the deck`)} className={neutralBtn}>Not the commander</button>
            : /Legendary|Background|Vehicle|Spacecraft/.test(card.type) && <div className="flex flex-wrap gap-2"><button type="button" onClick={() => onLead(false)} className={neutralBtn}>Make it the commander</button>{canPair && <button type="button" onClick={() => onLead(true)} className={neutralBtn}>Lead together</button>}</div>)}
        </div>
        <div className="col-span-2 grid sm:grid-cols-2 gap-4">
          {!leads && <div><label className={labelCls} htmlFor="cd-tag">Category</label><input id="cd-tag" list="cd-tags" value={tag} maxLength={40} onChange={e => setTag(e.target.value)} onBlur={saveTag} placeholder="Ramp" className={inputCls} /><datalist id="cd-tags">{categories.map(c => <option key={c} value={c} />)}</datalist></div>}
          <div><label className={labelCls} htmlFor="cd-pack"><PackagePlus className="inline w-4 h-4 mr-1" aria-hidden />Put it in a package</label><select id="cd-pack" value="" onChange={e => { if (e.target.value) onPack(e.target.value); }} className={inputCls}><option value="">Pick one</option><option value="new">A new package…</option>{packages.map(p => <option key={p.id} value={p.id}>{p.name} ({plural(p.cards.length, "card")})</option>)}</select></div>
          <label className="flex items-center gap-2 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={!!card.key} onChange={e => onChange({ key: e.target.checked || undefined }, `${name} changed`)} /> A key card of the deck</label>
          <label className="flex items-center gap-2 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={!!card.foil} onChange={e => onChange({ foil: e.target.checked || undefined }, `${name} changed`)} /> Foil</label>
        </div>
      </div>
    </Dialog>
  );
}
