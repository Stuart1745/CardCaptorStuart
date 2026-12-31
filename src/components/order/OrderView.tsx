"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ExternalLink, Loader2, PackageCheck, ListChecks, PackageOpen, Search, Share2, ShoppingCart, SlidersHorizontal, Store } from "lucide-react";
import { formatPrice } from "@/lib/cardPrices";
import { isList } from "@/lib/collection";
import { inDecks } from "@/lib/deckPlaces";
import type { Deck } from "@/lib/decks";
import {
  GRADE_SAYS, START_BUYING, WORST, arrive, cardsOf, cartLink, costOf, isOpen, kingdomLinks, lineSays, listText, localOffers, massEntries, offerSays, offersFor, orderOf, planOrder, waiting, worstSays,
  type Buy, type BuyRules, type Line, type MassEntry, type Offer, type Order, type StoreId,
} from "@/lib/shopping";
import { SHELF_MINUTES, type Listing, type Shop } from "@/lib/storeStock";
import { track } from "@/lib/usage";
import { atTarget, priced, sameWhich, utcDay, type Want } from "@/lib/wants";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { StoreNotice } from "../collection/StoreNotice";
import { Problem, cardImage, plural, todayDate } from "../collection/ui";
import { useCollection, type CollectionApi } from "../collection/useCollection";
import { longDate } from "../collection/ValueChart";
import { ShopDialog } from "../wants/ShopPanel";
import type { WantsApi } from "../wants/useWantsApi";
import { CameDialog, ChooseDialog, LineDialog, LookDialog, OrderedDialog, RulesDialog, type StoreNames } from "./OrderDialogs";
import type { BuyingApi } from "./useBuyingApi";
import { keepDraft, readDraft, useCart, type Draft } from "./useCart";

const soft = "text-paper-600 dark:text-paper-300", pink = "text-sakura-700 dark:text-sakura-300", card = "rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900";
type Open = { kind: "line"; key: string } | { kind: "rules" } | { kind: "look" } | { kind: "choose" } | { kind: "shop" } | { kind: "ordered"; store: StoreId } | { kind: "came"; id: string };
const FAILED = "That couldn't be saved. Check your connection and try again.";

