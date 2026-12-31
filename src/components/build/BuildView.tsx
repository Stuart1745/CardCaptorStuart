"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Copy, ListPlus, Loader2, Plus, ShoppingCart } from "lucide-react";
import { DeckEditor } from "@/components/DeckEditor";
import { ManaIcon } from "@/components/ManaIcon";
import { newBinderId, type CollectionBinder, type CollectionCard } from "@/lib/collection";
import { formatPrice } from "@/lib/cardPrices";
import { findCopies, isBasic } from "@/lib/deckCopies";
import { DRAFT_GROUPS, allLeaders, buysFor, candidatesFor, commanderIdeas, draftFor, draftText, ideasFor, landColors, matchPrecons, poolOf, readFacts, withBuys, type CardsFile, type Facts, type Idea, type LandColors, type Mine, type PreconFile, type PreconMatch, type Short } from "@/lib/deckIdeas";
import type { Deck } from "@/lib/decks";
import { readCycles, type CycleFile } from "@/lib/staples";
import { StoreNotice } from "../collection/StoreNotice";
import { Dialog, Problem, cardImage, plural, todayDate } from "../collection/ui";
import { useCollection, type CollectionApi, type CollectionStore } from "../collection/useCollection";
import { inputCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { cheapest, type Offer } from "./cheapest";

const soft = "text-paper-600 dark:text-paper-300";
const TABS = [["commanders", "Commanders"], ["precons", "Precons"], ["decks", "My decks"]] as const;
type Tab = (typeof TABS)[number][0];
const COLORS = ["W", "U", "B", "R", "G"];
const PAGE = 24;
const Wait = ({ children }: { children: React.ReactNode }) => <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> {children}</p>;
const tile = "w-full h-full flex gap-3 p-3 rounded-2xl text-left border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 hover:border-sakura-300 dark:hover:border-sakura-700 transition-colors";
const Picture = ({ id }: { id?: string }) => (
  // eslint-disable-next-line @next/next/no-img-element
  <span className="shrink-0 w-16 aspect-[488/680] rounded-[5%/3.5%] overflow-hidden bg-paper-200 dark:bg-paper-800">{id && <img src={cardImage(id, "small")} alt="" loading="lazy" className="w-full h-full object-cover" />}</span>
);
const Bar = ({ have, total }: { have: number; total: number }) => <span className="block h-1.5 mt-2 rounded-full bg-paper-200 dark:bg-paper-800 overflow-hidden"><span className="block h-full bg-sakura-400" style={{ width: `${(have / total) * 100}%` }} /></span>;

function useFile<T, R>(url: string, wanted: boolean, read: (file: T) => R): { data: R | null; failed: boolean; again: () => void } {
  const [data, setData] = useState<R | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0);
  const asking = wanted && !data;
  useEffect(() => {
    if (!asking) return;
    let gone = false;
    fetch(url).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<T>; }).then(f => { if (!gone) { setData(read(f)); setFailed(false); } }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [asking, url, tries, read]);
  return { data, failed, again: () => { setFailed(false); setTries(n => n + 1); } };
}
const asIs = <T,>(x: T) => x, readLands = (f: CycleFile) => landColors(readCycles(f)), NO_LANDS: LandColors = new Map();

