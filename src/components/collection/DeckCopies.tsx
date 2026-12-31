"use client";

import Link from "next/link";
import React, { useMemo, useState } from "react";
import { Copy, FolderInput, Heart, ListChecks, ListPlus, Loader2, ShoppingCart } from "lucide-react";
import { newBinderId, type CollectionCard, type CollectionOp } from "@/lib/collection";
import { cardKey } from "@/lib/cardName";
import { collectionCall, formatPrice } from "@/lib/cardPrices";
import { deckBinder, findCopies, isBasic } from "@/lib/deckCopies";
import type { Deck, DeckCardEntry } from "@/lib/decks";
import { DECKS_FAILED, useInDecks } from "../brew/useInDecks";
import { neutralBtn, primaryBtn } from "../formStyles";
import { toPrinting, type ScryPrint } from "./PrintingPicker";
import { StoreNotice } from "./StoreNotice";
import { Dialog, Problem, plural, todayDate } from "./ui";
import { useCollection, type CollectionApi } from "./useCollection";

/** Whether the owner has a deck's cards: where they are, what is missing and what that costs. Can gather them into the deck. */
export function DeckCopies({ api, deck, decks, priceOf, onClose }: { api: CollectionApi; deck: Deck; /** The Deck Hub, for what the other decks hold */ decks: () => Promise<Deck[]>; priceOf: (c: DeckCardEntry) => number | null; onClose: () => void }) {
  const store = useCollection(api), { binders, change } = store, placed = useInDecks(decks, binders, deck.id);
  const [o, setO] = useState({ exact: false, otherDecks: false, basics: false, sideboard: false });
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  /** The list just made of what is missing */
  const [listed, setListed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cards = useMemo(() => (deck.cards ?? []).filter(c => (o.sideboard || c.board !== "sideboard") && (o.basics || !isBasic(c.name))), [deck, o]);
  // With cards from other decks allowed, all that counts is where each one is kept
  const from = o.otherDecks ? binders : placed.binders;
  const copies = useMemo(() => (from ? findCopies(cards.map(c => ({ name: c.name, qty: c.qty, id: c.printing, foil: c.foil })), from, deck.name, o).map((x, i) => ({ ...x, card: cards[i] })) : null), [from, cards, deck, o]);
  const sum = (n: (x: NonNullable<typeof copies>[number]) => number) => (copies ?? []).reduce((t, x) => t + n(x), 0);
  const all = sum(x => x.need.qty), missing = (copies ?? []).filter(x => x.missing), short = sum(x => x.missing), here = sum(x => x.here), movable = (copies ?? []).flatMap(x => x.picks);
  const moving = movable.reduce((n, p) => n + p.q, 0), cost = sum(x => x.missing * (priceOf(x.card) ?? 0)), unpriced = missing.some(x => priceOf(x.card) === null);
  const own = binders ? deckBinder(binders, deck.name) : undefined;

  const gather = () => {
    if (!binders) return;
    const id = own?.id ?? newBinderId(deck.name, binders.map(b => b.id));
    // One pick for each row, however many lines of the deck it fills
    const picks = [...movable.reduce((m, { from, key, q }) => { const k = `${from}/${key}`, had = m.get(k); return m.set(k, { from, key, q: q + (had?.q ?? 0) }); }, new Map<string, { from: string; key: string; q: number }>()).values()];
    setError(change([...(own ? [] : [{ op: "create" as const, id, name: deck.name, kind: "deck" as const }]), { op: "move", picks, to: id }], `Moved ${plural(moving, "card")} into ${deck.name}`));
  };
  const wish = async () => {
    if (!binders) return;
    setBusy(true); setError(null);
    try {
      const found: ScryPrint[] = [], ask = missing.map(x => (x.need.id ? { id: x.need.id } : { name: x.need.name }));
      for (let i = 0; i < ask.length; i += 75) found.push(...await collectionCall<ScryPrint>(ask.slice(i, i + 75)));
      const add = missing.flatMap((x): CollectionCard[] => {
        const c = found.find(f => (x.need.id ? f.id === x.need.id : cardKey(f.name) === cardKey(x.need.name)));
        if (!c) return [];
        const p = toPrinting(c);
        return [{ id: p.id, n: p.n, s: p.s, sn: p.sn, cn: p.cn, r: p.r, q: x.missing, a: todayDate(), f: x.need.foil ? (p.finishes.includes("foil") ? "foil" : "etched") : undefined }];
      });
      if (!add.length) return setError("Scryfall didn't know any of them.");
      const name = `${deck.name}: to buy`.slice(0, 80), same = binders.find(b => b.binder.toLowerCase() === name.toLowerCase()), id = same?.id ?? newBinderId(name, binders.map(b => b.id));
      // The list is made again each time, so asking twice doesn't double it
      const ops: CollectionOp[] = [...(same ? [{ op: "delete" as const, id, moveTo: null }] : []), { op: "create", id, name, kind: "list" }, { op: "add", to: id, cards: add }];
      const e = change(ops, `${plural(add.reduce((n, c) => n + c.q, 0), "card")} on the list ${name}`);
      setError(e); setListed(e ? null : id);
    } catch { setError("Scryfall didn't answer. Try again in a moment."); }
    finally { setBusy(false); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(missing.map(x => `${x.missing} ${x.need.name}`).join("\n")); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setError("This browser didn't allow copying."); } };

  return (
    <Dialog title="My copies" wide onClose={onClose}>
      {!copies ? (store.loadError ? <Problem>{store.loadError}</Problem> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Looking through your collection…</p>) : (
        <div className="space-y-5">
          <div>
            <p className="text-lg font-semibold">You have {all - short} of {plural(all, "card")}.</p>
            {short > 0 && <p>The {short} missing cost {formatPrice(cost)} today{unpriced ? ", not counting cards without a price" : ""}.</p>}
            {here > 0 && <p className="text-sm text-paper-600 dark:text-paper-300">{here} are already in this deck in your collection.</p>}
          </div>
          <div className="flex flex-wrap gap-x-6">
            {([["exact", "Only the printings in the list"], ["otherDecks", "Use cards from other decks"], ["basics", "Count basic lands"], ["sideboard", "Count the sideboard"]] as const).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 py-2 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={o[k]} onChange={e => setO(v => ({ ...v, [k]: e.target.checked }))} /> {label}</label>
            ))}
          </div>
          {moving > 0 && (
            <div>
              <div className="flex flex-wrap gap-2">
                <Link href={`/collection/pull?deck=${encodeURIComponent(deck.id)}`} className={primaryBtn}><ListChecks className="w-4 h-4" aria-hidden /> Pull list</Link>
                <button type="button" onClick={gather} className={neutralBtn}><FolderInput className="w-4 h-4" aria-hidden /> Move {plural(moving, "card")} into this deck</button>
              </div>
              <p className="mt-1.5 text-sm text-paper-600 dark:text-paper-300">The pull list goes binder by binder, to tick off as you take them out. Moving takes them all at once from {[...new Set(movable.map(p => p.binder))].slice(0, 4).join(", ")}{new Set(movable.map(p => p.binder)).size > 4 ? " and others" : ""}. Take apart on the deck&apos;s page puts them back in your binders.</p>
            </div>
          )}
          {placed.failed && !o.otherDecks && <Problem>{DECKS_FAILED}</Problem>}
          {error && <Problem>{error}</Problem>}
          <StoreNotice store={store} />
          {listed && !store.saving && !store.notice?.bad && <p><Link href={`/collection/wants?list=${encodeURIComponent(listed)}`} className={primaryBtn}><Heart className="w-4 h-4" aria-hidden /> Watch their prices on the want list</Link></p>}
          {missing.length > 0 && (
            <section>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h3 className="font-semibold">Missing</h3>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/collection/order?deck=${encodeURIComponent(deck.id)}`} className={primaryBtn}><ShoppingCart className="w-4 h-4" aria-hidden /> Order them</Link>
                  <button type="button" onClick={() => void copy()} className={neutralBtn}><Copy className="w-4 h-4" aria-hidden /> {copied ? "Copied" : "Copy"}</button>
                  <button type="button" disabled={busy} onClick={() => void wish()} className={neutralBtn}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <ListPlus className="w-4 h-4" aria-hidden />} Save as a list</button>
                </div>
              </div>
              <ul className="divide-y divide-paper-100 dark:divide-paper-800">
                {[...missing].sort((a, b) => (priceOf(b.card) ?? 0) * b.missing - (priceOf(a.card) ?? 0) * a.missing).map(x => (
                  <li key={`${x.card.board}|${x.need.name}`} className="flex justify-between gap-3 py-2"><span className="min-w-0 truncate">{x.missing} {x.need.name}</span><span className="shrink-0 tabular-nums">{priceOf(x.card) !== null ? formatPrice(priceOf(x.card)! * x.missing) : "No price"}</span></li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Dialog>
  );
}
