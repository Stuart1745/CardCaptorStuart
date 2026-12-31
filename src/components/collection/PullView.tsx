"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CircleCheck, FolderInput, Loader2, ShoppingCart } from "lucide-react";
import { deckBinder } from "@/lib/deckCopies";
import type { Deck } from "@/lib/decks";
import { cardKey } from "@/lib/cardName";
import { NO_PULL, planPull, pullOps, pullable, pulled, type PullRow, type PullState } from "@/lib/pull";
import { tradeBinder } from "@/lib/putAway";
import { track } from "@/lib/usage";
import type { BrewApi } from "../brew/useBrewApi";
import { DECKS_FAILED, useInDecks } from "../brew/useInDecks";
import { neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { PullBoard } from "./PullBoard";
import { knownRules } from "./putAwayApi";
import { OfflineNote, StoreNotice } from "./StoreNotice";
import { Problem, plural } from "./ui";
import { useCollection, type CollectionApi } from "./useCollection";

const soft = "text-paper-600 dark:text-paper-300", countRows = (l: { q: number }[]) => l.reduce((n, r) => n + r.q, 0);
/** The deck as this page uses it, and where it came from */
interface Pulling { id: string; /** On the hub; none for one that is only being built */ hubId?: string; name: string; format: string; cards: Deck["cards"]; building: boolean; apart?: string }

/** Find a deck's cards in the binders: what to take from each, ticked off along the way, then moved into the deck. */
export function PullView({ api, brews }: { api: CollectionApi; brews: BrewApi }) {
  const params = useSearchParams(), brewId = params.get("brew"), deckId = params.get("deck"), id = brewId ?? deckId;
  const [deck, setDeck] = useState<Pulling | null>(null), [bad, setBad] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    const none = () => { if (live) setBad("That deck isn't here anymore."); };
    (brewId ? brews.brews.one(brewId).then(b => (b ? { id: b.id, hubId: b.deckId, name: b.name, format: b.format, cards: b.cards, building: true } : null))
      : brews.hub.one(id).then(d => (d ? { id: d.id, hubId: d.id, name: d.name, format: d.format, cards: d.cards ?? [], building: false, apart: d.apart } : null)))
      .then((d: Pulling | null) => { if (!d) none(); else if (live) setDeck(d); }, () => { if (live) setBad("The deck couldn't be loaded. Check your connection and reload."); });
    return () => { live = false; };
  }, [id, brewId, brews]);
  const back = !id ? { href: "/decks/brew", text: "Decks I'm building" } : brewId ? { href: `/decks/brew/${encodeURIComponent(id)}`, text: "Back to the deck" } : { href: `/decks/${encodeURIComponent(id)}`, text: "Back to the deck" };
  return (
    <>
      <Link href={back.href} className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> {back.text}</Link>
      <h1 className="text-3xl font-brand font-bold"><span className="washi">Pull list</span></h1>
      <p className="mt-2 mb-5 text-lg min-h-7">{deck?.name}</p>
      {!id ? <p>Open a deck, then choose Pull list to see which binder each of its cards is in.</p> : bad ? <Problem>{bad}</Problem> : !deck ? <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Opening the deck…</p> : <DeckPull key={deck.id} api={api} brews={brews} deck={deck} onTogether={() => setDeck({ ...deck, apart: undefined })} />}
    </>
  );
}

