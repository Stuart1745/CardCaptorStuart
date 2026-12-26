"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Loader2, Share2 } from "lucide-react";
import { countOf, isList, type CollectionBinder } from "@/lib/collection";
import type { TradeShare } from "@/lib/tradeBinder";
import { dangerBtn, inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { Dialog, Problem, plural } from "./ui";

export interface ShareApi { load(): Promise<TradeShare | null>; save(s: Omit<TradeShare, "id">): Promise<TradeShare>; stop(): Promise<void> }

/** Share a trade binder by link: pick the binders, then hand out the link or its code. */
export function ShareTrades({ api, binders, share, onChange }: { api: ShareApi; binders: CollectionBinder[]; share: TradeShare | null; onChange: (s: TradeShare | null) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={neutralBtn}><Share2 className="w-4 h-4" aria-hidden /> {share ? "Your trade binder is shared" : "Share a trade binder"}</button>
      {open && <ShareDialog api={api} binders={binders} share={share} onChange={onChange} onClose={() => setOpen(false)} />}
    </>
  );
}

function ShareDialog({ api, binders, share, onChange, onClose }: { api: ShareApi; binders: CollectionBinder[]; share: TradeShare | null; onChange: (s: TradeShare | null) => void; onClose: () => void }) {
  const own = binders.filter(b => !isList(b)).sort((a, b) => Number(a.kind === "deck") - Number(b.kind === "deck") || a.binder.localeCompare(b.binder));
  const [editing, setEditing] = useState(!share), [stopping, setStopping] = useState(false), [busy, setBusy] = useState(false), [copied, setCopied] = useState(false), [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState(share?.title ?? "For trade"), [note, setNote] = useState(share?.note ?? ""), [prices, setPrices] = useState(share?.prices ?? true);
  // To begin with: a binder that says it is for trades
  const [picked, setPicked] = useState<string[]>(share ? share.binders.filter(i => own.some(b => b.id === i)) : own.filter(b => /\btrad(e|es|ing)\b/i.test(b.binder)).map(b => b.id));
  const url = share ? `${window.location.origin}/trades/${share.id}` : "";
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 2000); return () => clearTimeout(t); }, [copied]);
  const run = async (what: () => Promise<void>) => { setBusy(true); setError(null); try { await what(); } catch (e) { setError(e instanceof Error ? e.message : "That didn't work."); } finally { setBusy(false); } };
  const names = (share?.binders ?? []).flatMap(i => own.find(b => b.id === i)?.binder ?? []);

  if (share && !editing) return (
    <Dialog title="Your trade binder" onClose={onClose}>
      <p>Anyone with this link can see the cards in {new Intl.ListFormat("en-US").format(names) || "no binders: the ones you shared are gone"}{share.prices ? ", with market prices" : ", without prices"}. They can&apos;t see what you paid or anything else you own.</p>
      <div className="flex flex-wrap items-center gap-2 mt-4">
        <button type="button" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => setError(`Copy it from here: ${url}`))} className={primaryBtn}>{copied ? <Check className="w-4 h-4" aria-hidden /> : <Copy className="w-4 h-4" aria-hidden />} <span aria-live="polite">{copied ? "Copied" : "Copy the link"}</span></button>
        <Link href={`/trades/${share.id}`} className={quietBtn}>See it</Link>
        <button type="button" onClick={() => setEditing(true)} className={quietBtn}>Change</button>
        <button type="button" onClick={() => setStopping(true)} className={dangerBtn}>Stop sharing</button>
      </div>
      {stopping && <div className="mt-4 p-4 rounded-xl bg-paper-100 dark:bg-paper-800"><p>The link will stop working for everyone who has it. Sharing again makes a new one.</p>
        <div className="flex gap-2 mt-3"><button type="button" disabled={busy} onClick={() => void run(async () => { await api.stop(); onChange(null); onClose(); })} className={primaryBtn}>Stop sharing</button><button type="button" onClick={() => setStopping(false)} className={quietBtn}>Keep it</button></div></div>}
      {error && <div className="mt-3"><Problem>{error}</Problem></div>}
      <div className="mt-5 mx-auto w-fit bg-white p-4 rounded-xl border border-paper-200"><QRCodeSVG value={url} size={200} level="M" title="QR code for your trade binder" /></div>
    </Dialog>
  );
  return (
    <Dialog title={share ? "Change your trade binder" : "Share a trade binder"} onClose={onClose}>
      <form className="space-y-5" onSubmit={e => { e.preventDefault(); void run(async () => { onChange(await api.save({ title, note, prices, binders: picked })); setEditing(false); }); }}>
        <p className="text-sm text-paper-600 dark:text-paper-300">Friends open the link, pick what they want and send you the list. It shows what is in these binders at the time, but never what you paid.</p>
        <fieldset>
          <legend className={labelCls}>Binders to share</legend>
          <div className="max-h-64 overflow-y-auto rounded-lg border border-paper-200 dark:border-paper-700 divide-y divide-paper-100 dark:divide-paper-800">
            {own.map(b => <label key={b.id} className="flex items-center gap-3 px-3 py-2.5 cursor-pointer"><input type="checkbox" className="w-5 h-5 shrink-0" checked={picked.includes(b.id)} onChange={() => setPicked(l => (l.includes(b.id) ? l.filter(i => i !== b.id) : [...l, b.id]))} /><span className="min-w-0 flex-1 break-words">{b.binder}{b.kind === "deck" && <span className="text-paper-600 dark:text-paper-300"> (deck)</span>}</span><span className="shrink-0 text-sm tabular-nums text-paper-600 dark:text-paper-300">{plural(countOf(b.cards), "card")}</span></label>)}
          </div>
        </fieldset>
        <div><label className={labelCls} htmlFor="share-title">Name of the page</label><input id="share-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={80} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="share-note">Note to friends (optional)</label><textarea id="share-note" rows={3} value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder="What you're looking for, or how you like to trade" className={inputCls} /></div>
        <label className="flex items-center gap-3 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={prices} onChange={e => setPrices(e.target.checked)} /> Show market prices</label>
        {error && <Problem>{error}</Problem>}
        <button type="submit" disabled={busy || !picked.length || !title.trim()} className={primaryBtn}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} {share ? "Save" : "Share it"}</button>
      </form>
    </Dialog>
  );
}