/** What the owner's cards could make: decks around commanders they have, precons they are close to, and their own decks. */
export function BuildView({ api, loadDecks }: { api: CollectionApi; loadDecks: () => Promise<Deck[]> }) {
  const store = useCollection(api), { binders } = store;
  const [tab, setTab] = useState<Tab>("commanders"), [otherDecks, setOtherDecks] = useState(false), [text, setText] = useState("");
  const pool = useMemo(() => (binders ? poolOf(binders, otherDecks) : null), [binders, otherDecks]);
  const cards = useFile<CardsFile, Facts>("/build/cards.json", tab === "commanders", readFacts), precons = useFile<PreconFile, PreconFile>("/build/precons.json", tab === "precons", asIs);
  // A draft without it only knows less about lands
  const lands = useFile<CycleFile, LandColors>("/build/cycles.json", tab === "commanders", readLands);
  const file = tab === "commanders" ? cards : tab === "precons" ? precons : null;

  return (
    <>
      <Link href="/collection" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Collection</Link>
      <h1 className="text-3xl font-brand font-bold mb-5"><span className="washi">What can I build?</span></h1>
      <div role="group" aria-label="Show" className="flex w-full sm:inline-flex sm:w-auto rounded-lg border border-paper-200 dark:border-paper-700 p-0.5 bg-paper-50 dark:bg-paper-800">
        {TABS.map(([v, label]) => <button key={v} type="button" aria-pressed={tab === v} onClick={() => { setTab(v); setText(""); }} className={`flex-1 px-3 py-2 text-sm font-medium whitespace-nowrap rounded-md ${tab === v ? "bg-white dark:bg-paper-900 shadow-sm" : soft}`}>{label}</button>)}
      </div>
      <label className="flex w-fit items-center gap-2 py-2 mt-2 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={otherDecks} onChange={e => setOtherDecks(e.target.checked)} /> Use cards that are in decks</label>
      <div className="mt-3">
        {file?.failed ? <p role="alert" className="flex flex-wrap items-center gap-3">The card list couldn&apos;t be loaded. <button type="button" onClick={file.again} className={neutralBtn}>Try again</button></p>
          : store.loadError && !binders ? <Problem>{store.loadError}</Problem>
          : !binders || !pool || (file && !file.data) || (tab === "commanders" && !lands.data && !lands.failed) ? <Wait>Looking through your cards…</Wait>
          : tab === "commanders" ? <Commanders facts={cards.data!} lands={lands.data ?? NO_LANDS} pool={pool} text={text} onText={setText} />
          : tab === "precons" ? <Precons file={precons.data!} pool={pool} store={store} text={text} onText={setText} />
          : <MyDecks load={loadDecks} binders={binders} otherDecks={otherDecks} />}
      </div>
    </>
  );
}

function Commanders({ facts, lands, pool, text, onText }: { facts: Facts; lands: LandColors; pool: Map<string, Mine>; text: string; onText: (s: string) => void }) {
  const ideas = useMemo(() => commanderIdeas(facts, pool), [facts, pool]);
  const [any, setAny] = useState(!ideas.length), [colors, setColors] = useState<string[]>([]), [most, setMost] = useState(PAGE), [open, setOpen] = useState<Idea | null>(null);
  const q = text.trim().toLowerCase();
  // Picked colors are the deck's colors exactly
  const inColor = (c: string) => !colors.length || (c.length === colors.length && colors.every(x => c.includes(x)));
  const everyone = useMemo(() => (any ? allLeaders(facts) : []), [any, facts]);
  const list = any ? [] : ideas.filter(i => (!q || i.name.toLowerCase().includes(q) || i.reasons.some(r => r.label.toLowerCase().includes(q))) && inColor(i.colors));
  const found = everyone.filter(l => (!q || l.name.toLowerCase().includes(q) || l.asks.some(a => a.toLowerCase().includes(q))) && inColor(l.colors)), total = any ? found.length : list.length;
  const names = found.slice(0, most).map(l => l.name).join("|"), anyIdeas = names ? ideasFor(names.split("|"), facts, pool) : [], shown = any ? anyIdeas : list.slice(0, most);

  // Pictures and prices of the commanders that aren't owned
  const [offers, setOffers] = useState<Map<string, Offer>>(new Map()), ask = anyIdeas.filter(i => !i.copy).map(i => i.name).join("|");
  useEffect(() => {
    if (!ask) return;
    const stop = new AbortController(), t = setTimeout(() => void cheapest(ask.split("|"), stop.signal).then(o => { if (!stop.signal.aborted) setOffers(m => new Map([...m, ...o])); }, () => {}), 400);
    return () => { clearTimeout(t); stop.abort(); };
  }, [ask]);

  return (
    <>
      <div role="group" aria-label="Which commanders" className="flex flex-wrap gap-2 mb-3">
        {([[false, "Commanders I own"], [true, "Any commander"]] as const).map(([v, label]) => <button key={label} type="button" aria-pressed={any === v} onClick={() => { setAny(v); setMost(PAGE); }} className={`min-h-11 px-4 rounded-full border text-sm font-medium ${any === v ? "border-sakura-500 bg-sakura-100 dark:bg-sakura-900/40" : "border-paper-200 dark:border-paper-700"}`}>{label}</button>)}
      </div>
      <p className={`max-w-prose mb-4 ${soft}`}>{any ? "Every commander, the most played first. Open one for a deck from your cards, and what to buy to make it better." : "The commanders you own, the ones your other cards support best first."} Which cards fit is a guess from what they say.</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 mb-4">
        <input type="search" aria-label="Find a commander or a theme" value={text} onChange={e => { onText(e.target.value); setMost(PAGE); }} placeholder="A name, or a theme like Goblins" className={`${inputCls} max-w-xs`} />
        <div role="group" aria-label="Deck colors" className="flex gap-1">
          {COLORS.map(c => { const on = colors.includes(c); return <button key={c} type="button" aria-pressed={on} onClick={() => { setColors(l => (on ? l.filter(x => x !== c) : [...l, c])); setMost(PAGE); }} className={`p-1.5 rounded-full transition-opacity ${on ? "ring-2 ring-sakura-500" : colors.length ? "opacity-50" : ""}`}><ManaIcon symbol={c} size={28} /></button>; })}
        </div>
      </div>
      {!total && <p className={soft}>{any ? "No commander matches." : !ideas.length ? "None of your cards can be a commander." : "None of your commanders match."}{!any && <> Try <button type="button" onClick={() => setAny(true)} className="font-semibold underline underline-offset-2">any commander</button>.</>}</p>}
      <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {shown.map(i => { const o = offers.get(i.name); return (
          <li key={i.name}>
            <button type="button" onClick={() => setOpen(i)} className={tile}>
              <Picture id={i.copy?.id ?? o?.print.id} />
              <span className="min-w-0">
                <span className="block font-semibold leading-snug">{i.name.split(" // ")[0]}</span>
                <span className="flex gap-1 my-1">{COLORS.filter(c => i.colors.includes(c)).map(c => <ManaIcon key={c} symbol={c} size={18} />)}</span>
                <span className="block text-sm tabular-nums">{plural(i.fits, "card")} fit{any && (i.copy ? ", and you have it" : o?.price !== undefined ? `, costs ${formatPrice(o.price)}` : "")}</span>
                <span className={`block text-sm tabular-nums ${soft}`}>{i.reasons.slice(0, 3).map(r => `${r.label}\u00a0${r.cards}`).join(", ")}</span>
              </span>
            </button>
          </li>
        ); })}
      </ul>
      {total > most && <button type="button" onClick={() => setMost(n => n + PAGE)} className={`${neutralBtn} mt-5`}>Show more ({total - most} left)</button>}
      {open && <DraftDialog key={open.name} idea={open} facts={facts} lands={lands} pool={pool} onClose={() => setOpen(null)} />}
    </>
  );
}

