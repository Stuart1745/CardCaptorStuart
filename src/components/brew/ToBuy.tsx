"use client";

import Link from "next/link";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Heart, Loader2, ShoppingCart } from "lucide-react";
import { missingOf, type Brew, type Have } from "@/lib/brew";
import { formatPrice } from "@/lib/cardPrices";
import { START_BUYING, offersFor, type BuyRules, type KingdomShelf, type Offer } from "@/lib/shopping";
import { MAX_WANTS, priced, printsOf, utcDay, type Want, type WantPrint } from "@/lib/wants";
import { track } from "@/lib/usage";
import { Problem, plural, todayDate } from "../collection/ui";
import { neutralBtn, primaryBtn } from "../formStyles";
import type { BuyingApi } from "../order/useBuyingApi";
import { search } from "../wants/WantDialog";
import type { WantsApi } from "../wants/useWantsApi";
import { Built, and, frontOf, good, panelCls, soft } from "./parts";

/** The cheapest copies a store has, up to as many as are needed */
function take(offers: Offer[], q: number): { usd: number; got: number } {
  let left = q, usd = 0;
  for (const o of [...offers].sort((a, b) => a.usd! - b.usd!)) { const n = Math.min(left, o.q); usd += n * o.usd!; left -= n; if (!left) break; }
  return { usd, got: q - left };
}

