"use client";

import React, { useState } from "react";
import { Loader2, RefreshCw, Store } from "lucide-react";
import { hostOf, type Shop } from "@/lib/storeStock";
import { dangerBtn, inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { Dialog, Problem, plural } from "../collection/ui";
import type { ShopApi } from "./useWantsApi";

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });

/** The local store whose online shelf is watched for wanted cards. `checked`: when it was last looked at. */
export function ShopPanel({ api, shop, onShop, inStock, checked, onChecked }: {
  api: ShopApi; shop: Shop | null; onShop: (s: Shop | null) => void; inStock: number; checked: string; onChecked: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const look = async () => {
    setBusy(true); setError(null); setSaid(null);
    try {
      const r = await api.look();
      await onChecked();
      setSaid(`Looked for ${plural(r.looked, "card")}${r.left ? `. The other ${r.left} will be looked for later today` : ""}.`);
    } catch (e) { setError(e instanceof Error ? e.message : "The store couldn't be checked. Try again later."); }
    setBusy(false);
  };
  return (
    <section aria-label="Your local store" className="mb-6 p-4 rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Store className={`w-5 h-5 shrink-0 ${shop ? "text-sakura-700 dark:text-sakura-300" : "text-paper-500 dark:text-paper-400"}`} aria-hidden />
        <div className="flex-1 min-w-0 basis-60" aria-live="polite">
          <h2 className="font-semibold">{shop ? shop.name : "Your local store"}</h2>
          <p className="text-sm text-paper-600 dark:text-paper-300">
            {said ?? (!shop ? "Add it to look for cards there first when you order."
              : checked ? `${inStock ? plural(inStock, "wanted card") : "None of your cards"} in stock online. Last checked ${when(checked)}.`
              : "Order cards looks here first. Alerts for cards that come in need the store's permission.")}
          </p>
        </div>
        {shop ? (
          <div className="flex gap-1">
            <button type="button" onClick={() => void look()} disabled={busy} className={neutralBtn}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <RefreshCw className="w-4 h-4" aria-hidden />} {busy ? "Checking…" : "Check now"}</button>
            <button type="button" onClick={() => setOpen(true)} disabled={busy} className={quietBtn}>Change</button>
          </div>
        ) : <button type="button" onClick={() => setOpen(true)} className={neutralBtn}>Set it up</button>}
      </div>
      {error && <div className="mt-3"><Problem>{error}</Problem></div>}
      {open && <ShopDialog api={api} was={shop} onDone={s => { onShop(s); setOpen(false); setSaid(null); setError(null); }} onClose={() => setOpen(false)} />}
    </section>
  );
}

export function ShopDialog({ api, was, onDone, onClose }: { api: ShopApi; was: Shop | null; onDone: (s: Shop | null) => void; onClose: () => void }) {
  const [name, setName] = useState(was?.name ?? ""), [address, setAddress] = useState(was?.domain ?? ""), [tell, setTell] = useState<Shop["when"]>(was?.when ?? "any");
  const [saving, setSaving] = useState(false), [error, setError] = useState<string | null>(null);
  const put = async (s: Shop | null) => {
    setSaving(true); setError(null);
    try { await api.save(s); onDone(s); } catch { setError("That couldn't be saved. Check your connection and try again."); setSaving(false); }
  };
  const save = () => {
    const domain = hostOf(address);
    if (!name.trim()) return setError("Type the store's name.");
    if (!domain) return setError("Type the address of its online store, like www.example.com.");
    void put({ name: name.trim().slice(0, 60), domain, when: tell });
  };
  return (
    <Dialog title="Your local store" onClose={onClose} footer={
      <div className="flex flex-wrap items-center justify-between gap-2">
        {was ? <button type="button" onClick={() => void put(null)} disabled={saving} className={dangerBtn}>Remove it</button> : <button type="button" onClick={onClose} className={neutralBtn}>Cancel</button>}
        <button type="button" onClick={save} disabled={saving} className={primaryBtn}>{saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Save</button>
      </div>
    }>
      <form className="space-y-5" onSubmit={e => { e.preventDefault(); save(); }}>
        <div><label className={labelCls} htmlFor="shop-name">Name</label><input id="shop-name" value={name} onChange={e => { setName(e.target.value); setError(null); }} autoComplete="off" className={inputCls} /></div>
        <div>
          <label className={labelCls} htmlFor="shop-address">Online store address</label>
          <input id="shop-address" inputMode="url" value={address} onChange={e => { setAddress(e.target.value); setError(null); }} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="www.example.com" className={inputCls} />
          <p className="mt-2 text-sm text-paper-600 dark:text-paper-300">Works with stores that run on Shopify, as many game stores do.</p>
        </div>
        <fieldset>
          <legend className={labelCls}>Once it can be watched, tell me when a card I want is there</legend>
          {([["any", "At any price"], ["price", "Only at my price or less (cards without a price: any)"]] as const).map(([v, text]) => (
            <label key={v} className="flex items-center gap-3 min-h-11 cursor-pointer"><input type="radio" name="shop-when" checked={tell === v} onChange={() => setTell(v)} className="w-5 h-5 shrink-0 accent-sakura-600" /> {text}</label>
          ))}
        </fieldset>
        {error && <Problem>{error}</Problem>}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