/** Buying singles: what is wanted, a list, or what a deck is missing, shared out over the stores in the owner's order. */
export function OrderView({ api, cards, wantsApi }: { api: BuyingApi; cards: CollectionApi; wantsApi: Pick<WantsApi, "load" | "save" | "remove" | "shop"> }) {
  const params = useSearchParams(), asked = params.get("deck") ? `deck:${params.get("deck")}` : params.get("list") ? `list:${params.get("list")}` : params.has("wants") ? "wants" : undefined;
  const store = useCollection(cards), { binders, change } = store;
  const [draft, setDraft] = useState<Draft>(() => readDraft(asked)), [rules, setRules] = useState<BuyRules>(START_BUYING);
  const [wants, setWants] = useState<Want[] | null>(null), [decks, setDecks] = useState<(Deck & { building?: boolean; deckId?: string })[] | null>(null), [orders, setOrders] = useState<Order[]>([]), [shop, setShop] = useState<Shop | null>(null);
  const [error, setError] = useState<string | null>(null), [said, setSaid] = useState<string | null>(null), [open, setOpen] = useState<Open | null>(null);
  /** What the local store's search found, by card name, and when */
  const [shelf, setShelf] = useState<{ found: Record<string, Listing[]>; at: number; /** Its cart was opened with these */ used?: boolean } | null>(null), [looking, setLooking] = useState<{ done: number; of: number } | null>(null);

  useEffect(() => keepDraft(draft), [draft]);
  useEffect(() => {
    let live = true;
    const bad = () => { if (live) setError("Some of this couldn't be loaded. Check your connection and reload the page."); };
    void wantsApi.load().then(l => { if (live) setWants(l); }, bad);
    void api.decks().then(l => { if (live) setDecks(l); }, bad);
    void api.orders.load().then(l => { if (live) setOrders(l); }, bad);
    void api.rules.load().then(r => { if (live) setRules(r); }, bad);
    void wantsApi.shop.load().then(s => { if (live) setShop(s); }, bad);
    return () => { live = false; };
  }, [api, wantsApi]);

  // What is in a deck that is together isn't there for another one
  const forDeck = decks?.find(d => `deck:${d.id}` === draft.from), placed = useMemo(() => (binders && decks && forDeck ? inDecks(binders, decks.filter(d => !d.building), forDeck.deckId) : binders), [binders, decks, forDeck]);
  const cart = useCart(api, draft, rules, { wants, decks, binders: placed, orders }), { lines, prints, deck } = cart;
  const names: StoreNames = { local: shop?.name ?? "Your local store", ck: "Card Kingdom", tcg: "TCGplayer" };
  const stores = rules.order.filter(s => !rules.off.includes(s) && (s !== "local" || !!shop));
  const offers = useMemo(() => new Map((lines ?? []).map((l): [string, Offer[]] => { const p = prints.get(l.o) ?? []; return [l.key, [...(shop ? localOffers(l, p, shelf?.found[l.n], shop.domain) : []), ...offersFor(l, p, cart.shelf)]]; })), [lines, prints, cart.shelf, shop, shelf]);
  const live = useMemo((): BuyRules => (shop ? rules : { ...rules, off: [...rules.off, "local"] }), [rules, shop]);
  const plan = useMemo(() => planOrder(lines ?? [], l => offers.get(l.key) ?? [], live), [lines, offers, live]);
  const only = useMemo(() => planOrder((lines ?? []).filter(l => l.at !== "none").map(l => ({ ...l, at: undefined })), l => offers.get(l.key) ?? [], { ...rules, order: ["tcg"], off: [] }), [lines, offers, rules]);

  const edit = (key: string, e: Partial<Line>) => setDraft(d => ({ ...d, edits: { ...d.edits, [key]: { ...d.edits[key], ...e } } }));
  const setFrom = (from: string) => { setSaid(null); setShelf(null); setDraft(d => ({ ...d, from, edits: {} })); if (asked) window.history.replaceState(null, "", window.location.pathname); };

  /** Which copies of a wanted card will do is part of the want, so it is saved there. The rest is for this order. */
  const saveLine = async (l: Line) => {
    setOpen(null);
    const w = l.want ? wants?.find(x => x.id === l.want) : undefined, was = lines?.find(x => x.key === l.key);
    if (!w || !was) return edit(l.key, { q: l.q, only: l.only, some: l.some, not: l.not, f: l.f, c: l.c, at: l.at });
    edit(l.key, { at: l.at });
    if (l.q === was.q && sameWhich(l, was) && l.f === was.f && l.c === was.c) return;
    const next: Want = { ...w, q: w.q + l.q - was.q, only: l.only, some: l.some, not: l.not, f: l.f, c: l.c === rules.c && !w.c ? undefined : l.c }, day = utcDay(), p = prints.get(w.o);
    // The price shown and the lowest seen belong to the copies that would do before
    const now = p && (!sameWhich(l, was) || l.f !== was.f) ? priced({ ...next, now: undefined, low: undefined, hit: undefined }, p, day).want : next;
    setWants(x => (x ?? []).map(y => (y.id === w.id ? now : y)));
    await wantsApi.save([now]).catch(() => { setWants(x => (x ?? []).map(y => (y.id === w.id ? w : y))); setError(FAILED); });
  };
  const saveRules = (r: BuyRules) => { setRules(r); setOpen(null); void api.rules.save(r).catch(() => setError(FAILED)); };

  const searchShelf = async () => {
    const ask = [...new Set((lines ?? []).filter(l => l.at !== "none").map(l => l.n))];
    if (!ask.length || looking) return;
    setLooking({ done: 0, of: ask.length }); setError(null); setSaid(null);
    const at = Date.now();
    try { setShelf({ found: await api.shelf(ask, done => setLooking({ done, of: ask.length })), at }); track("order store search", { cards: ask.length }); } catch (e) { setError(e instanceof Error ? e.message : FAILED); }
    setLooking(null);
  };
  // Prices and stock may only be shown for so long. A cart that was opened stays, so it can be marked as ordered.
  useEffect(() => {
    if (!shelf || shelf.used) return;
    const t = setTimeout(() => { setShelf(null); setSaid(`What the store had was over ${SHELF_MINUTES} minutes old. Search its shelf again.`); }, Math.max(0, shelf.at + SHELF_MINUTES * 60_000 - Date.now()));
    return () => clearTimeout(t);
  }, [shelf]);
  // From the want list's "Search its shelf": once, when the cards are in
  const [due, setDue] = useState(() => params.has("search"));
  const start = due && !!shop && !!lines && !cart.busy;
  useEffect(() => {
    if (!start) return;
    const t = setTimeout(() => { setDue(false); window.history.replaceState(null, "", window.location.pathname); void searchShelf(); }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when there is something to search for
  }, [start]);
  const share = async (l: Line[]) => {
    const text = listText(l);
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ title: "Cards I'm looking for", text });
      else { await navigator.clipboard.writeText(text); setSaid("Copied the list. Paste it in an email or message to the store."); }
    } catch (e) { if ((e as Error).name !== "AbortError") setError("This browser didn't allow sharing or copying."); }
  };

  const ordered = async (s: StoreId, picks: Buy[], paid?: number): Promise<string | null> => {
    const o = orderOf(s, names[s], picks, todayDate(), crypto.randomUUID(), paid, deck);
    try { await api.orders.save(o); } catch { return FAILED; }
    setOrders(l => [o, ...l]);
    // Wants and decks count what is on its way by themselves. A pasted list doesn't, so its cards leave it here.
    if (!deck && draft.from !== "wants") for (const l of new Set(picks.map(p => p.line))) { const left = l.q - cardsOf(picks.filter(p => p.line === l)); edit(l.key, left > 0 ? { q: left } : { at: "none" }); }
    track("order placed", { store: s, cards: cardsOf(picks) });
    setSaid(`Saved. ${plural(cardsOf(picks), "card")} from ${names[s]} will wait under On the way.`); setOpen(null);
    return null;
  };
  const keepOrder = async (o: Order) => { await api.orders.save(o); setOrders(l => l.map(x => (x.id === o.id ? o : x))); };
  const came = async (order: Order, n: number[], to: string | null): Promise<string | null> => {
    const r = arrive(order, n, todayDate());
    if (to) { const e = change([{ op: "add", to, cards: r.cards }], `Added ${plural(cardsOf(r.cards), "card")} to ${binders?.find(b => b.id === to)?.binder}`); if (e) return e; }
    try {
      await keepOrder(r.order);
      const filled = (wants ?? []).filter(w => r.wants.has(w.id)).map(w => ({ ...w, q: w.q - r.wants.get(w.id)! })), stay = filled.filter(w => w.q > 0);
      if (stay.length) await wantsApi.save(stay);
      for (const w of filled) if (w.q <= 0) await wantsApi.remove(w.id);
      setWants(l => (l ?? []).filter(w => !filled.some(f => f.id === w.id && f.q <= 0)).map(w => stay.find(s => s.id === w.id) ?? w));
    } catch { return to ? "The cards were added, but the order couldn't be marked as here. Use “They’re here, I’ll scan them” to finish it, so they aren't added twice." : FAILED; }
    setOpen(null); setSaid(to ? null : "Marked as here. Scan them in whenever you like.");
    return null;
  };
  const stopWaiting = async (o: Order): Promise<string | null> => { try { await keepOrder({ ...o, done: todayDate() }); setOpen(null); setSaid("Those cards count as still to get again."); return null; } catch { return FAILED; } };

  const waitingFor = orders.filter(isOpen), past = orders.filter(o => !isOpen(o)), lists = (binders ?? []).filter(b => isList(b) && b.cards.length > 0);
  const total = stores.reduce((n, s) => n + costOf(plan.at[s]), 0), planned = stores.reduce((n, s) => n + cardsOf(plan.at[s]), 0), tcg = costOf(only.at.tcg);
  const missed = shelf ? Object.values(shelf.found).filter(l => !l.length).length : 0;
  const unlooked = (lines ?? []).filter(l => l.at !== "none" && !l.found && !(shelf && l.n in shelf.found)), one = open?.kind === "line" ? lines?.find(l => l.key === open.key) : undefined;

  const row = (l: Line, right: React.ReactNode, under: string, img: string, q: number, link?: { url: string; where: string }) => (
    <li key={`${l.key}|${under}`} className="flex items-stretch">
      <button type="button" onClick={() => setOpen({ kind: "line", key: l.key })} className="group flex-1 min-w-0 flex items-center gap-3 pl-4 pr-2 py-2 text-left">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cardImage(img || l.img, "small")} alt="" loading="lazy" className="w-9 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
        <span className="flex-1 min-w-0"><span className="block font-medium leading-snug break-words group-hover:underline underline-offset-2">{q > 1 && <span className="tabular-nums">{q}× </span>}{l.n}</span><span className={`block text-xs ${soft}`}>{under}</span></span>
        <span className="shrink-0 font-semibold tabular-nums">{right}</span>
      </button>
      {link ? <a href={link.url} target="_blank" rel="noopener noreferrer" aria-label={`${l.n} at ${link.where}`} className={`shrink-0 grid place-items-center w-11 mr-1 ${pink}`}><ExternalLink className="w-4 h-4" aria-hidden /></a> : <span className="w-3" />}
    </li>
  );
  const massSays = (m: MassEntry) => {
    const ok = WORST.slice(0, WORST.indexOf(m.c as (typeof WORST)[number]) + 1).map(c => GRADE_SAYS[c]);
    return <>There, set Printing to <b>{m.foil ? "Foil" : "Normal"}</b> and Condition to <b>{ok.join(", ")}</b>.</>;
  };
  const actions = (s: StoreId, picks: Buy[]) => {
    const go = (url: string, text: string) => <a key={url} href={url} target="_blank" rel="noopener noreferrer" onClick={() => { track("order open", { store: s, cards: cardsOf(picks) }); if (s === "local") setShelf(x => x && { ...x, used: true }); }} className={`${primaryBtn} min-h-11`}><ShoppingCart className="w-4 h-4" aria-hidden /> {text}</a>;
    if (s === "ck") { const l = kingdomLinks(picks); return <><div className="flex flex-wrap gap-2">{l.map((x, i) => go(x.url, l.length > 1 ? `Open the deck builder, part ${i + 1}` : "Open in its deck builder"))}</div><p className={`mt-2 text-sm ${soft}`}>Your cards are filled in. Pick the edition and condition listed here for each, then add them to your cart. The arrow next to a card opens that exact one.</p></>; }
    if (s === "tcg") return <div className="space-y-3">{massEntries(picks).map(m => <div key={`${m.foil}${m.c}`}><div className="flex flex-wrap gap-2">{m.links.map((x, i) => go(x.url, `Open ${m.foil ? "foils" : "cards"} in Mass Entry${m.links.length > 1 ? `, part ${i + 1}` : ` (${m.cards})`}`))}</div><p className={`mt-1.5 text-sm ${soft}`}>{massSays(m)}</p></div>)}</div>;
    const link = shop && cartLink(shop.domain, picks);
    return link ? go(link, `Fill the cart at ${names.local}`) : null;
  };
  const storeCard = (s: StoreId) => {
    const picks = plan.at[s], open2 = s === "local" && shop && unlooked.length > 0;
    return (
      <section key={s} aria-label={names[s]} className={`${card} overflow-hidden`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 pt-4">
          <h2 className="text-lg font-semibold">{names[s]}</h2>
          {picks.length > 0 && <p className="tabular-nums"><span className={soft}>{plural(cardsOf(picks), "card")}, {s === "tcg" ? "about " : ""}</span><b>{formatPrice(costOf(picks))}</b></p>}
        </div>
        <div className="px-4 pt-2 pb-4">
          {s === "local" && shop && (
            <div className={picks.length ? "mb-4" : ""}>
              <p className={`text-sm ${soft}`}>{shelf ? `Searched at ${new Date(shelf.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}. ` : ""}{open2 ? `${plural(unlooked.length, "card")} not looked up there yet, so ${unlooked.length === 1 ? "it is" : "they are"} planned at your next store.` : lines?.length ? "Every card has been looked up." : ""}{missed > 0 && ` Shopify’s catalog of the store didn’t show ${missed === 1 ? "one of them" : `${missed} of them`}. It can leave cards out, so look those up by hand if you’d rather buy them there.`}</p>
              <div className="flex flex-wrap gap-2 mt-2">
                {lines && lines.length > 0 && <button type="button" disabled={!!looking || !!cart.busy} onClick={() => void searchShelf()} className={`${shelf ? neutralBtn : primaryBtn} min-h-11`}>{looking ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Search className="w-4 h-4" aria-hidden />} {looking ? `Searching, ${looking.done} of ${looking.of}…` : shelf ? "Search again" : "Search its shelf"}</button>}
                {lines && lines.length > 0 && <button type="button" onClick={() => setOpen({ kind: "look" })} className={`${neutralBtn} min-h-11`}>Look up by hand</button>}
                {lines && lines.length > 0 && <button type="button" onClick={() => void share(unlooked.length ? unlooked : lines)} className={`${neutralBtn} min-h-11`}><Share2 className="w-4 h-4" aria-hidden /> Send them the list</button>}
              </div>
            </div>
          )}
          {picks.length > 0 ? actions(s, picks) : s !== "local" && <p className={`text-sm ${soft}`}>Nothing planned here.</p>}
        </div>
        {picks.length > 0 && (
          <>
            <ul className="border-t border-paper-100 dark:border-paper-800 divide-y divide-paper-100 dark:divide-paper-800">
              {picks.map(p => row(p.line, p.offer.usd === undefined ? "" : formatPrice(p.offer.usd * p.q), `${offerSays(p.offer)}${s === "tcg" ? `, ${worstSays(p.line.c)}` : ""}`, p.offer.id, p.q, p.offer.u ? { url: p.offer.u, where: names[s] } : p.offer.t ? { url: `https://www.tcgplayer.com/product/${p.offer.t}`, where: names[s] } : undefined))}
            </ul>
            <div className="p-4 border-t border-paper-100 dark:border-paper-800"><button type="button" onClick={() => setOpen({ kind: "ordered", store: s })} className={`${neutralBtn} min-h-11`}><PackageCheck className="w-4 h-4" aria-hidden /> I ordered these</button></div>
          </>
        )}
      </section>
    );
  };
  const others = (title: string, about: string, l: { line: Line; q: number }[]) => l.length > 0 && (
    <section className={`${card} overflow-hidden`}><div className="px-4 py-3"><h2 className="text-lg font-semibold">{title}</h2><p className={`text-sm ${soft}`}>{about}</p></div><ul className="border-t border-paper-100 dark:border-paper-800 divide-y divide-paper-100 dark:divide-paper-800">{l.map(({ line, q }) => row(line, "", lineSays(line), "", q))}</ul></section>
  );

  return (
    <>
      <Link href="/collection/wants" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Want list</Link>
      <h1 className="text-3xl font-brand font-bold mb-5"><span className="washi">Order cards</span></h1>

      {waitingFor.length > 0 && (
        <section aria-label="On the way" className={`${card} mb-6 px-4 py-3`}>
          <h2 className="flex items-center gap-2 text-lg font-semibold"><PackageOpen className={`w-5 h-5 ${pink}`} aria-hidden /> On the way</h2>
          <ul className="divide-y divide-paper-100 dark:divide-paper-800">
            {waitingFor.map(o => {
              const n = o.lines.reduce((t, l) => t + waiting(l), 0);
              return <li key={o.id} className="flex items-center gap-3 py-2"><span className="flex-1 min-w-0">{plural(n, "card")} from {o.name}<span className={`block text-xs ${soft}`}>Ordered {longDate(o.on)}{o.deck && `, for ${o.deck}`}. {o.lines.filter(l => waiting(l) > 0).slice(0, 3).map(l => l.n).join(", ")}{o.lines.filter(l => waiting(l) > 0).length > 3 && "…"}</span></span><button type="button" disabled={!binders} onClick={() => setOpen({ kind: "came", id: o.id })} className={`${neutralBtn} min-h-11`}>It came</button></li>;
            })}
          </ul>
        </section>
      )}

      <div className="grid sm:grid-cols-[minmax(0,22rem)_1fr] gap-x-6 gap-y-3 items-end mb-4">
        <div>
          <label className={labelCls} htmlFor="or-from">Shop for</label>
          <select id="or-from" value={draft.from} onChange={e => setFrom(e.target.value)} className={`${inputCls} min-h-11`}>
            <option value="wants">My want list{wants ? ` (${wants.length})` : ""}</option>
            <option value="paste">A list I paste in</option>
            {(decks ?? []).length > 0 && <optgroup label="What a deck is missing">{decks!.map(d => <option key={d.id} value={`deck:${d.id}`}>{d.name}{d.building ? " (being built)" : d.apart ? " (taken apart)" : ""}</option>)}</optgroup>}
            {lists.length > 0 && <optgroup label="A list in my collection">{lists.map(l => <option key={l.id} value={`list:${l.id}`}>{l.binder}</option>)}</optgroup>}
          </select>
        </div>
        {draft.from !== "wants" && (
          <div className="flex flex-wrap gap-x-6">
            {!draft.from.startsWith("deck:") && <label className="flex items-center gap-2 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={draft.skipOwned} onChange={e => setDraft(d => ({ ...d, skipOwned: e.target.checked }))} /> Leave out cards I own</label>}
            {draft.from !== "paste" && <label className="flex items-center gap-2 min-h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={draft.exact} onChange={e => setDraft(d => ({ ...d, exact: e.target.checked, edits: {} }))} /> Only the printings it lists</label>}
          </div>
        )}
      </div>
      {draft.from === "paste" && (
        <div className="max-w-2xl mb-5">
          <label className={labelCls} htmlFor="or-text">Cards</label>
          <textarea id="or-text" rows={6} value={draft.text} onChange={e => setDraft(d => ({ ...d, text: e.target.value, edits: {} }))} placeholder={"1 Sol Ring\n2 Arcane Signet (CMM) 297 *F* NM"} className={inputCls} />
          <p className={`mt-1 text-sm ${soft}`}>A line a card. Add a set and number for one printing, *F* for foil, and NM, LP, MP or HP for the worst condition you&apos;d take.</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-5">
        <p className={`text-sm ${soft}`}>{stores.map(s => names[s]).join(", then ") || "No stores"}. {worstSays(rules.c).replace(/^./, x => x.toUpperCase())} unless a card says otherwise.</p>
        <button type="button" onClick={() => setOpen({ kind: "rules" })} className={`${neutralBtn} min-h-11`}><SlidersHorizontal className="w-4 h-4" aria-hidden /> Stores and conditions</button>
        {lines && lines.length > 1 && <button type="button" onClick={() => setOpen({ kind: "choose" })} className={`${neutralBtn} min-h-11`}><ListChecks className="w-4 h-4" aria-hidden /> Choose cards</button>}
        {!shop && wants && <button type="button" onClick={() => setOpen({ kind: "shop" })} className={`${neutralBtn} min-h-11`}><Store className="w-4 h-4" aria-hidden /> Add your local store</button>}
      </div>

      {error && <div className="mb-4"><Problem>{error}</Problem></div>}
      {said && <p role="status" className="mb-4">{said}</p>}
      {cart.trouble.cards && <div className="mb-4 flex flex-wrap items-center gap-3"><Problem>Scryfall stopped answering, so some cards are missing below.</Problem><button type="button" onClick={cart.again} className={neutralBtn}>Try again</button></div>}
      {cart.trouble.kingdom && <div className="mb-4 flex flex-wrap items-center gap-3"><Problem>Card Kingdom&apos;s stock couldn&apos;t be reached, so nothing is planned there.</Problem><button type="button" onClick={cart.again} className={neutralBtn}>Try again</button></div>}
      {cart.unknown.length > 0 && <div className="mb-4"><Problem>Scryfall doesn&apos;t know: {cart.unknown.slice(0, 8).join(", ")}{cart.unknown.length > 8 ? ` and ${cart.unknown.length - 8} more` : ""}.</Problem></div>}
      {(!lines || cart.busy) && <p role="status" className="mb-4 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> {cart.busy ?? "Loading…"}</p>}

      {lines && lines.length === 0 && !cart.busy && !cart.unknown.length && (
        <p className="max-w-prose py-4">{draft.from === "wants" ? <>Your want list has nothing left to order. Add cards to <Link href="/collection/wants" className={`font-semibold underline underline-offset-2 ${pink}`}>your want list</Link>, or pick a deck above.</> : draft.from === "paste" ? (draft.text.trim() ? "You own every card on it, or they are on the way." : "Paste a decklist or a list of cards to see where to buy each one.") : "You have every card of it, or they are on the way."}</p>
      )}
      {lines && lines.length > 0 && !(cart.busy && !planned) && (
        <>
          <p className="mb-1 text-lg font-semibold tabular-nums">{plural(planned, "card")} for about {formatPrice(total)}, before shipping</p>
          {!cart.busy && only.short.length === 0 && plan.short.length === 0 && Math.abs(tcg - total) >= 1 && stores.some(s => s !== "tcg" && plan.at[s].length > 0) && <p className={`mb-4 text-sm tabular-nums ${soft}`}>All of it at TCGplayer: about {formatPrice(tcg)}.</p>}
          <div className="mt-4 lg:columns-2 gap-4 [&>*]:mb-4 [&>*]:break-inside-avoid">
            {stores.map(storeCard)}
            {!cart.busy && others("Nobody has these", "No store above has a copy that would do. Try another condition or printing.", plan.short)}
            {others("Left out", "Tap one to put it back.", plan.out.map(line => ({ line, q: line.q })))}
          </div>
          <p className={`mt-6 text-xs max-w-prose ${soft}`}>You check the cart and pay at each store; this site never buys anything. Card Kingdom&apos;s prices and stock are from its own list{cart.made && `, made ${longDate(cart.made.slice(0, 10))}`}, so a card can have sold since. {shelf && `${names.local} doesn’t say how many copies it has, so its cart can end up with fewer. `}TCGplayer&apos;s are market prices: sellers&apos; prices and shipping differ.</p>
        </>
      )}

      {past.length > 0 && <details className="mt-8"><summary className="py-2 font-medium cursor-pointer">{plural(past.length, "past order")}</summary><ul className="max-w-2xl divide-y divide-paper-100 dark:divide-paper-800">{past.slice(0, 30).map(o => <li key={o.id} className="py-2">{longDate(o.on)}: {plural(cardsOf(o.lines), "card")} from {o.name}{o.lines.some(l => l.usd !== undefined) && `, ${formatPrice(o.lines.reduce((n, l) => n + (l.usd ?? 0) * l.q, 0))}`}<span className={`block text-xs ${soft}`}>{o.lines.slice(0, 5).map(l => l.n).join(", ")}{o.lines.length > 5 && ` and ${o.lines.length - 5} more`}</span></li>)}</ul></details>}
      {(store.notice || store.saving) && <div className="sticky bottom-3 z-40 mt-6"><StoreNotice store={store} /></div>}

      {one && <LineDialog key={one.key} line={one} prints={prints.get(one.o) ?? []} offers={offers.get(one.key) ?? []} names={names} stores={stores} onSave={l => void saveLine(l)} onClose={() => setOpen(null)} />}
      {open?.kind === "rules" && <RulesDialog rules={rules} names={names} onSave={saveRules} onClose={() => setOpen(null)} />}
      {open?.kind === "shop" && <ShopDialog api={wantsApi.shop} was={shop} onDone={s => { setShop(s); setOpen(null); }} onClose={() => setOpen(null)} />}
      {open?.kind === "choose" && lines && <ChooseDialog lines={lines} atPrice={(wants ?? []).filter(atTarget).map(w => w.id).filter(k => lines.some(l => l.key === k))} onClose={() => setOpen(null)}
        onSave={out => { setDraft(d => ({ ...d, edits: { ...d.edits, ...Object.fromEntries(lines.map(l => [l.key, { ...d.edits[l.key], at: out.has(l.key) ? "none" as const : l.at === "none" ? undefined : l.at }])) } })); setOpen(null); }} />}
      {open?.kind === "look" && shop && lines && <LookDialog lines={lines.filter(l => l.at !== "none")} shop={shop} onFound={(key, found) => edit(key, { found })} onClose={() => setOpen(null)} />}
      {open?.kind === "ordered" && <OrderedDialog name={names[open.store]} picks={plan.at[open.store]} onSave={(p, paid) => ordered(open.store, p, paid)} onClose={() => setOpen(null)} />}
      {open?.kind === "came" && binders && orders.some(o => o.id === open.id) && (() => { const o = orders.find(x => x.id === open.id)!; return <CameDialog order={o} binders={binders} onAdd={(n, to) => came(o, n, to)} onScan={n => came(o, n, null)} onCloseOrder={() => stopWaiting(o)} onClose={() => setOpen(null)} />; })()}
    </>
  );
}
