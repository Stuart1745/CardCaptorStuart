"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { identityOf, inIdentity, stockOf, brewCard, type Brew, type BrewCard, type Shelf } from "@/lib/brew";
import { cardKey } from "@/lib/cardName";
import { isCommanderDeck } from "@/lib/decks";
import { formatPrice } from "@/lib/cardPrices";
import { Dialog, Problem, plural } from "../collection/ui";
import { neutralBtn, primaryBtn } from "../formStyles";
import { cardsByName, knownCard, priceOf } from "./cardsByName";
import { Cost, Mine, frontOf, soft } from "./parts";

/** Go through some cards and add the ones that are wanted. What the deck has, and what its commander can't have, is left out and said. */
export function PickCards({ title, about, names, cards: given, deck, shelf, onAdd, onClose, extra }: {
  title: string; about?: string; /** Cards to look up, or the cards themselves */ names?: { name: string; qty: number }[]; cards?: BrewCard[];
  deck: Pick<Brew, "cards" | "format">; shelf: Shelf | null; onAdd: (cards: BrewCard[]) => void; onClose: () => void; extra?: React.ReactNode;
}) {
  const [cards, setCards] = useState<BrewCard[] | null>(given ?? null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0), [off, setOff] = useState<ReadonlySet<string>>(new Set()), [only, setOnly] = useState(false);
  useEffect(() => {
    const list = names ?? given!.map(c => ({ name: c.name, qty: c.qty })), stop = new AbortController();
    // For cards that came complete this only finds what they cost
    cardsByName(list.map(n => n.name), stop.signal).then(m => {
      if (!stop.signal.aborted) setCards(given ? [...given] : list.flatMap(n => { const c = m.get(cardKey(n.name)); return c ? [brewCard(c, { qty: n.qty, copy: stockOf(shelf, c.name)?.copy })] : []; }));
    }, () => { if (!stop.signal.aborted && !given) setFailed(true); });
    return () => stop.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the cards don't change while this is open
  }, [tries]);
  const ci = identityOf(deck.cards), one = isCommanderDeck(deck), there = useMemo(() => new Set(deck.cards.filter(c => c.board !== "sideboard").map(c => cardKey(c.name))), [deck.cards]);
  const fits = (cards ?? []).filter(c => !one || inIdentity(c.ci, ci)), open = fits.filter(c => !there.has(cardKey(c.name))), wrong = (cards?.length ?? 0) - fits.length, had = fits.length - open.length;
  const shown = only ? open.filter(c => stockOf(shelf, c.name)?.free) : open, picked = shown.filter(c => !off.has(cardKey(c.name)));
  const cost = picked.reduce((n, c) => n + (stockOf(shelf, c.name)?.free ? 0 : (priceOf(knownCard(c.name)) ?? 0) * c.qty), 0);
  return (
    <Dialog title={title} wide onClose={onClose} footer={<div className="flex flex-wrap items-center justify-end gap-3">{cost > 0 && <span className="mr-auto text-sm tabular-nums">About {formatPrice(cost)} to buy</span>}{extra}<button type="button" disabled={!picked.length} onClick={() => onAdd(picked)} className={primaryBtn}>Add {plural(picked.reduce((n, c) => n + c.qty, 0), "card")}</button></div>}>
      {failed ? <p className="flex flex-wrap items-center gap-3">Scryfall didn&apos;t answer. <button type="button" onClick={() => { setFailed(false); setTries(n => n + 1); }} className={neutralBtn}>Try again</button></p>
        : !cards ? <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Looking up the cards…</p>
        : (
          <>
            {about && <p className="mb-3 max-w-prose">{about}</p>}
            {(had > 0 || wrong > 0) && <p className={`mb-3 text-sm ${soft}`}>{[had > 0 && `${plural(had, "card")} in the deck already`, wrong > 0 && `${plural(wrong, "card")} outside your commander's colors`].filter(Boolean).join(", ")}: left out.</p>}
            {!cards.length && <Problem>None of those are cards Scryfall knows.</Problem>}
            {open.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-6 mb-1">
                <label className="flex items-center gap-2 py-2 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={only} onChange={e => setOnly(e.target.checked)} /> Only cards I have</label>
                <button type="button" onClick={() => setOff(picked.length ? new Set(shown.map(c => cardKey(c.name))) : new Set())} className={neutralBtn}>{picked.length ? "Pick none" : "Pick all"}</button>
              </div>
            )}
            {open.length > 0 && !shown.length && <p className={soft}>You don&apos;t have any of them free.</p>}
            <ul className="divide-y divide-paper-100 dark:divide-paper-800">
              {shown.map(c => { const k = cardKey(c.name); return (
                <li key={k}>
                  <label className="flex items-center gap-3 min-h-11 py-1.5 cursor-pointer">
                    <input type="checkbox" className="w-5 h-5 shrink-0" checked={!off.has(k)} onChange={() => setOff(s => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; })} />
                    <span className="flex-1 min-w-0">{c.qty > 1 && `${c.qty} `}{frontOf(c.name)} <Cost text={c.cost} /></span>
                    <span className={`shrink-0 text-sm tabular-nums ${soft}`}><Mine shelf={shelf} name={c.name} price={priceOf(knownCard(c.name))} /></span>
                  </label>
                </li>
              ); })}
            </ul>
          </>
        )}
    </Dialog>
  );
}