function CopyButton({ text, label = "Copy the list" }: { text: string; label?: string }) {
  const [done, setDone] = useState<"yes" | "no" | null>(null);
  return <button type="button" onClick={() => void navigator.clipboard.writeText(text).then(() => setDone("yes"), () => setDone("no")).finally(() => setTimeout(() => setDone(null), 2000))} className={neutralBtn}><Copy className="w-4 h-4" aria-hidden /> {done === "yes" ? "Copied" : done === "no" ? "Couldn't copy" : label}</button>;
}

const BUDGETS: [number, string][] = [[0, "Nothing, only my cards"], [25, "Up to $25"], [50, "Up to $50"], [100, "Up to $100"], [200, "Up to $200"], [Infinity, "No limit"]];

function DraftDialog({ idea, facts, lands, pool, onClose }: { idea: Idea; facts: Facts; lands: LandColors; pool: Map<string, Mine>; onClose: () => void }) {
  const router = useRouter(), [making, setMaking] = useState<"deck" | "order" | null>(null);
  const [draft] = useState(() => draftFor(idea.name, facts, pool, lands)), own = draft.reduce((n, c) => n + c.qty, 0);
  const [budget, setBudget] = useState(idea.copy && own === 99 ? 0 : 50), [changers, setChangers] = useState(false), [offers, setOffers] = useState<Map<string, Offer> | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0);
  const candidates = useMemo(() => candidatesFor(idea.name, facts, pool, facts.names, lands, changers), [idea.name, facts, pool, lands, changers]);
  const buying = budget > 0, ask = [...(idea.copy ? [] : [idea.name]), ...(buying ? new Set(candidates.map(c => c.name)) : [])].join("|");
  useEffect(() => {
    if (!ask) return;
    const stop = new AbortController();
    cheapest(ask.split("|"), stop.signal).then(o => { if (!stop.signal.aborted) { setOffers(o); setFailed(false); } }).catch(() => { if (!stop.signal.aborted) setFailed(true); });
    return () => stop.abort();
  }, [ask, tries]);

  const lead = idea.copy ? 0 : offers?.get(idea.name)?.price ?? 0;
  const swaps = useMemo(() => (budget && offers ? buysFor(draft, candidates, n => offers.get(n)?.price, Math.max(0, budget - lead), idea.colors.length) : []), [draft, candidates, offers, budget, lead, idea.colors]);
  const cards = useMemo(() => withBuys(draft, swaps), [draft, swaps]), text = draftText(idea, cards), cost = lead + swaps.reduce((n, s) => n + s.price, 0), toBuy = swaps.length + (idea.copy ? 0 : 1);
  const total = cards.reduce((n, c) => n + c.qty, 0) + 1, short = idea.name.split(" // ")[0].split(",")[0], link = (n: string) => <a href={`https://scryfall.com/search?q=${encodeURIComponent(`!"${n}"`)}`} target="_blank" rel="noopener noreferrer" className="hover:underline underline-offset-2">{n}</a>;
  if (making) return <DeckEditor draft={{ name: short, commander: idea.name, decklist: text }} onClose={() => setMaking(null)} onSaved={d => router.push(making === "order" ? `/collection/order?deck=${encodeURIComponent(d.id)}` : `/decks/${d.id}`)} />;
  return (
    <Dialog title={idea.name.split(" // ")[0]} wide onClose={onClose} footer={<div className="flex flex-wrap justify-end gap-2"><CopyButton text={text} /><button type="button" onClick={() => setMaking("deck")} className={toBuy ? neutralBtn : primaryBtn}><Plus className="w-4 h-4" aria-hidden /> Add to Deck Hub</button>{toBuy > 0 && <button type="button" onClick={() => setMaking("order")} className={primaryBtn}><ShoppingCart className="w-4 h-4" aria-hidden /> Add it, then order</button>}</div>}>
      <p className="text-lg font-semibold">A first draft from your cards</p>
      <p className={`max-w-prose ${soft}`}>{total < 100 ? `This only fills ${total} of 100.` : toBuy ? `100 cards, ${toBuy} of them to buy.` : "100 cards, all yours except for basic lands you may need."} It hasn&apos;t been tried, so go through it before you play.</p>
      <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-2">
        <label className="block"><span className="block text-sm font-semibold mb-1.5">Buy cards to make it better</span><select value={String(budget)} onChange={e => setBudget(Number(e.target.value))} className={`${inputCls} min-h-11 w-auto`}>{BUDGETS.map(([n, label]) => <option key={label} value={String(n)}>{label}</option>)}</select></label>
        {buying && <label className="flex items-center gap-2 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={changers} onChange={e => setChangers(e.target.checked)} /> Suggest Game Changers too</label>}
      </div>
      {(buying || !idea.copy) && (
        <section aria-live="polite" className="mt-4 rounded-2xl border border-paper-200 dark:border-paper-800 p-4">
          {failed && !offers ? <p className="flex flex-wrap items-center gap-3">Scryfall didn&apos;t answer, so there are no prices to go by. <button type="button" onClick={() => { setFailed(false); setTries(n => n + 1); }} className={neutralBtn}>Try again</button></p>
            : !offers ? <Wait>Looking up prices…</Wait>
            : <>
                <h3 className="font-semibold tabular-nums">{toBuy ? `Buy ${plural(toBuy, "card")}, about ${formatPrice(cost)}` : "Nothing in that budget would clearly make it better."}</h3>
                {!idea.copy && budget > 0 && lead > budget && <p className={`text-sm ${soft}`}>The commander alone is over your budget.</p>}
                <ul className="mt-1 divide-y divide-paper-100 dark:divide-paper-800">
                  {!idea.copy && <li className="flex justify-between gap-3 py-1.5"><span className="min-w-0">{link(idea.name)}<span className={`block text-xs ${soft}`}>The commander</span></span><span className="shrink-0 tabular-nums">{lead ? formatPrice(lead) : "No price"}</span></li>}
                  {[...swaps].sort((a, b) => b.price - a.price).map(s => <li key={s.card.name} className="flex justify-between gap-3 py-1.5"><span className="min-w-0">{link(s.card.name)}<span className={`block text-xs ${soft}`}>{s.card.group}{s.out && `, instead of ${isBasic(s.out) ? `a ${s.out}` : s.out}`}</span></span><span className="shrink-0 tabular-nums">{formatPrice(s.price)}</span></li>)}
                </ul>
                {toBuy > 0 && <p className={`mt-2 text-xs ${soft}`}>At the cheapest printing of each on TCGplayer. Order cards works out where to buy them.</p>}
              </>}
        </section>
      )}
      <div className="mt-5 sm:columns-2 gap-8">
        {DRAFT_GROUPS.map(g => { const l = cards.filter(c => c.group === g); return l.length > 0 && (
          <section key={g} className="mb-5 break-inside-avoid-column">
            <h3 className="font-semibold">{g} <span className={`font-normal tabular-nums ${soft}`}>({l.reduce((n, c) => n + c.qty, 0)})</span></h3>
            <ul className="text-sm mt-1 space-y-0.5">{l.map(c => <li key={c.name}>{c.qty > 1 && `${c.qty} `}{link(c.name)}{c.buy !== undefined && <span className="ml-1.5 px-1.5 py-0.5 rounded text-xs font-medium bg-sakura-100 dark:bg-sakura-900/40">Buy</span>}</li>)}</ul>
          </section>
        ); })}
      </div>
    </Dialog>
  );
}

