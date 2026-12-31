"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BookOpen, Check, Crown, EyeOff, Heart, Loader2 } from "lucide-react";
import { countOf, type CollectionBinder } from "@/lib/collection";
import { formatPrice } from "@/lib/cardPrices";
import { stapleBinder, type PutAwayRules } from "@/lib/putAway";
import { STAPLE_BINDER, STAPLE_GROUPS, STAPLE_TOPS, START_STAPLES, chosenStaples, frontName, gatherOps, stapleStates, type StapleState } from "@/lib/staples";
import { track } from "@/lib/usage";
import { MAX_WANTS, type Want } from "@/lib/wants";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import type { WantsApi } from "../wants/useWantsApi";
import { BinderMark } from "./BinderPicker";
import { knownRules, useSets, type PutAwayApi } from "./putAwayApi";
import { OfflineNote, StoreNotice } from "./StoreNotice";
import { Dialog, Problem, cardImage, plural, todayDate, whole } from "./ui";
import { useCollection, type CollectionApi } from "./useCollection";
import { Cycles } from "./Cycles";
import { useOffers, useStaples } from "./useStaples";

const soft = "text-paper-600 dark:text-paper-300", pink = "text-sakura-700 dark:text-sakura-300";
const COLORS = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", M: "Multicolor", C: "Colorless" } as const;
const TABS = [["all", "All"], ["have", "Have"], ["looking", "Looking for"], ["gather", "To gather"]] as const;
type Tab = (typeof TABS)[number][0];

