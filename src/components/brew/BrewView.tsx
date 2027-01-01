"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, CircleCheck, ExternalLink, ListChecks, Loader2, MoreHorizontal, Undo2, X } from "lucide-react";
import { addCards, brewCard, brewText, hubDeck, haves, lead, missingOf, setCard, shelfOf, haveKey, stockOf, tally, type BrewCard, type Package } from "@/lib/brew";
import { cardKey } from "@/lib/cardName";
import { formatPrice } from "@/lib/cardPrices";
import type { Card } from "@/lib/cardSearch";
import { rulesFor } from "@/lib/deckCheck";
import { deckBinder } from "@/lib/deckCopies";
import { DECK_FORMATS, deckBracket, isCommanderDeck, newDeckId, parseDecklist, requestBracketEstimate, type Deck } from "@/lib/decks";
import { keepLast, lastSeen } from "@/lib/lastSeen";
import { swapped } from "@/lib/upgrades";
import { track } from "@/lib/usage";
import { priced, printsOf, utcDay, MAX_WANTS, type Want } from "@/lib/wants";
import { useDeckCheck } from "../deckcheck/useDeckCheck";
import { PracticeHands } from "../hands/PracticeHands";
import { useCollection, type CollectionApi } from "../collection/useCollection";
import { Dialog, Problem, plural, todayDate } from "../collection/ui";
import { useFacts } from "../build/useFile";
import { HistoryError } from "../decks/historyApi";
import { dangerBtn, inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import type { BuyingApi } from "../order/useBuyingApi";
import { search as askPrints } from "../wants/WantDialog";
import type { WantsApi } from "../wants/useWantsApi";
import { ShareDeck, ShareNote, useDeckShares } from "../shared/ShareDeck";
import { PickCommander } from "./BrewList";
import { CardDialog } from "./CardDialog";
import { DeckPane, type PaneView } from "./DeckPane";
import { Finder, NO_SEARCH, type Search } from "./Finder";
import { EditPackage, PackageShelf } from "./Packages";
import { Suggestions } from "./Suggestions";
import { ToBuy } from "./ToBuy";
import { Upgrades } from "./Upgrades";
import { AimDialog, AimPanel, useBracketCheck } from "./Aim";
import { askedFor, cardsByName, fromHub, fromLines, knownCard, priceOf } from "./cardsByName";
import { frontOf, panelCls, soft } from "./parts";
import { dropBrew, useBrew } from "./useBrew";
import { DECKS_FAILED, useInDecks } from "./useInDecks";
import type { BrewApi } from "./useBrewApi";

const TABS = [["deck", "Deck"], ["find", "Find cards"], ["ideas", "Suggestions"], ["swaps", "Upgrades"], ["packages", "Packages"], ["buy", "To buy"]] as const;
type Tab = (typeof TABS)[number][0];
type Sheet = "aim" | "more" | "hands" | "paste" | "publish" | "commander" | "delete" | "share";

const NONE: BrewCard[] = [];
/** Build a deck: its cards on one side, ways to find more on the other. On a phone they take turns. */
export function BrewView({ id, api, cards: cardsApi, wantsApi, buying }: { id: string; api: BrewApi; cards: CollectionApi; wantsApi: WantsApi; buying: BuyingApi }) {
  const router = useRouter(), store = useBrew(api, id), { brew, change, edit } = store, { binders: kept, loadError } = useCollection(cardsApi), placed = useInDecks(api.hub.load, kept, brew?.deckId), { binders } = placed;
  const [tab, setTab] = useState<Tab>("deck"), [view, setView] = useState<PaneView>(() => lastSeen<PaneView>("brew-view") ?? { by: "category", as: "list" }), [search, setSearch] = useState<Search>(NO_SEARCH);
  const [open, setOpen] = useState<{ name: string; board: BrewCard["board"] } | null>(null), [sheet, setSheet] = useState<Sheet | null>(null), [pack, setPack] = useState<BrewCard | null>(null);
  const [said, setSaid] = useState<{ text: string; undo: boolean; n: number } | null>(null), [missed, setMissed] = useState<string[]>([]);
  const [packages, setPackages] = useState<Package[] | null>(null), [wants, setWants] = useState<Want[] | null>(null), [, setPriced] = useState(0);

  useEffect(() => {
    let live = true;
    api.packages.load().then(l => { if (live) setPackages(l); }, () => { if (live) setPackages([]); });
    wantsApi.load().then(l => { if (live) setWants(l); }, () => { /* the want buttons stay off */ });
    try { const m = sessionStorage.getItem("ccs-brew-missed"); if (m) { sessionStorage.removeItem("ccs-brew-missed"); setMissed(JSON.parse(m)); } } catch { /* nothing to say */ }
    try { if (sessionStorage.getItem("ccs-brew-tab") === "swaps") setTab("swaps"); sessionStorage.removeItem("ccs-brew-tab"); } catch { /* it opens on the deck */ }
    return () => { live = false; };
  }, [api, wantsApi]);
  useEffect(() => { if (!said) return; const t = setTimeout(() => setSaid(null), 6000); return () => clearTimeout(t); }, [said]);

  const sharing = useDeckShares(), shared = sharing.shares?.find(s => s.brew === id);
  const list = brew?.cards, name = brew?.name ?? "";
  const shelf = useMemo(() => (binders ? shelfOf(binders, name) : null), [binders, name]), have = useMemo(() => (binders && list ? haves(list, binders, name) : null), [binders, list, name]);
  const need = useMemo(() => (have ? missingOf(have) : null), [have]);
  // What is missing, and what is wished for, at the cheapest printing of each
  // The deck it was saved to may have been changed there since
  const deckId = brew?.deckId, [hub, setHub] = useState<Deck | null>(null), [pulling, setPulling] = useState(false);
  useEffect(() => { if (!deckId) return; let live = true; api.hub.one(deckId).then(d => { if (live) setHub(d); }, () => { /* it is asked again when saving */ }); return () => { live = false; }; }, [api, deckId]);
  const toPrice = have ? [...have.values()].filter(h => h.missing).map(h => h.card.name).filter(n => !askedFor(n)).join("|") : "";
  useEffect(() => {
    if (!toPrice) return;
    const stop = new AbortController(), t = setTimeout(() => void cardsByName(toPrice.split("|"), stop.signal).then(() => { if (!stop.signal.aborted) setPriced(n => n + 1); }, () => { /* shown as missing, without a price */ }), 400);
    return () => { clearTimeout(t); stop.abort(); };
  }, [toPrice]);
  const price = (n: string) => priceOf(knownCard(n));

  // Checked once it has been left alone for a moment
  const [settled, setSettled] = useState<Deck | null>(null);
  useEffect(() => { if (!brew) return; const t = setTimeout(() => setSettled({ ...brew, thumbnail: "", colors: [] }), 1000); return () => clearTimeout(t); }, [brew]);
  const checked = useDeckCheck(settled?.cards.length ? settled : null), check = useBracketCheck(brew?.cards ?? NONE, !!brew?.aim && isCommanderDeck(brew)), facts = useFacts(!!brew?.themes?.length || sheet === "aim");

  const tell = useCallback((text: string, undo = true) => setSaid(s => ({ text, undo, n: (s?.n ?? 0) + 1 })), []);
  const put = useCallback((add: BrewCard[], what?: string) => {
    if (!brew) return;
    const r = addCards(brew.cards, add, brew.format);
    if (!r.added.length) return tell(add.length === 1 ? `${frontOf(add[0].name)} is in the deck already` : "Those are all in the deck already", false);
    const text = what ?? (r.added.length === 1 ? `${frontOf(r.added[0].name)} added` : `${plural(r.added.length, "card")} added`);
    change(r.cards, text); tell(text);
  }, [brew, change, tell]);
  const addCard = (c: Card, maybe?: boolean) => { put([brewCard(c, { copy: stockOf(shelf, c.name)?.copy, board: maybe ? "sideboard" : "main" })], maybe ? `${frontOf(c.name)} is on the maybeboard` : undefined); track("deck builder", { did: "add", from: tab, maybe: !!maybe }); };

  if (!brew) return (
    <>
      <Link href="/decks/brew" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Decks I&apos;m building</Link>
      <div className="mt-4">{store.step === "gone" ? <p>This deck isn&apos;t here anymore.</p> : store.step === "failed" ? <Problem>The deck couldn&apos;t be loaded. Check your connection and reload.</Problem> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Opening the deck…</p>}</div>
    </>
  );

  const t = tally(brew.cards), rules = rulesFor(brew.format, t.size), sum = (l: { missing: number }[]) => l.reduce((n, x) => n + x.missing, 0), none = need ? sum(need.none) : 0, busy = need ? sum(need.busy) : 0;
  // Said once every card was looked up, so it doesn't start too low and climb
  const cost = need && !toPrice ? [...need.none, ...need.busy].reduce((n, h) => n + (price(h.card.name) ?? 0) * h.missing, 0) : 0;
  const boss = brew.cards.filter(c => c.board === "commander"), one = isCommanderDeck(brew), card = open && brew.cards.find(c => c.board === open.board && cardKey(c.name) === cardKey(open.name)), side = tab === "deck" ? "find" : tab;
  const problems = checked.step === "done" ? checked.check.problems.filter(p => !/ short$/.test(p.title) && p.title !== "No commander") : [], bracket = brew.cards.length ? deckBracket({ ...brew, thumbnail: "", colors: [] }) : null;
  // What is in other places than the deck's own, to go and get
  const place = binders && deckBinder(binders, name)?.binder, away = [...have?.values() ?? []].filter(h => !one || h.card.board !== "sideboard").flatMap(h => h.at.filter(a => a.binder !== place)), loose = away.reduce((n, a) => n + a.q, 0), homes = new Set(away.map(a => a.binder)).size, pullList = `/collection/pull?brew=${encodeURIComponent(brew.id)}`;
  const remove = (c: BrewCard) => { const text = `${frontOf(c.name)} taken out`; change(setCard(brew.cards, c, { qty: 0 }), text); tell(text); if (open) setOpen(null); };
  const savePack = async (p: Package) => {
    try { await api.packages.save(p); } catch { return "That couldn't be saved. Try again in a moment."; }
    setPackages(l => [...(l ?? []).filter(x => x.id !== p.id), p].sort((a, b) => a.name.localeCompare(b.name))); tell(`Saved to ${p.name}`, false); setPack(null);
    return null;
  };
  const intoPack = (c: BrewCard, to: string) => {
    const mine = { ...c, board: "main" as const };
    if (to === "new") { setOpen(null); return setPack(mine); }
    const p = packages?.find(x => x.id === to);
    if (!p) return;
    if (p.cards.some(x => cardKey(x.name) === cardKey(c.name))) return tell(`${frontOf(c.name)} is in ${p.name} already`, false);
    void savePack({ ...p, cards: [...p.cards, mine], at: new Date().toISOString() }).then(e => { if (e) tell(e, false); });
  };
  const wantOne = async (c: BrewCard, q: number): Promise<string | null> => {
    if (!wants) return "Your want list hasn't loaded. Try again in a moment.";
    if (wants.length >= MAX_WANTS) return `The want list holds ${MAX_WANTS} cards.`;
    try {
      const prints = await printsOf([c.o], askPrints), w = priced({ id: crypto.randomUUID(), n: c.name, o: c.o, img: c.printing, q: Math.min(q, 99), a: todayDate() }, prints.get(c.o) ?? [], utcDay()).want;
      await wantsApi.save([w]); setWants([...wants, w]); return null;
    } catch { return "That couldn't be saved. Try again in a moment."; }
  };

  const pull = async () => {
    setPulling(true);
    try { const r = await fromHub(hub!), text = "The cards on the Deck Hub are here now"; change([...r.cards, ...(one ? brew.cards.filter(c => c.board === "sideboard" && !r.cards.some(x => x.name === c.name)) : [])], text); edit({ synced: hub!.updatedAt }); setMissed(r.missed); tell(text); }
    catch { tell("Scryfall didn't answer. Try again in a moment.", false); } finally { setPulling(false); }
  };

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <Link href="/decks/brew" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Decks I&apos;m building</Link>
        <span role="status" className={`text-sm ${store.state === "failed" ? "text-red-700 dark:text-red-300" : soft}`}>{store.state === "failed" ? <>Not saved yet. <button type="button" onClick={() => void store.save()} className="font-semibold underline underline-offset-2">Try again</button></> : store.state === "saving" ? "Saving…" : ""}</span>
      </div>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 mt-1 mb-4">
        <div className="min-w-0 flex-1 basis-64">
          <input key={brew.name} aria-label="Name of the deck" defaultValue={brew.name} maxLength={80} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={e => { const n = e.target.value.trim(); if (n && n !== brew.name) edit({ name: n }); else e.target.value = brew.name; }}
            className="w-full text-2xl sm:text-3xl font-brand font-bold bg-transparent rounded-lg -ml-2 px-2 py-0.5 border border-transparent hover:border-paper-300 dark:hover:border-paper-700 focus:border-sakura-500 focus:outline-none" />
          <p className="text-sm tabular-nums mt-1">
            <strong>{rules ? `${t.size} of ${rules.size}` : t.size} cards</strong>{t.maybe > 0 && `, ${t.maybe} ${one ? "maybe" : "in the sideboard"}`}
            {need && t.size > 0 && (none || busy ? <>. <button type="button" onClick={() => setTab("buy")} className="font-semibold underline underline-offset-2">{[none && `${none} to get`, busy && `${busy} in other decks`].filter(Boolean).join(", ")}{cost > 0 && `, about ${formatPrice(cost)}`}</button></> : ". You have them all.")}
          </p>
          {shared && <button type="button" onClick={() => setSheet("share")} className="mr-5 inline-flex items-center min-h-11 text-sm font-semibold underline underline-offset-2"><ShareNote share={shared} /></button>}
          {loose > 0 && <Link href={pullList} className="inline-flex items-center gap-1.5 min-h-11 text-sm font-semibold underline underline-offset-2"><ListChecks className="w-4 h-4" aria-hidden /> Pull {loose === 1 ? "the card" : `the ${loose}`} you have from {homes === 1 ? "its binder" : `${homes} binders`}</Link>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!store.last} title={store.last ?? undefined} onClick={() => { store.undo(); setSaid(null); }} className={neutralBtn}><Undo2 className="w-4 h-4" aria-hidden /> Undo</button>
          <button type="button" onClick={() => setSheet("more")} className={neutralBtn}><MoreHorizontal className="w-4 h-4" aria-hidden /> More</button>
          <button type="button" disabled={!brew.cards.length} onClick={() => setSheet("publish")} className={primaryBtn}>Save to Deck Hub</button>
        </div>
      </header>
      {missed.length > 0 && <div role="alert" className={`mb-4 p-4 flex items-start justify-between gap-3 ${panelCls}`}><p className="text-sm"><strong>{plural(missed.length, "line")} couldn&apos;t be found and {missed.length === 1 ? "was" : "were"} left out:</strong> {missed.join(", ")}</p><button type="button" aria-label="Dismiss" onClick={() => setMissed([])} className="p-1"><X className="w-4 h-4" aria-hidden /></button></div>}
      {hub && hub.id === brew.deckId && hub.updatedAt !== brew.synced && <div className={`mb-4 p-4 flex flex-wrap items-center justify-between gap-3 ${panelCls}`}><p className="text-sm max-w-prose">The deck on your Deck Hub was changed after you last worked on it here.</p><div className="flex gap-2"><button type="button" disabled={pulling} onClick={() => void pull()} className={neutralBtn}>{pulling && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Use the cards it has now</button><button type="button" onClick={() => edit({ synced: hub.updatedAt })} className={quietBtn}>Keep these</button></div></div>}
      {placed.failed && <div className="mb-4"><Problem>{DECKS_FAILED}</Problem></div>}
      {loadError && !kept && <div className="mb-4"><Problem>Your collection couldn&apos;t be loaded, so this can&apos;t say what you have. {loadError}</Problem></div>}

      <div role="group" aria-label="Show" className="sticky top-0 md:top-16 z-20 -mx-4 px-4 md:mx-0 md:px-0 py-2 mb-3 bg-paper-50/95 dark:bg-paper-950/95 overflow-x-auto lg:w-[calc(50%-1rem)] lg:ml-auto">
        <div className="flex gap-1 w-max min-w-full">{TABS.map(([v, l]) => { const on = tab === v, wide = tab === "deck" && v === "find"; return <button key={v} type="button" aria-pressed={on} onClick={() => { setTab(v); window.scrollTo({ top: Math.min(window.scrollY, 180) }); }} className={`min-h-11 px-3 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors ${v === "deck" ? "lg:hidden" : ""} ${on ? "bg-sakura-700 text-white dark:bg-sakura-300 dark:text-sakura-950" : wide ? "lg:bg-sakura-700 lg:text-white lg:dark:bg-sakura-300 lg:dark:text-sakura-950 text-paper-700 dark:text-paper-200" : "text-paper-700 dark:text-paper-200 hover:bg-paper-100 dark:hover:bg-paper-800"}`}>{l}{v === "deck" && ` ${t.size}`}{v === "buy" && none + busy > 0 && ` ${none + busy}`}</button>; })}</div>
      </div>
      <div className="grid lg:grid-cols-2 gap-8 items-start">
        <div className={tab === "deck" ? "min-w-0 lg:-mt-16" : "hidden lg:block min-w-0 lg:-mt-16"}>
          <DeckPane deck={brew} have={have} price={price} view={view} onView={v => { setView(v); keepLast("brew-view", v); }} onOpen={c => setOpen({ name: c.name, board: c.board })} onRemove={remove}>
            {one && !boss.length && <div className={`p-4 ${panelCls}`}><p className="mb-3">This deck has no commander yet. It sets which colors the search and the suggestions use.</p><button type="button" onClick={() => setSheet("commander")} className={primaryBtn}>Pick a commander</button></div>}
            {!brew.cards.length && <p className={soft}>Nothing in it yet. Find cards, add a package, or paste a list under More.</p>}
            {problems.length > 0 && (
              <section aria-label="To fix" className="rounded-2xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-paper-900 p-4">
                <h3 className="font-semibold flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden /> {problems.length === 1 ? "One thing to fix" : `${problems.length} things to fix`}</h3>
                <ul className="mt-2 space-y-2 text-sm">{problems.map(p => <li key={p.title}><strong>{p.title}.</strong> {p.detail} {p.cards.map((c, i) => <React.Fragment key={c.name}>{i > 0 && ", "}<button type="button" onClick={() => { const at = brew.cards.find(x => x.name === c.name); if (at) setOpen({ name: at.name, board: at.board }); }} className="font-medium underline underline-offset-2">{frontOf(c.name)}</button></React.Fragment>)}</li>)}</ul>
              </section>
            )}
            {one && <AimPanel deck={brew} facts={facts.data} est={check.est} failed={check.failed} onChange={() => setSheet("aim")} onOpen={c => setOpen({ name: c.name, board: c.board })} />}
            {bracket && !brew.aim && <p className={`text-sm ${soft}`} title={bracket.detail}>{bracket.label}, by its Game Changers. Saving it to your Deck Hub checks for combos too.</p>}
          </DeckPane>
        </div>
        <div className={`min-w-0 ${tab === "deck" ? "hidden lg:block" : ""}`}>
          {side === "find" && <Finder deck={brew} shelf={shelf} search={search} onSearch={setSearch} onAdd={addCard} />}
          {side === "ideas" && <Suggestions key={boss.map(c => c.name).join("|")} deck={brew} shelf={shelf} onAdd={addCard} onAddCards={put} onSearch={() => setTab("find")} />}
          {side === "swaps" && <Upgrades deck={brew} hub={hub} est={check.est} shelf={shelf} onSwap={(out, add) => { const text = `${frontOf(add.name)} in, ${frontOf(out.name)} out`; change(swapped(brew.cards, out, add, brew.format), text); tell(text); }} onCut={remove} onOpen={c => setOpen({ name: c.name, board: c.board })} onEdit={edit} onAdd={addCard} />}
          {side === "packages" && <PackageShelf api={api} packages={packages} onChange={setPackages} binders={binders} into={{ deck: brew, shelf, add: put }} />}
          {side === "buy" && <ToBuy deck={brew} have={have} wants={wants} onWants={setWants} wantsApi={wantsApi} buying={buying} />}
        </div>
      </div>

      <div aria-live="polite" className="fixed inset-x-0 bottom-4 z-40 px-4 pointer-events-none">
        {said && <div className="pointer-events-auto w-fit max-w-full mx-auto flex items-center gap-2 pl-4 pr-2 py-1.5 rounded-xl shadow-lg bg-paper-900 dark:bg-paper-100 text-paper-50 dark:text-paper-900 text-sm font-medium"><span className="py-2">{said.text}</span>{said.undo && <button type="button" onClick={() => { store.undo(); setSaid(null); }} className="px-3 py-2 rounded-lg font-semibold underline underline-offset-2">Undo</button>}<button type="button" aria-label="Dismiss" onClick={() => setSaid(null)} className="p-2"><X className="w-4 h-4" aria-hidden /></button></div>}
      </div>

      {card && <CardDialog key={haveKey(card)} card={card} format={brew.format} have={have?.get(haveKey(card))} price={price(card.name)} categories={[...new Set(brew.cards.flatMap(c => c.tags ?? []))].sort()} packages={packages ?? []} canPair={boss.length === 1} wanted={!!wants?.some(w => w.o === card.o)}
        onChange={(p, text) => { change(setCard(brew.cards, card, p), text); if (p.board) setOpen({ name: card.name, board: p.board }); }} onLead={together => { change(lead(brew.cards, card, together), `${frontOf(card.name)} leads the deck`); setOpen({ name: card.name, board: "commander" }); }}
        onRemove={() => remove(card)} onPack={to => intoPack(card, to)} onWant={() => wantOne(card, have?.get(haveKey(card))?.missing || card.qty)} onClose={() => setOpen(null)} />}
      {pack && <EditPackage start={{ name: "", cards: [pack] }} shelf={shelf} onSave={savePack} onClose={() => setPack(null)} />}
      {sheet === "more" && (
        <Dialog title="More" onClose={() => setSheet(null)}>
          <div className="space-y-5">
            <div><label className={labelCls} htmlFor="bv-format">Format</label><select id="bv-format" value={brew.format} onChange={e => { edit({ format: e.target.value }); setSearch(NO_SEARCH); }} className={inputCls}>{DECK_FORMATS.map(f => <option key={f}>{f}</option>)}</select></div>
            <div className="grid sm:grid-cols-2 gap-2">
              {one && <button type="button" onClick={() => setSheet("commander")} className={`${neutralBtn} min-h-11`}>{boss.length ? "Change the commander" : "Pick a commander"}</button>}
              <button type="button" onClick={() => setSheet("paste")} className={`${neutralBtn} min-h-11`}>Paste in a list</button>
              <button type="button" disabled={t.size < 7} onClick={() => setSheet("hands")} className={`${neutralBtn} min-h-11`}>Practice</button>
              <button type="button" onClick={() => setSheet("share")} className={`${neutralBtn} min-h-11`}>{shared ? "Link and comments" : "Share for comments"}</button>
              <CopyList text={brewText(brew.cards)} />
              <Link href={`/decks/print?brew=${encodeURIComponent(brew.id)}`} className={`${neutralBtn} min-h-11`}>Print a deck list</Link>
              {brew.deckId && <Link href={`/decks/${encodeURIComponent(brew.deckId)}`} className={`${neutralBtn} min-h-11`}>See it on the Deck Hub</Link>}
              <button type="button" onClick={() => setSheet("delete")} className={`${dangerBtn} min-h-11 justify-center`}>Delete this deck</button>
            </div>
          </div>
        </Dialog>
      )}
      {sheet === "aim" && <AimDialog deck={brew} facts={facts.data} onSave={a => { edit(a); setSheet(null); track("deck builder", { did: "aim", themes: a.themes?.length ?? 0, bracket: a.aim ?? 0 }); }} onClose={() => setSheet(null)} />}
      {sheet === "share" && <ShareDeck brew={brew.id} name={brew.name} shares={sharing} before={store.save} inDeck={n => brew.cards.some(c => cardKey(c.name) === cardKey(n))} onCard={n => { const c = brew.cards.find(x => cardKey(x.name) === cardKey(n)); if (c) { setSheet(null); setOpen({ name: c.name, board: c.board }); } }}
        onAdd={async n => { try { const c = (await cardsByName([n])).get(cardKey(n)); if (!c) return "Scryfall doesn't know a card by that name."; addCard(c); return null; } catch { return "Scryfall didn't answer. Try again in a moment."; } }} onClose={() => setSheet(null)} />}
      {sheet === "hands" && <Dialog title="Practice" wide onClose={() => setSheet(null)}><PracticeHands deck={{ ...brew, thumbnail: "", colors: [] }} /></Dialog>}
      {sheet === "paste" && <PasteDialog onRead={async text => { const lines = parseDecklist(text); if (!lines.length) return "Paste a list first, one card a line."; try { const r = await fromLines(lines, shelf); if (!r.cards.length) return "None of those are cards Scryfall knows."; put(r.cards); setMissed(r.missed); setSheet(null); return null; } catch { return "Scryfall didn't answer. Try again in a moment."; } }} onClose={() => setSheet(null)} />}
      {sheet === "commander" && <Dialog title="Pick a commander" wide onClose={() => setSheet(null)}><PickCommander value={null} owned={null} start="any" brawl={brew.format === "Brawl"} onPick={c => {
        const at = brew.cards.find(x => cardKey(x.name) === cardKey(c.name)), base = at ? brew.cards : [...brew.cards, brewCard(c, { copy: stockOf(shelf, c.name)?.copy })], text = `${frontOf(c.name)} leads the deck`;
        change(lead(base, at ?? { name: c.name, board: "main" }, false), text); tell(text); setSearch(NO_SEARCH); setSheet(null);
      }} /></Dialog>}
      {sheet === "delete" && <Dialog title="Delete this deck?" onClose={() => setSheet(null)} footer={<div className="flex justify-end gap-2"><button type="button" onClick={() => setSheet(null)} className={neutralBtn}>Keep it</button><button type="button" onClick={() => void (shared ? sharing.stop(brew.id) : Promise.resolve()).then(() => api.brews.remove(brew.id)).then(() => { dropBrew(brew.id); router.push("/decks/brew"); }, () => { tell("It couldn't be deleted. Try again in a moment.", false); setSheet(null); })} className={dangerBtn}>Delete it</button></div>}><p>{brew.name} goes from the decks you&apos;re building, and can&apos;t be brought back.{shared && " Its link stops working and the comments go too."}{brew.deckId && " The one on your Deck Hub stays."} Your collection isn&apos;t touched.</p></Dialog>}
      {sheet === "publish" && <Publish api={api} deck={{ ...brew, thumbnail: "", colors: [] }} build={was => hubDeck(brew, was)} missing={none + busy} pullList={loose > 0 ? pullList : null} short={rules ? rules.size - t.size : 0} hubId={brew.deckId} onDone={(deckId, synced) => { edit({ deckId, synced }); setHub(null); track("deck builder", { did: "saved to hub", cards: t.size }); }} onClose={() => setSheet(null)} />}
    </>
  );
}

function CopyList({ text }: { text: string }) {
  const [done, setDone] = useState<"yes" | "no" | null>(null);
  return <button type="button" onClick={() => void navigator.clipboard.writeText(text).then(() => setDone("yes"), () => setDone("no")).finally(() => setTimeout(() => setDone(null), 2000))} className={`${neutralBtn} min-h-11`}>{done === "yes" ? "Copied" : done === "no" ? "Couldn't copy" : "Copy the list"}</button>;
}

function PasteDialog({ onRead, onClose }: { onRead: (text: string) => Promise<string | null>; onClose: () => void }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  return (
    <Dialog title="Paste in a list" onClose={onClose} footer={<div className="flex justify-end"><button type="button" disabled={busy || !text.trim()} onClick={async () => { setBusy(true); setError(null); const e = await onRead(text); if (e) { setError(e); setBusy(false); } }} className={primaryBtn}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Add these cards</button></div>}>
      <label className={labelCls} htmlFor="ps-list">Cards, one a line</label>
      <textarea id="ps-list" rows={12} value={text} onChange={e => setText(e.target.value)} placeholder={"1 Sol Ring\n1 Arcane Signet"} className={`${inputCls} font-mono text-sm`} />
      <p className={`mt-1.5 text-sm ${soft}`}>They join what is in the deck. Lines under Sideboard or Maybeboard go to the maybeboard.</p>
      {error && <div className="mt-3"><Problem>{error}</Problem></div>}
    </Dialog>
  );
}

/** Put the deck on the Deck Hub, or bring the one there up to date */
function Publish({ api, deck, build, missing, pullList, short, hubId, onDone, onClose }: { api: BrewApi; deck: Deck; build: (was?: Deck) => ReturnType<typeof hubDeck>; missing: number; pullList: string | null; short: number; hubId?: string; onDone: (id: string, at: string) => void; onClose: () => void }) {
  const [step, setStep] = useState<"ask" | "busy" | "done">("ask"), [error, setError] = useState<string | null>(null), [id, setId] = useState(hubId ?? "");
  const save = async () => {
    setStep("busy"); setError(null);
    try {
      const was = hubId ? await api.hub.one(hubId) : null, next = build(was ?? undefined), to = was?.id ?? newDeckId(next.name), at = new Date().toISOString();
      const bracketEstimate = isCommanderDeck(deck) ? await requestBracketEstimate(next.cards) ?? undefined : undefined;
      // An estimate for the cards it had before would be wrong now
      await api.hub.save(to, { ...next, ...(bracketEstimate ? { bracketEstimate } : {}), createdAt: was?.createdAt ?? at, updatedAt: at }, [...(was && !bracketEstimate ? ["bracketEstimate" as const] : []), ...(was && !next.commander ? ["commander" as const] : [])]);
      setId(to); onDone(to, at); setStep("done");
    } catch (e) { setError(e instanceof HistoryError ? e.message : /permission|insufficient/i.test(String(e)) ? "Saving was refused. Make sure you're signed in with your own account." : "That couldn't be saved. Try again in a moment."); setStep("ask"); }
  };
  if (step === "done") return (
    <Dialog title="On your Deck Hub" onClose={onClose} footer={<div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={onClose} className={neutralBtn}>Keep building</button><Link href={`/decks/${encodeURIComponent(id)}`} className={pullList ? neutralBtn : primaryBtn}>See it there <ExternalLink className="w-4 h-4" aria-hidden /></Link>{pullList && <Link href={pullList} className={primaryBtn}><ListChecks className="w-4 h-4" aria-hidden /> Pull its cards</Link>}</div>}>
      <p className="flex items-start gap-2"><CircleCheck className="w-5 h-5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden /><span>{deck.name} is saved there. {pullList && "The pull list shows which binder each card is in. "}While it&apos;s together, other decks see its cards as taken.</span></p>
    </Dialog>
  );
  return (
    <Dialog title="Save to Deck Hub" onClose={onClose} footer={<div className="flex justify-end"><button type="button" disabled={step === "busy"} onClick={() => void save()} className={primaryBtn}>{step === "busy" && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} {hubId ? "Update it" : "Save it"}</button></div>}>
      <div className="space-y-3 max-w-prose">
        <p>{hubId ? "The deck on your Deck Hub gets these cards. Its description, guide, primer and pods stay, and the version before is kept in its history." : "It goes with your other decks, where anyone with the link can see it."}</p>
        {short > 0 && <p>It is still {plural(short, "card")} short.</p>}
        {missing > 0 && <p>{plural(missing, "card")} in it {missing === 1 ? "isn't" : "aren't"} free yet. That&apos;s fine, you can get {missing === 1 ? "it" : "them"} later.</p>}
        {isCommanderDeck(deck) && deck.cards.some(c => c.board === "sideboard") && <p>The maybeboard stays here.</p>}
        {error && <Problem>{error}</Problem>}
      </div>
    </Dialog>
  );
}