/** What the deck still needs, what that costs at each store, and a way onto the want list or into an order */
export function ToBuy({ deck, have, wants, onWants, wantsApi, buying }: { deck: Brew; have: Map<string, Have> | null; wants: Want[] | null; onWants: (w: Want[]) => void; wantsApi: WantsApi; buying: BuyingApi }) {
  const [withBusy, setWithBusy] = useState(true), [prints, setPrints] = useState<ReadonlyMap<string, WantPrint[]>>(new Map()), [shelf, setShelf] = useState<KingdomShelf | null>(null), [rules, setRules] = useState<BuyRules>(START_BUYING);
  const [busy, setBusy] = useState<string | null>(null), [failed, setFailed] = useState<{ cards?: boolean; kingdom?: boolean }>({}), [tries, setTries] = useState(0), [adding, setAdding] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [copied, setCopied] = useState(false);
  const need = useMemo(() => (have ? missingOf(have) : null), [have]), list = need ? [...need.none, ...(withBusy ? need.busy : [])] : [], wanted = new Set((wants ?? []).map(w => w.o));
  useEffect(() => { let live = true; buying.rules.load().then(r => { if (live) setRules(r); }, () => { /* the usual ones */ }); return () => { live = false; }; }, [buying]);

  // Card Kingdom is asked after the prints are in, when the effect that asked for them is over
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const ask = [...new Set([...(need?.none ?? []), ...(need?.busy ?? [])].map(x => x.card.o))].filter(o => o && !prints.has(o)).join();
  useEffect(() => {
    if (!ask) return;
    let live = true;
    void printsOf(ask.split(","), search, (done, total) => { if (live) setBusy(`Getting prices: ${done} of ${total}`); }).then(m => {
      if (!live) return;
      setPrints(p => new Map([...p, ...ask.split(",").map(o => [o, m.get(o) ?? []] as const)])); setBusy(null); setFailed(f => ({ ...f, cards: false }));
      void buying.kingdom([...m.values()].flat().map(p => p.id)).then(r => { if (here.current) { setShelf(s => ({ ...s, ...r.shelf })); setFailed(f => ({ ...f, kingdom: false })); } }, () => { if (here.current) setFailed(f => ({ ...f, kingdom: true })); });
    }, () => { if (live) { setBusy(null); setFailed(f => ({ ...f, cards: true })); } });
    return () => { live = false; };
  }, [ask, tries, buying]);

  const rows = list.map(x => {
    const all = offersFor({ key: "", n: x.card.name, o: x.card.o, q: x.missing, c: rules.c, img: x.card.printing }, prints.get(x.card.o) ?? [], shelf), at = (s: Offer["store"]) => take(all.filter(o => o.store === s), x.missing);
    return { x, tcg: at("tcg"), ck: at("ck"), best: take(all, x.missing), known: prints.has(x.card.o) };
  }).sort((a, b) => b.best.usd - a.best.usd || a.x.card.name.localeCompare(b.x.card.name));
  const n = list.reduce((t, x) => t + x.missing, 0), sum = (k: "tcg" | "ck" | "best") => rows.reduce((t, r) => ({ usd: t.usd + r[k].usd, got: t.got + r[k].got }), { usd: 0, got: 0 }), ready = rows.length > 0 && rows.every(r => r.known);
  const left = list.filter(x => !wanted.has(x.card.o));

  const want = async (items: Have[], key: string) => {
    if (!wants) return;
    setError(null);
    if (wants.length + items.length > MAX_WANTS) return setError(`The want list holds ${MAX_WANTS} cards, and this would make ${wants.length + items.length}.`);
    setAdding(key);
    try {
      const day = utcDay(), lack = items.map(x => x.card.o).filter(o => !prints.has(o)), more = lack.length ? await printsOf(lack, search) : new Map<string, WantPrint[]>();
      const made = [...Map.groupBy(items, x => x.card.o)].map(([o, l]): Want => priced({ id: crypto.randomUUID(), n: l[0].card.name, o, img: l[0].card.printing, q: Math.min(99, l.reduce((t, x) => t + x.missing, 0)), a: todayDate() }, prints.get(o) ?? more.get(o) ?? [], day).want);
      await wantsApi.save(made); onWants([...wants, ...made]); track("deck builder", { did: "wanted", cards: made.length });
    } catch { setError("That couldn't be saved. Try again in a moment."); } finally { setAdding(null); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(rows.map(r => `${r.x.missing} ${r.x.card.name}`).join("\n")); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setError("This browser didn't allow copying."); } };

  if (!have || !need) return <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Looking through your collection…</p>;
  if (!need.none.length && !need.busy.length) return <p>{deck.cards.length ? "You have every card in this deck, and none of them are in another one." : "Add some cards first."}</p>;
  const total = (label: string, t: { usd: number; got: number }, wait: boolean, lost?: boolean) => (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <dt>{label}{!wait && !lost && t.got < n && <span className={`block text-xs ${soft}`}>For the {t.got} of {n} it has</span>}</dt>
      <dd className="shrink-0 font-semibold tabular-nums">{lost ? "Didn't answer" : wait ? "…" : formatPrice(t.usd)}</dd>
    </div>
  );
  const waitCk = !ready || (!shelf && !failed.kingdom);
  return (
    <div className="space-y-6">
      <section className={`p-4 ${panelCls}`}>
        <h3 className="font-brand font-bold text-lg">{plural(n, "card")} to get</h3>
        {need.busy.length > 0 && <label className="mt-1 flex items-center gap-2 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={withBusy} onChange={e => setWithBusy(e.target.checked)} /> Count the {need.busy.reduce((t, x) => t + x.missing, 0)} you own in other decks</label>}
        {failed.cards ? <p className="mt-2 flex flex-wrap items-center gap-3">Scryfall didn&apos;t answer, so there are no prices. <button type="button" onClick={() => { setFailed({}); setTries(t => t + 1); }} className={neutralBtn}>Try again</button></p> : (
          <dl aria-live="polite" className="mt-1 divide-y divide-paper-100 dark:divide-paper-800">
            {total("TCGplayer, market price", sum("tcg"), !ready)}
            {total("Card Kingdom", sum("ck"), waitCk, failed.kingdom)}
            {total("The cheaper of the two for each", sum("best"), waitCk, false)}
          </dl>
        )}
        <p className={`mt-1 text-xs ${soft}`}>{busy ?? `The cheapest printing of each card in ${{ NM: "near mint", LP: "lightly played", MP: "moderately played", HP: "heavily played", DM: "damaged" }[rules.c]} or better, before shipping.`}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" disabled={!left.length || !wants || !!adding} onClick={() => void want(left, "all")} className={primaryBtn}>{adding === "all" ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Heart className="w-4 h-4" aria-hidden />} {left.length ? `Add ${left.length === list.length ? "all" : `the other ${left.length}`} to my want list` : "All on your want list"}</button>
          <Link href={`/collection/order?deck=${encodeURIComponent(deck.id)}`} className={neutralBtn}><ShoppingCart className="w-4 h-4" aria-hidden /> Order them</Link>
          <button type="button" onClick={() => void copy()} className={neutralBtn}><Copy className="w-4 h-4" aria-hidden /> {copied ? "Copied" : "Copy"}</button>
        </div>
        {error && <div className="mt-3"><Problem>{error}</Problem></div>}
      </section>
      <ul className="divide-y divide-paper-200 dark:divide-paper-800">
        {rows.map(({ x, tcg, ck, known }) => (
          <li key={x.card.name} className="flex items-center gap-3 py-2.5">
            <span className="flex-1 min-w-0">
              <span className="block font-medium leading-snug">{x.missing > 1 && `${x.missing} `}{frontOf(x.card.name)}</span>
              <span className={`block text-sm tabular-nums ${soft}`}>{!known ? "…" : [tcg.got ? `TCGplayer ${formatPrice(tcg.usd)}` : "Not on TCGplayer", shelf && (ck.got ? `Card Kingdom ${formatPrice(ck.usd)}` : "none at Card Kingdom")].filter(Boolean).join(", ")}</span>
              {x.decks.length > 0 && <span className="block text-sm"><Built>You own it, in {and(x.decks.map(d => d.binder))}</Built></span>}
            </span>
            {wanted.has(x.card.o) ? <Link href="/collection/wants" className={`shrink-0 inline-flex items-center gap-1 text-sm font-medium ${good}`}><Check className="w-4 h-4" aria-hidden /> On your list</Link>
              : <button type="button" disabled={!wants || !!adding} aria-label={`Add ${x.card.name} to my want list`} onClick={() => void want([x], x.card.name)} className={`${neutralBtn} shrink-0 min-h-11`}>{adding === x.card.name ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Heart className="w-4 h-4" aria-hidden />} Want</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}