/** The most-played Commander cards: the ones owned, where they are, and the ones still to get. */
export function Staples({ api, own, wants: wantsApi }: { api: CollectionApi; own: PutAwayApi | null; wants: Pick<WantsApi, "load" | "save" | "remove"> | null }) {
  const store = useCollection(api), { binders, change } = store, { all, cycles, failed } = useStaples(true), sets = useSets();
  const [rules, setRules] = useState<PutAwayRules>(knownRules), mine = rules.staples ?? START_STAPLES;
  const [wants, setWants] = useState<Want[] | null>(null), [error, setError] = useState<string | null>(null);
  useEffect(() => { let live = true; void own?.rules().then(r => { if (live) setRules(r); }).catch(() => { /* what this browser remembers */ }); return () => { live = false; }; }, [own]);
  useEffect(() => { let live = true; void wantsApi?.load().then(w => { if (live) setWants(w); }).catch(() => { if (live) setError("Your want list couldn't be loaded, so cards can't be added to it right now."); }); return () => { live = false; }; }, [wantsApi]);
  const setMine = (r: Partial<typeof mine>) => { const n = { ...rules, staples: { ...mine, ...r } }; setRules(n); void own?.save(n).catch(() => setError("That choice is only remembered on this device: the site couldn't be reached.")); };

  const [view, setView] = useState<"cards" | "land" | "rock">("cards"), [tab, setTab] = useState<Tab>("all"), [color, setColor] = useState(""), [group, setGroup] = useState(""), [open, setOpen] = useState<string | null>(null), [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const home = useMemo(() => binders ? stapleBinder(binders, mine) : undefined, [binders, mine]);
  const states = useMemo(() => (all && binders ? stapleStates(chosenStaples(all, mine, cycles ?? []), binders, rules, home) : null), [all, cycles, binders, mine, rules, home]);

  const missing = useMemo(() => (states ?? []).filter(x => x.at === "none").map(x => x.s.n).join("|"), [states]);
  const { offers, priced, unpriced } = useOffers(missing);
  /** The card of every cycle, by oracle ID */
  const inCycles = useMemo(() => new Map(cycles && binders ? stapleStates([...new Map(cycles.flatMap(c => c.cards).map(s => [s.o, s])).values()], binders, rules, home).map(x => [x.s.o, x]) : []), [cycles, binders, rules, home]);

  const wanted = useMemo(() => new Map((wants ?? []).map(w => [w.o, w])), [wants]);
  const want = async (list: StapleState[]) => {
    if (!wantsApi || !wants) return;
    const more = list.filter(x => !wanted.has(x.s.o)).map((x): Want => ({ id: crypto.randomUUID(), n: x.s.n, o: x.s.o, img: offers.get(x.s.n)?.print.id ?? x.s.id, q: 1, a: todayDate() }));
    if (wants.length + more.length > MAX_WANTS) return setError(`Your want list holds ${MAX_WANTS} cards and has ${wants.length}. Add fewer at once.`);
    setError(null); setWants([...wants, ...more]);
    track("staples want", { cards: more.length });
    await wantsApi.save(more).catch(() => { setWants(w => (w ?? []).filter(x => !more.includes(x))); setError("Your want list couldn't be saved. Check your connection and try again."); });
  };
  const unwant = async (w: Want) => { setWants(l => (l ?? []).filter(x => x.id !== w.id)); await wantsApi?.remove(w.id).catch(() => { setWants(l => [...(l ?? []), w]); setError("Your want list couldn't be saved. Check your connection and try again."); }); };

  if (!states || !binders) return store.loadError && !binders ? <Problem>{store.loadError}</Problem> : failed ? <Problem>The list of staples couldn&apos;t be loaded. Reload to try again.</Problem>
    : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading…</p>;

  const has = (x: StapleState, t: Tab) => t === "all" || (t === "have" ? x.at !== "none" : t === "looking" ? x.at === "none" : x.at === "free");
  const inView = states.filter(x => (!group || x.s.group === group) && (!color || (color === "C" ? !x.s.colors : color === "M" ? x.s.colors.length > 1 : x.s.colors.includes(color))));
  const shown = inView.filter(x => has(x, tab)), haveAll = states.filter(x => x.at !== "none"), gone = states.filter(x => x.at === "none"), inside = states.filter(x => x.at === "in");
  const cost = gone.reduce((n, x) => n + (offers.get(x.s.n)?.price ?? 0), 0), toWant = shown.filter(x => x.at === "none" && !wanted.has(x.s.o));
  const others = home ? home.cards.filter(c => !states.some(x => frontName(x.s.n) === frontName(c.n))) : [];
  const one = open ? states.find(x => x.s.o === open) ?? inCycles.get(open) : undefined, hidden = [...new Map([...(all ?? []), ...(cycles ?? []).flatMap(c => c.cards)].map(s => [s.o, s])).values()].filter(s => mine.hide.includes(s.o));
  const priceOf = (x: StapleState) => { const p = offers.get(x.s.n)?.price; return p !== undefined ? formatPrice(p) : priced || unpriced || offers.has(x.s.n) ? "No price" : "…"; };
  const wantBtn = (x: StapleState, cls: string) => { const w = wanted.get(x.s.o); return <button type="button" disabled={!wants} aria-pressed={!!w} aria-label={w ? `${x.s.n} is on your want list. Take it off` : `Add ${x.s.n} to your want list`} onClick={() => void (w ? unwant(w) : want([x]))} className={`${w ? primaryBtn : neutralBtn} !px-2 text-sm min-h-11 ${cls}`}><Heart className={`w-4 h-4 ${w ? "fill-current" : ""}`} aria-hidden /> {w ? "Wanted" : "Want"}</button>; };
  const gather = (list: StapleState[], from: string) => {
    const e = change(gatherOps(list.map(x => x.pull!), binders, home), `Moved ${plural(list.length, "staple")} from ${from} to ${home?.binder ?? STAPLE_BINDER}`);
    setError(e); if (!e) track("staples gather", { cards: list.length, made: !home });
  };
  const bySource = [...Map.groupBy(shown.filter(x => x.at === "free"), x => x.pull!.from)].map(([id, list]) => ({ b: binders.find(b => b.id === id) as CollectionBinder, list })).sort((x, y) => y.list.length - x.list.length);

  return (
    <>
      <OfflineNote store={store} />
      <Link href="/collection" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Collection</Link>
      <h1 className="text-3xl font-brand font-bold mb-5"><span className="washi">Commander staples</span></h1>

      <div className="max-w-2xl mb-6">
        <p className="text-lg font-semibold tabular-nums">You have {haveAll.length} of the {states.length} {mine.cycles?.length ? "staples you chose" : "most-played cards"}</p>
        <span className="block h-2 my-2 rounded-full bg-paper-200 dark:bg-paper-800 overflow-hidden"><span className="block h-full bg-sakura-400" style={{ width: `${(haveAll.length / Math.max(1, states.length)) * 100}%` }} /></span>
        <p className={soft}>
          {gone.length > 0 && (unpriced ? "Scryfall stopped answering, so some prices are missing. " : priced ? `The other ${gone.length} cost about ${whole(cost)} at their cheapest. ` : `Pricing the other ${gone.length}… `)}
          {home ? <>{inside.length ? plural(inside.length, "is", "are") : "None are"} in <Link href={`/collection?binder=${encodeURIComponent(home.id)}`} className={`font-semibold underline underline-offset-2 ${pink}`}>{home.binder}</Link>.</> : <>Open To gather to start a binder for them.</>}
        </p>
      </div>

      <div role="group" aria-label="Which cards" className="grid grid-cols-3 sm:inline-grid gap-1 rounded-xl border border-paper-200 dark:border-paper-700 p-1 mb-6 bg-paper-50 dark:bg-paper-800">
        {([["cards", "Staples"], ["land", "Land cycles"], ["rock", "Mana rocks"]] as const).map(([v, label]) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`min-h-11 px-2 sm:px-5 text-sm font-medium rounded-lg ${view === v ? "bg-white dark:bg-paper-900 shadow-sm" : soft}`}>{label}</button>)}
      </div>
      {view !== "cards" && error && <div className="mb-4"><Problem>{error}</Problem></div>}
      {view !== "cards" && cycles && <Cycles key={view} kind={view} cycles={cycles} states={inCycles} homeName={home?.binder ?? STAPLE_BINDER} kept={mine.cycles ?? []} onKeep={(k, on) => { setMine({ cycles: on ? [...(mine.cycles ?? []), k] : (mine.cycles ?? []).filter(x => x !== k) }); track("staples cycle", { cycle: k, on }); }}
        canWant={!!wants} wanted={o => wanted.has(o)} onWant={l => void want(l)} onGather={l => gather(l, new Set(l.map(x => x.pull!.from)).size === 1 ? l[0].pull!.binder : "their binders")} onOpen={setOpen} />}
      {view === "cards" && <>
      <div className="grid grid-cols-3 gap-2 sm:gap-3 max-w-xl mb-4">
        <div className="min-w-0"><label className={labelCls} htmlFor="st-top">How many</label><select id="st-top" value={mine.top} onChange={e => setMine({ top: Number(e.target.value) })} className={`${inputCls} min-h-11`}>{STAPLE_TOPS.map(n => <option key={n} value={n}>Top {n}</option>)}</select></div>
        <div className="min-w-0"><label className={labelCls} htmlFor="st-color">Color</label><select id="st-color" value={color} onChange={e => setColor(e.target.value)} className={`${inputCls} min-h-11`}><option value="">Any</option>{Object.entries(COLORS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div className="min-w-0"><label className={labelCls} htmlFor="st-group">For</label><select id="st-group" value={group} onChange={e => setGroup(e.target.value)} className={`${inputCls} min-h-11`}><option value="">Anything</option>{STAPLE_GROUPS.map(g => <option key={g} value={g}>{g}</option>)}</select></div>
      </div>
      <div role="group" aria-label="Show" className="grid grid-cols-2 sm:inline-grid sm:grid-cols-4 rounded-xl border border-paper-200 dark:border-paper-700 p-1 mb-6 bg-paper-50 dark:bg-paper-800">
        {TABS.map(([v, label]) => <button key={v} type="button" aria-pressed={tab === v} onClick={() => setTab(v)} className={`min-h-11 px-4 text-sm font-medium rounded-lg ${tab === v ? "bg-white dark:bg-paper-900 shadow-sm" : soft}`}>{label} <span className="tabular-nums">{inView.filter(x => has(x, v)).length}</span></button>)}
      </div>
      {error && <div className="mb-4"><Problem>{error}</Problem></div>}

      {tab === "looking" && toWant.length > 0 && wants && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-6">
          <button type="button" onClick={() => void want(toWant)} className={`${primaryBtn} min-h-11`}><Heart className="w-4 h-4" aria-hidden /> Want {toWant.length === 1 ? "it" : `all ${toWant.length}`}</button>
          <Link href="/collection/wants" className={`py-2 text-sm font-semibold underline underline-offset-2 ${pink}`}>Open your want list to order them or set price alerts</Link>
        </div>
      )}

      {tab === "gather" ? (
        bySource.length === 0 ? <p className="py-6">{home ? "Nothing to gather: every staple you have outside a deck is in the binder." : "None of these are in a binder to gather from."}</p> : (
          <>
            <p className="max-w-2xl mb-4">Pull one of each from these binders, then tap to move them to {home?.binder ?? `a new binder called ${STAPLE_BINDER}`}. Cards in decks stay there.</p>
            <ul className="grid lg:grid-cols-2 gap-4 items-start">
              {bySource.map(({ b, list }) => {
                const go = list.filter(x => !left.has(x.s.o));
                return (
                  <li key={b.id} className="rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 p-4">
                    <h2 className="flex items-center gap-3 text-lg font-semibold leading-snug"><span className={pink}><BinderMark binder={b} sets={sets} className="w-7 h-7" /></span>{b.binder}</h2>
                    <ul className="my-3 divide-y divide-paper-100 dark:divide-paper-800 border-y border-paper-100 dark:border-paper-800">
                      {list.map(x => ({ x, c: x.pull!.card })).sort((p, q) => p.c.sn.localeCompare(q.c.sn) || p.c.cn.localeCompare(q.c.cn, "en", { numeric: true })).map(({ x, c }) => (
                        <li key={x.s.o}><label className="flex items-center gap-3 py-2 cursor-pointer">
                          <input type="checkbox" className="w-5 h-5 shrink-0" checked={!left.has(x.s.o)} onChange={() => setLeft(s => { const n = new Set(s); if (!n.delete(x.s.o)) n.add(x.s.o); return n; })} />
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={cardImage(c.id, "small")} alt="" loading="lazy" className="w-10 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
                          <span className="flex-1 min-w-0"><span className="block font-medium leading-snug">{x.s.n}</span><span className={`block text-xs ${soft}`}>{c.f && <span className={`mr-1.5 font-semibold ${pink}`}>{c.f === "etched" ? "Etched" : "Foil"}</span>}{c.s.toUpperCase()} #{c.cn}, {x.s.group.toLowerCase()}</span></span>
                        </label></li>
                      ))}
                    </ul>
                    <button type="button" disabled={!go.length} onClick={() => gather(go, b.binder)} className={`${primaryBtn} min-h-11`}><Check className="w-4 h-4" aria-hidden /> Move {go.length === list.length && go.length > 1 ? `all ${go.length}` : go.length || ""}</button>
                  </li>
                );
              })}
            </ul>
          </>
        )
      ) : shown.length === 0 ? <p className="py-6">{tab === "looking" ? "You have every one of these." : "No staples match."}</p> : STAPLE_GROUPS.map(g => {
        const list = shown.filter(x => x.s.group === g), of = inView.filter(x => x.s.group === g);
        return list.length > 0 && (
          <section key={g} className="mb-10">
            <h2 className="mb-3 text-lg font-semibold">{g} <span className={`text-sm font-normal tabular-nums ${soft}`}>{of.filter(x => x.at !== "none").length} of {of.length}</span></h2>
            <ul className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-8 gap-x-3 gap-y-5">
              {list.map(x => (
                <li key={x.s.o} className="min-w-0 flex flex-col">
                  <button type="button" onClick={() => setOpen(x.s.o)} className="group block w-full text-left">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={cardImage(x.pull?.card.id ?? x.s.id, "small")} alt="" loading="lazy" className={`w-full aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800 ${x.at === "none" ? "opacity-50 grayscale group-hover:opacity-100 group-hover:grayscale-0" : ""}`} />
                    <span className="mt-1.5 block text-sm font-medium leading-snug group-hover:underline underline-offset-2">{x.s.n}</span>
                    <span className={`block text-xs ${x.at === "in" ? `font-semibold ${pink}` : soft}`}>{x.at === "in" ? "In the binder" : x.at === "none" ? priceOf(x) : `In ${x.where[0].binder}`}</span>
                  </button>
                  {x.at === "none" && wantsApi && <div className="mt-auto pt-2">{wantBtn(x, "w-full")}</div>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {tab !== "gather" && tab !== "looking" && !group && !color && others.length > 0 && <p className={`mb-6 max-w-2xl ${soft}`}>{home!.binder} also has {plural(countOf(others), "card")} from outside this list: {others.slice(0, 6).map(c => c.n).join(", ")}{others.length > 6 ? ` and ${others.length - 6} more` : ""}.</p>}
      {hidden.length > 0 && (
        <details className="mb-6"><summary className="py-2 font-medium cursor-pointer">{plural(hidden.length, "card")} you left out</summary>
          <ul className="flex flex-wrap gap-2 mt-2">{hidden.map(s => <li key={s.o}><button type="button" onClick={() => setMine({ hide: mine.hide.filter(o => o !== s.o) })} className={neutralBtn}>Bring back {s.n}</button></li>)}</ul>
        </details>
      )}
      </>}
      <p className={`text-xs ${soft}`}>Most played is EDHREC&apos;s ranking, from Scryfall, updated every week. Prices are the cheapest paper printing at TCGplayer market.</p>
      <div className="sticky bottom-3 z-40 mt-6"><StoreNotice store={store} /></div>

      {one && (
        <Dialog title={one.s.n} onClose={() => setOpen(null)}>
          <div className="flex gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cardImage(one.pull?.card.id ?? one.s.id, "normal")} alt="" className="w-40 shrink-0 self-start aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
            <div className="min-w-0 space-y-3">
              {one.s.rank !== undefined && <p className="flex items-center gap-2"><Crown className={`w-4 h-4 shrink-0 ${pink}`} aria-hidden /> No. {one.s.rank} most played</p>}
              {one.q ? <div><p className="font-semibold">You have {one.q}</p><ul className={`text-sm ${soft}`}>{one.where.slice(0, 6).map(w => <li key={w.binder}>{w.q} in {w.binder}</li>)}</ul></div>
                : <p><span className="font-semibold">You don&apos;t have it.</span> <span className={soft}>Cheapest: {priceOf(one)}{offers.get(one.s.n)?.price !== undefined && `, ${offers.get(one.s.n)!.print.sn}`}</span></p>}
              {wantsApi && wantBtn(one, "!px-4")}
              <Link href={`/cards/${one.pull?.card.id ?? one.s.id}`} prefetch={false} className={`flex items-center gap-1.5 py-2 text-sm font-medium hover:underline underline-offset-2 ${pink}`}><BookOpen className="w-4 h-4 shrink-0" aria-hidden /> Rules, rulings and printings</Link>
              {states.includes(one) && <button type="button" onClick={() => { setMine({ hide: [...mine.hide, one.s.o] }); setOpen(null); }} className={`${quietBtn} -ml-3 min-h-11 text-left`}><EyeOff className="w-4 h-4 shrink-0" aria-hidden /> Leave it out of my staples</button>}
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
