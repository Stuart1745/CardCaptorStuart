"use client";

import React, { useEffect, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { pictureOf, stockOf, type Shelf } from "@/lib/brew";
import { cardKey } from "@/lib/cardName";
import { facesOf, picturesOf, type Card } from "@/lib/cardSearch";
import { Symbols } from "../cards/Symbols";
import { Dialog } from "../collection/ui";
import { neutralBtn, primaryBtn } from "../formStyles";
import { cardsByName, knownCard, priceOf } from "./cardsByName";
import { Built, Mine, and, good, soft } from "./parts";

/** What a card says, before it goes in the deck */
export function CardLook({ name, card: given, shelf, inDeck, onAdd, onMaybe, onClose }: { name: string; card?: Card; shelf: Shelf | null; inDeck: boolean; onAdd: () => void; onMaybe: () => void; onClose: () => void }) {
  const [card, setCard] = useState<Card | undefined>(() => given ?? knownCard(name)), [failed, setFailed] = useState(false), s = stockOf(shelf, name);
  useEffect(() => { if (card) return; const stop = new AbortController(); cardsByName([name], stop.signal).then(m => { if (!stop.signal.aborted) { const c = m.get(cardKey(name)); setCard(c); setFailed(!c); } }, () => { if (!stop.signal.aborted) setFailed(true); }); return () => stop.abort(); }, [card, name]);
  return (
    <Dialog title={name} onClose={onClose} footer={<div className="flex flex-wrap justify-end gap-2">{inDeck ? <span className={`py-2 font-medium ${good}`}>In the deck</span> : <><button type="button" onClick={onMaybe} className={neutralBtn}>To the maybeboard</button><button type="button" onClick={onAdd} className={primaryBtn}>Add to the deck</button></>}</div>}>
      {!card ? (failed ? <p>Scryfall didn&apos;t answer. Try again in a moment.</p> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Looking it up…</p>) : (
        <div className="grid sm:grid-cols-[13rem_minmax(0,1fr)] gap-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={picturesOf(card)[0] ?? pictureOf(card.id, "large")} alt="" className="w-52 max-w-full mx-auto aspect-[488/680] rounded-[4.5%/3.2%]" />
          <div className="space-y-3 text-sm min-w-0">
            {facesOf(card).map(f => (
              <div key={f.name}>
                <p className="font-semibold">{f.name} <Symbols text={f.mana_cost ?? ""} /></p>
                <p className={soft}>{f.type_line ?? card.type_line}{f.power !== undefined && `, ${f.power}/${f.toughness}`}{f.loyalty && `, loyalty ${f.loyalty}`}</p>
                {f.oracle_text?.split("\n").map((t, i) => <p key={i} className="mt-1.5"><Symbols text={t} /></p>)}
              </div>
            ))}
            <p className="tabular-nums"><Mine shelf={shelf} name={card.name} />{!s?.free && priceOf(card) !== undefined && <span> From ${priceOf(card)!.toFixed(2)}</span>}</p>
            {!s?.free && s && s.decks.length > 0 && <p><Built>Yours is in {and(s.decks)}, so it isn&apos;t free.</Built></p>}
            <a href={`/cards/${card.id}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2">Rulings and printings <ExternalLink className="w-3.5 h-3.5" aria-hidden /></a>
          </div>
        </div>
      )}
    </Dialog>
  );
}
