"use client";

import Link from "next/link";
import React, { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { apartPiles } from "@/lib/deckApart";
import { countOf, isList, type CollectionOp } from "@/lib/collection";
import { deckBinder } from "@/lib/deckCopies";
import { isPile, putAwayOps } from "@/lib/putAway";
import { track } from "@/lib/usage";
import { neutralBtn, primaryBtn } from "../formStyles";
import { BinderField } from "./BinderPicker";
import { knownRules, useSets } from "./putAwayApi";
import { Dialog, Problem, plural } from "./ui";
import { useCollection, type CollectionApi } from "./useCollection";

const SETS = ":sets", PILE = ":pile";
/** Take a deck apart: its cards go back to binders and are free for other decks. The deck itself stays on the hub, marked. */
export function TakeApart({ api, name, onMark, onClose }: { api: CollectionApi; name: string; onMark: () => Promise<void>; onClose: () => void }) {
  const store = useCollection(api), { binders, change } = store, sets = useSets();
  const [to, setTo] = useState(SETS), [step, setStep] = useState<"ask" | "busy" | "done">("ask"), [error, setError] = useState<string | null>(null), [moved, setMoved] = useState(0);
  const own = binders ? deckBinder(binders, name) : undefined, n = own ? countOf(own.cards) : 0;
  const piles = useMemo(() => (own && binders && sets ? apartPiles(own, binders, to === SETS ? { sets, rules: knownRules() } : to === PILE ? "pile" : { id: to }) : []), [own, binders, sets, to]);
  const take = async () => {
    setStep("busy"); setError(null);
    // The mark first: with the cards moved and no mark, the deck would look whole
    try { await onMark(); } catch { setError("That was refused, and nothing was changed. Make sure you're signed in with your own account."); return setStep("ask"); }
    if (own) {
      const moves = putAwayOps(piles, binders!), last = moves.findLast(o => o.op === "move"), other = binders!.find(b => b !== own && !isList(b))?.id;
      // It is empty by then. If a card came in meanwhile, it goes along with the others.
      const ops: CollectionOp[] = [...moves, { op: "delete", id: own.id, moveTo: last?.op === "move" ? last.to : other ?? null }];
      const e = change(ops, `${plural(n, "card")} from ${name} back in the binders`, false);
      if (e) { setError(`The deck is marked as taken apart, but its cards weren't moved. ${e}`); return setStep("ask"); }
    }
    track("deck", { did: "taken apart", cards: n, to: to.startsWith(":") ? to.slice(1) : "binder" });
    setMoved(n); setStep("done");
  };
  const bad = store.notice?.bad ? store.notice.text : null;
  if (step === "done") return (
    <Dialog title="Taken apart" onClose={onClose} footer={<div className="flex justify-end"><button type="button" onClick={onClose} disabled={store.saving} className={primaryBtn}>Done</button></div>}>
      {store.saving ? <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Moving the cards…</p>
        : bad ? <Problem>The deck is marked as taken apart, but its cards weren&apos;t moved. {bad}</Problem>
        : <p>{moved ? `${plural(moved, "card")} from ${name} ${moved === 1 ? "is" : "are"} free for other decks. ` : `${name} is marked as taken apart, and its cards are free for other decks. `}It stays on your Deck Hub, and you can put it back together from its page.{moved > 0 && to === PILE && <> Sort them under <Link href="/collection/put-away" className="font-semibold underline underline-offset-2">Put away</Link>.</>}</p>}
    </Dialog>
  );
  return (
    <Dialog title={`Take ${name} apart?`} onClose={onClose} footer={<div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={onClose} className={neutralBtn}>Leave it together</button><button type="button" disabled={step === "busy" || !binders || (!!own && !sets)} onClick={() => void take()} className={primaryBtn}>{step === "busy" && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Take it apart</button></div>}>
      {!binders ? (store.loadError ? <Problem>{store.loadError}</Problem> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Looking for its cards…</p>) : (
        <div className="space-y-4">
          <p>The deck stays on your Deck Hub with its list, marked as taken apart. {n ? `Its ${plural(n, "card")} go back to your binders and are free for other decks.` : "Its cards are in your binders already, so nothing moves. They become free for other decks."}</p>
          {n > 0 && (
            <>
              <BinderField label="Put its cards" title="Where its cards go" binders={binders.filter(b => b !== own && !isList(b) && b.kind !== "deck")} value={to} onPick={setTo} extra={[{ value: SETS, label: "Each in its set's binder" }, { value: PILE, label: "In Unsorted, to put away later" }]} />
              {to === SETS && (sets ? <ul className="text-sm divide-y divide-paper-100 dark:divide-paper-800">{piles.map(p => <li key={p.to.name} className="flex justify-between gap-3 py-1.5"><span className="min-w-0 truncate">{p.to.name}{!p.to.id && " (new)"}</span><span className="shrink-0 tabular-nums">{countOf(p.cards)}</span></li>)}</ul> : <p role="status" className="text-sm">Working out where they go…</p>)}
              {to === SETS && piles.some(p => isPile({ kind: "binder", binder: p.to.name })) && <p className="text-sm text-paper-600 dark:text-paper-300">Cards from sets without a binder go in Unsorted.</p>}
            </>
          )}
          {error && <Problem>{error}</Problem>}
        </div>
      )}
    </Dialog>
  );
}
