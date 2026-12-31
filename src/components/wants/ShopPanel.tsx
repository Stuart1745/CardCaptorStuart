"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Loader2, Search, Store } from "lucide-react";
import { hostOf, type Shop } from "@/lib/storeStock";
import { dangerBtn, inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { Dialog, Problem } from "../collection/ui";
import type { ShopApi } from "./useWantsApi";

/** The local store, where Order cards looks first */
export function ShopPanel({ api, shop, onShop, wants }: { api: ShopApi; shop: Shop | null; onShop: (s: Shop | null) => void; /** Cards on the want list */ wants: number }) {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label="Your local store" className="mb-6 p-4 rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Store className={`w-5 h-5 shrink-0 ${shop ? "text-sakura-700 dark:text-sakura-300" : "text-paper-500 dark:text-paper-400"}`} aria-hidden />
        <div className="flex-1 min-w-0 basis-60">
          <h2 className="font-semibold">{shop ? shop.name : "Your local store"}</h2>
          <p className="text-sm text-paper-600 dark:text-paper-300">{shop ? "See which of these cards it has online right now." : "Add it to see what it has, and to look there first when you order."}</p>
        </div>
        {shop ? (
          <div className="flex gap-1">
            {wants > 0 && <Link href="/collection/order?wants&search" className={neutralBtn}><Search className="w-4 h-4" aria-hidden /> Search its shelf</Link>}
            <button type="button" onClick={() => setOpen(true)} className={quietBtn}>Change</button>
          </div>
        ) : <button type="button" onClick={() => setOpen(true)} className={neutralBtn}>Set it up</button>}
      </div>
      {open && <ShopDialog api={api} was={shop} onDone={s => { onShop(s); setOpen(false); }} onClose={() => setOpen(false)} />}
    </section>
  );
}

export function ShopDialog({ api, was, onDone, onClose }: { api: ShopApi; was: Shop | null; onDone: (s: Shop | null) => void; onClose: () => void }) {
  const [name, setName] = useState(was?.name ?? ""), [address, setAddress] = useState(was?.domain ?? "");
  const [saving, setSaving] = useState(false), [error, setError] = useState<string | null>(null);
  const put = async (s: Shop | null) => {
    setSaving(true); setError(null);
    try { await api.save(s); onDone(s); } catch { setError("That couldn't be saved. Check your connection and try again."); setSaving(false); }
  };
  const save = () => {
    const domain = hostOf(address);
    if (!name.trim()) return setError("Type the store's name.");
    if (!domain) return setError("Type the address of its online store, like www.example.com.");
    void put({ name: name.trim().slice(0, 60), domain });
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
        {error && <Problem>{error}</Problem>}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