function Precons({ file, pool, store, text, onText }: { file: PreconFile; pool: Map<string, Mine>; store: CollectionStore; text: string; onText: (s: string) => void }) {
  const all = useMemo(() => matchPrecons(file, pool), [file, pool]);
  const [most, setMost] = useState(PAGE), [open, setOpen] = useState<PreconMatch | null>(null);
  const q = text.trim().toLowerCase(), list = all.filter(p => !q || [p.name, p.set, ...p.commanders].some(s => s.toLowerCase().includes(q)));
  return (
    <>
      <p className={`max-w-prose mb-4 ${soft}`}>All {all.length} Commander precons, the ones you have the most of first. Basic lands count as yours.</p>
      <input type="search" aria-label="Find a precon" value={text} onChange={e => { onText(e.target.value); setMost(PAGE); }} placeholder="A precon, commander or set code" className={`${inputCls} max-w-xs mb-4`} />
      {!list.length && <p className={soft}>No precon matches.</p>}
      <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {list.slice(0, most).map(p => (
          <li key={p.id}>
            <button type="button" onClick={() => setOpen(p)} className={tile}>
              <Picture id={p.image} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-snug">{p.name}</span>
                <span className={`block text-sm ${soft}`}>{p.commanders.map(c => c.split(" // ")[0]).join(" and ")}, {p.date.slice(0, 4)}</span>
                <span className="block mt-1 text-sm tabular-nums">You have {p.have} of {p.total}</span>
                <Bar have={p.have} total={p.total} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {list.length > most && <button type="button" onClick={() => setMost(n => n + PAGE)} className={`${neutralBtn} mt-5`}>Show more ({list.length - most} left)</button>}
      {open && <MissingDialog title={open.name} have={open.have} total={open.total} missing={open.missing} store={store} onClose={() => setOpen(null)} />}
    </>
  );
}

/** What is missing from a precon, and what that costs at the cheapest printing of each card. */
function MissingDialog({ title, have, total, missing, store, onClose }: { title: string; have: number; total: number; missing: Short[]; store: CollectionStore; onClose: () => void }) {
  const [offers, setOffers] = useState<Map<string, Offer> | null>(null), [failed, setFailed] = useState(false), [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    cheapest(missing.map(m => m.name), stop.signal).then(setOffers).catch(() => { if (!stop.signal.aborted) setFailed(true); });
    return () => stop.abort();
  }, [missing]);
  const price = (m: Short) => offers?.get(m.name)?.price, cost = missing.reduce((n, m) => n + (price(m) ?? 0) * m.qty, 0), unpriced = missing.some(m => price(m) === undefined);
  const save = () => {
    const binders = store.binders ?? [], name = `${title}: to buy`.slice(0, 80), same = binders.find(b => b.binder.toLowerCase() === name.toLowerCase()), id = same?.id ?? newBinderId(name, binders.map(b => b.id));
    const cards = missing.flatMap((m): CollectionCard[] => { const o = offers?.get(m.name); return o ? [{ id: o.print.id, n: o.print.n, s: o.print.s, sn: o.print.sn, cn: o.print.cn, r: o.print.r, q: m.qty, a: todayDate(), f: o.f }] : []; });
    // Made again each time, so asking twice doesn't double it
    setError(store.change([...(same ? [{ op: "delete" as const, id, moveTo: null }] : []), { op: "create", id, name, kind: "list" }, { op: "add", to: id, cards }], `${plural(cards.reduce((n, c) => n + c.q, 0), "card")} on the list ${name}`));
  };
  return (
    <Dialog title={title} wide onClose={onClose} footer={missing.length > 0 ? <div className="flex flex-wrap items-center justify-end gap-2"><CopyButton text={missing.map(m => `${m.qty} ${m.name}`).join("\n")} label="Copy what's missing" /><button type="button" disabled={!offers} onClick={save} className={primaryBtn}><ListPlus className="w-4 h-4" aria-hidden /> Save as a list</button></div> : undefined}>
      <p className="text-lg font-semibold">You have {have} of {plural(total, "card")}.</p>
      {missing.length > 0 && <p aria-live="polite">{offers ? `The ${total - have} missing cost about ${formatPrice(cost)} today, at the cheapest printing of each${unpriced ? ", not counting cards without a price" : ""}.` : failed ? "Scryfall didn't answer, so there are no prices just now." : "Looking up prices…"}</p>}
      {error && <Problem>{error}</Problem>}
      <div className="my-3 empty:hidden"><StoreNotice store={store} /></div>
      <ul className="divide-y divide-paper-100 dark:divide-paper-800">
        {[...missing].sort((a, b) => (price(b) ?? 0) * b.qty - (price(a) ?? 0) * a.qty || a.name.localeCompare(b.name)).map(m => <li key={m.name} className="flex justify-between gap-3 py-2"><span className="min-w-0 truncate">{m.qty > 1 && `${m.qty} `}{m.name}</span>{offers && <span className="shrink-0 tabular-nums">{price(m) === undefined ? "No price" : formatPrice(price(m)! * m.qty)}</span>}</li>)}
      </ul>
    </Dialog>
  );
}

function MyDecks({ load, binders, otherDecks }: { load: () => Promise<Deck[]>; binders: CollectionBinder[]; otherDecks: boolean }) {
  const [decks, setDecks] = useState<Deck[] | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => { let gone = false; load().then(d => { if (!gone) setDecks(d); }, () => { if (!gone) setFailed(true); }); return () => { gone = true; }; }, [load]);
  const list = useMemo(() => (decks ?? []).filter(d => d.cards?.length).map(d => {
    const need = d.cards.filter(c => c.board !== "sideboard" && !isBasic(c.name)), total = need.reduce((n, c) => n + c.qty, 0);
    const missing = findCopies(need.map(c => ({ name: c.name, qty: c.qty, id: c.printing, foil: c.foil })), binders, d.name, { exact: false, otherDecks }).reduce((n, c) => n + c.missing, 0);
    return { d, total, have: total - missing };
  }).sort((a, b) => b.have / b.total - a.have / a.total || a.d.name.localeCompare(b.d.name)), [decks, binders, otherDecks]);
  if (failed) return <Problem>Your decks couldn&apos;t be loaded. Reload to try again.</Problem>;
  if (!decks) return <Wait>Loading your decks…</Wait>;
  return (
    <>
      <p className={`max-w-prose mb-4 ${soft}`}>The decks on your Deck Hub, in any printing. Basic lands aren&apos;t counted. Open one and choose My copies to see what&apos;s missing or gather its cards.</p>
      <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {list.map(({ d, have, total }) => (
          <li key={d.id}>
            <Link href={`/decks/${encodeURIComponent(d.id)}`} className={tile}>
              <Picture id={d.cards.find(c => c.board === "commander")?.printing} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-snug">{d.name}</span>
                <span className={`block text-sm ${soft}`}>{d.commander ?? d.format}</span>
                <span className="block mt-1 text-sm tabular-nums">{have === total ? `You have all ${total}` : `You have ${have} of ${total}`}</span>
                <Bar have={have} total={total} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