function DeckPull({ api, brews, deck, onTogether }: { api: CollectionApi; brews: BrewApi; deck: Pulling; onTogether: () => void }) {
  const store = useCollection(api), { binders: kept, change } = store, placed = useInDecks(brews.hub.load, kept, deck.hubId), { binders } = placed;
  const KEEP = `ccs-pull-${deck.id}`, [state, setState] = useState<PullState>(() => { try { return { ...NO_PULL, ...JSON.parse(localStorage.getItem(KEEP) ?? "{}") }; } catch { return NO_PULL; } });
  const [basics, setBasics] = useState<ReadonlySet<string>>(new Set()), [error, setError] = useState<string | null>(null), [marking, setMarking] = useState(false);
  const save = (s: PullState) => { setState(s); try { if (JSON.stringify(s) === JSON.stringify(NO_PULL)) localStorage.removeItem(KEEP); else localStorage.setItem(KEEP, JSON.stringify(s)); } catch { /* private mode: it lasts as long as the page */ } };
  const plan = useMemo(() => (binders ? planPull(pullable(deck), binders, deck.name, state, [tradeBinder(binders, knownRules())?.id]) : null), [binders, deck, state]);
  /** What was ticked before the last move, for when that is undone or refused */
  const before = useRef<PullState | null>(null), refused = !!store.notice?.bad && !store.notice.late;
  const putBack = () => { const b = before.current; before.current = null; if (b) save(b); };
  useEffect(() => {
    if (refused) putBack();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a change is refused
  }, [refused]);

  if (!plan || !binders || !kept) return store.loadError && !kept ? <Problem>{store.loadError}</Problem> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Looking through your binders…</p>;
  const out = pulled(plan.rows, state.got), n = countRows(plan.rows), done = countRows(out), short = countRows(plan.missing), lands = countRows(plan.basics), shelves = new Set(plan.rows.map(r => r.from)).size;
  const got = (rows: PullRow[], on: boolean) => { const g = { ...state.got }; for (const r of rows) if (on) g[r.at] = r.q; else delete g[r.at]; save({ ...state, got: g }); };
  const without = (r: PullRow) => { const g = { ...state.got }; delete g[r.at]; return g; };
  const move = () => {
    const own = deckBinder(kept, deck.name), e = change(pullOps(out, { id: own?.id, name: deck.name, kind: "deck" }, kept), `Moved ${plural(done, "card")} into ${deck.name}`);
    setError(e);
    if (e) return;
    before.current = state; save({ ...state, got: {} });
    track("pull list", { did: "moved", cards: done, of: n, binders: shelves, lost: state.lost.length });
  };
  const together = async () => { setMarking(true); setError(null); try { await brews.hub.save(deck.hubId!, {}, ["apart"]); onTogether(); } catch { setError("That was refused. Make sure you're signed in with your own account."); } finally { setMarking(false); } };
  const order = `/collection/order?deck=${encodeURIComponent(deck.id)}`;
  return (
    <>
      <OfflineNote store={store} />
      {placed.failed && <div className="mb-4"><Problem>{DECKS_FAILED}</Problem></div>}
      {n > 0 ? (
        <>
          <p className="mb-1 text-lg font-semibold tabular-nums">{plural(n, "card")} to pull from {plural(shelves, "binder")}</p>
          <p className={`mb-5 text-sm max-w-prose ${soft}`}>{plan.here > 0 && `${plan.here} ${plan.here === 1 ? "is" : "are"} in the deck already. `}Tick each card as you take it out. Your ticks stay on this device until you move the cards.</p>
          <PullBoard rows={plan.rows} binders={binders} got={state.got} onGot={got}
            onSwap={(r, at) => save({ ...state, got: without(r), lost: state.lost.filter(l => l !== at), pick: { ...state.pick, [cardKey(r.card.n)]: at } })}
            onLost={r => save({ ...state, got: without(r), lost: [...state.lost, r.at] })} />
        </>
      ) : (
        <div className="max-w-prose space-y-4 rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 p-5">
          <p className="flex items-start gap-2 text-lg font-semibold">{plan.here > 0 && <CircleCheck className="w-6 h-6 mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden />}<span>{plan.here > 0 ? `${short ? "Every card you have free" : "Every card"} is in ${deck.name}.` : "None of its cards are free in your binders."}</span></p>
          {plan.here > 0 && <p>Its {plural(plan.here, "card")} {plan.here === 1 ? "is" : "are"} in the deck in your collection now, so other decks see {plan.here === 1 ? "it" : "them"} as taken.</p>}
          {deck.building && !deck.hubId && <p>It isn&apos;t on your Deck Hub yet. <Link href={`/decks/brew/${encodeURIComponent(deck.id)}`} className="font-semibold underline underline-offset-2">Save it there</Link> when you&apos;re happy with it.</p>}
          {deck.apart && plan.here > 0 && <p><button type="button" disabled={marking} onClick={() => void together()} className={primaryBtn}>{marking && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Mark it as put together</button></p>}
        </div>
      )}
      {state.lost.length > 0 && <p className="mt-6 text-sm">{plural(state.lost.length, "copy wasn't", "copies weren't")} where {state.lost.length === 1 ? "it" : "they"} should be, so this list goes around {state.lost.length === 1 ? "it" : "them"}. Your collection still has {state.lost.length === 1 ? "it" : "them"} there. <button type="button" onClick={() => save({ ...state, lost: [] })} className="py-2 font-semibold underline underline-offset-2">Look for {state.lost.length === 1 ? "it" : "them"} again</button></p>}
      {(lands > 0 || short > 0) && (
        <div className="grid lg:grid-cols-2 gap-4 items-start mt-6">
          {lands > 0 && (
            <section className="rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 p-4">
              <h2 className="text-lg font-semibold">{plural(lands, "basic land")}</h2>
              <p className={`text-sm ${soft}`}>From wherever you keep them. They aren&apos;t moved in your collection.</p>
              <ul className="mt-1 divide-y divide-paper-100 dark:divide-paper-800">{plan.basics.map(b => <li key={b.name}><label className="flex items-center gap-3 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={basics.has(b.name)} onChange={() => setBasics(s => { const t = new Set(s); if (!t.delete(b.name)) t.add(b.name); return t; })} /><span className={basics.has(b.name) ? `line-through ${soft}` : ""}><strong className="tabular-nums">{b.q}</strong> {b.name}</span></label></li>)}</ul>
            </section>
          )}
          {short > 0 && (
            <section className="rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 p-4">
              <h2 className="text-lg font-semibold">{plural(short, "card")} still to get</h2>
              <ul className="mt-1 mb-4 divide-y divide-paper-100 dark:divide-paper-800">{plan.missing.map(m => <li key={m.name} className="flex justify-between gap-3 py-2"><span className="min-w-0">{m.q > 1 && `${m.q} `}{m.name}</span>{m.decks.length > 0 && <span className="shrink-0 max-w-[50%] text-right text-sm text-amber-800 dark:text-amber-300">In {m.decks[0]}{m.decks.length > 1 && ` and ${m.decks.length - 1} more`}</span>}</li>)}</ul>
              <Link href={order} className={neutralBtn}><ShoppingCart className="w-4 h-4" aria-hidden /> Order them</Link>
            </section>
          )}
        </div>
      )}
      <div className="sticky bottom-3 z-40 mt-6 space-y-2">
        {error && <div className="w-fit mx-auto px-4 py-2 rounded-xl bg-white dark:bg-paper-900 shadow-lg"><Problem>{error}</Problem></div>}
        <StoreNotice store={store} onUndo={putBack} />
        {done > 0 && (
          <div className="flex items-center justify-between gap-3 pl-4 pr-2 py-2 rounded-2xl shadow-lg border border-paper-200 dark:border-paper-700 bg-white dark:bg-paper-900">
            <p aria-live="polite" className="font-semibold tabular-nums">{done} of {n} out</p>
            <button type="button" onClick={move} className={`${primaryBtn} min-h-11`}><FolderInput className="w-4 h-4" aria-hidden /> Move {done === 1 ? "it" : done === n ? `all ${n}` : `these ${done}`} into the deck</button>
          </div>
        )}
      </div>
    </>
  );
}
