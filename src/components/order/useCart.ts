"use client";

import { useEffect, useMemo, useState } from "react";
import { cardKey } from "@/lib/cardName";
import { collectionCall } from "@/lib/cardPrices";
import { isList, type CollectionBinder } from "@/lib/collection";
import { findCopies, isBasic } from "@/lib/deckCopies";
import { parseDecklist, type Deck } from "@/lib/decks";
import { onTheWay, readGrades, type BuyRules, type KingdomShelf, type Line, type Order } from "@/lib/shopping";
import { oracleOf, printsOf, type Want, type WantPrint, type Which } from "@/lib/wants";
import type { ScryPrint } from "../collection/PrintingPicker";
import { search } from "../wants/WantDialog";
import type { BuyingApi } from "./useBuyingApi";

/** What is being ordered, kept in this browser: going to a store and coming back can reload the page */
export interface Draft {
  /** "wants", "paste", "deck:{id}" or "list:{id}" */
  from: string;
  text: string;
  /** Leave out cards that are owned (pasted lists, and lists in the collection) */
  skipOwned: boolean;
  /** Only the printings the deck or list has */
  exact: boolean;
  /** What was changed about a card, by its key */
  edits: Record<string, Partial<Line>>;
}
const KEY = "ccs-order-1", NEW: Draft = { from: "wants", text: "", skipOwned: true, exact: false, edits: {} };
export const readDraft = (from?: string): Draft => {
  let d = NEW;
  try { d = { ...NEW, ...JSON.parse(localStorage.getItem(KEY) ?? "null") }; } catch { /* private mode */ }
  return from && from !== d.from ? { ...NEW, text: d.text, from } : d;
};
export const keepDraft = (d: Draft) => { try { localStorage.setItem(KEY, JSON.stringify(d, (_, v) => (v === undefined ? null : v) as unknown)); } catch { /* full, or private mode */ } };

type Ident = { id: string } | { set: string; collector_number: string } | { name: string; set?: string };
interface Need { key: string; n: string; q: number; o?: string; img?: string; ask?: Ident; which?: Which; /** Only the printing that `ask` finds */ exact?: boolean; f?: Line["f"]; c?: Line["c"]; want?: string; }

const identKey = (i: Ident) => JSON.stringify(i).toLowerCase();
/** The card among Scryfall's answers that was asked for */
const isIt = (c: ScryPrint, i: Ident) => ("id" in i ? c.id === i.id : "collector_number" in i ? c.set === i.set.toLowerCase() && c.collector_number.toLowerCase() === i.collector_number.toLowerCase()
  : (cardKey(c.name) === cardKey(i.name) || c.name.toLowerCase().split(" // ").includes(i.name.toLowerCase())) && (!i.set || c.set === i.set.toLowerCase()));

function needsOf(d: Draft, wants: Want[] | null, decks: Deck[] | null, binders: CollectionBinder[] | null): { needs: Need[] | null; deck?: string } {
  if (d.from === "wants") return { needs: wants && wants.map(w => ({ key: w.id, n: w.n, q: w.q, o: w.o, img: w.only?.id ?? w.now?.id ?? w.img, which: { only: w.only, some: w.some, not: w.not }, f: w.f, c: w.c, want: w.id })) };
  if (!binders) return { needs: null };
  /** One line for each card, less the copies at hand */
  const lacking = (l: (Need & { id?: string; foil?: boolean })[], name: string, own: boolean) => {
    if (!own) return l;
    const got = findCopies(l.map(x => ({ name: x.n, qty: x.q, id: x.id, foil: x.foil })), binders, name, { exact: false, otherDecks: false });
    return l.flatMap((x, i) => (got[i].missing ? [{ ...x, q: got[i].missing }] : []));
  };
  if (d.from.startsWith("deck:")) {
    const deck = decks?.find(x => `deck:${x.id}` === d.from);
    if (!decks) return { needs: null };
    const cards = (deck?.cards ?? []).filter(c => c.board !== "sideboard" && !isBasic(c.name));
    return { deck: deck?.name, needs: lacking(cards.map((c, i) => ({ key: `${i}|${c.name}`, n: c.name, q: c.qty, id: c.printing, foil: c.foil, ask: c.printing ? { id: c.printing } : { name: c.name }, ...(d.exact ? { exact: !!c.printing, f: c.foil ? "foil" as const : "normal" as const } : {}) })), deck?.name ?? "", true) };
  }
  if (d.from.startsWith("list:")) {
    const cards = binders.find(b => isList(b) && `list:${b.id}` === d.from)?.cards ?? [];
    return { needs: lacking(cards.map((c, i) => ({ key: `${i}|${c.id}`, n: c.n, q: c.q, id: c.id, foil: !!c.f, ask: { id: c.id }, ...(d.exact ? { exact: true, f: c.f ? "foil" as const : "normal" as const } : {}) })), "", d.skipOwned) };
  }
  const { text, grades } = readGrades(d.text);
  return { needs: lacking(parseDecklist(text).filter(l => l.board !== "sideboard").map(l => ({
    key: `${l.row}|${l.name}`, n: l.name, q: l.qty, foil: l.foil, c: grades.get(l.row), ...(l.set ? { exact: true } : {}), ...(l.foil ? { f: "foil" as const } : {}),
    ask: l.set && l.number ? { set: l.set, collector_number: l.number } : { name: l.name, ...(l.set ? { set: l.set } : {}) },
  })), "", d.skipOwned) };
}

export interface Cart {
  /** Null while the source is loading */
  lines: Line[] | null;
  /** Names nothing was found for */
  unknown: string[];
  prints: ReadonlyMap<string, WantPrint[]>;
  shelf: KingdomShelf | null; /** When Card Kingdom made its list */ made: string;
  /** What is being looked up; null when done */
  busy: string | null;
  trouble: { cards: boolean; kingdom: boolean };
  again: () => void;
  deck?: string;
}

/** The cards of a draft with every printing that would do, and what Card Kingdom has of them */
export function useCart(api: BuyingApi, draft: Draft, rules: BuyRules, { wants, decks, binders, orders }: { wants: Want[] | null; decks: Deck[] | null; binders: CollectionBinder[] | null; orders: Order[] }): Cart {
  const { from, text, skipOwned, exact, edits } = draft;
  const { needs, deck } = useMemo(() => needsOf({ from, text, skipOwned, exact, edits: {} }, wants, decks, binders), [from, text, skipOwned, exact, wants, decks, binders]);
  const [known, setKnown] = useState<ReadonlyMap<string, ScryPrint | null>>(new Map()), [prints, setPrints] = useState<ReadonlyMap<string, WantPrint[]>>(new Map());
  const [shelf, setShelf] = useState<KingdomShelf | null>(null), [made, setMade] = useState(""), [busy, setBusy] = useState<string | null>(null), [trouble, setTrouble] = useState({ cards: false, kingdom: false }), [tries, setTries] = useState(0);

  const asks = useMemo(() => (needs ?? []).filter(n => !n.o && n.ask && !known.has(identKey(n.ask))).map(n => n.ask!), [needs, known]);
  const oracles = useMemo(() => [...new Set((needs ?? []).flatMap(n => { const p = n.o ? null : n.ask && known.get(identKey(n.ask)), o = n.o ?? (p ? oracleOf(p) : ""); return o ? [o] : []; }))].filter(o => !prints.has(o)), [needs, known, prints]);

  // Which cards they are, then their printings, then who has them. Each step starts when the one before is in.
  const askKey = asks.map(identKey).join(), oracleKey = oracles.join();
  useEffect(() => {
    if (!askKey && !oracleKey) return;
    let live = true;
    // Typing a list shouldn't ask about every letter
    const t = setTimeout(async () => {
      setTrouble(x => ({ ...x, cards: false }));
      try {
        if (askKey) {
          setBusy("Finding the cards…");
          const all = [...new Map(asks.map(a => [identKey(a), a])).values()], got = new Map<string, ScryPrint | null>();
          for (let i = 0; i < all.length; i += 75) { const part = all.slice(i, i + 75), found = await collectionCall<ScryPrint>(part as Parameters<typeof collectionCall>[0]); for (const a of part) got.set(identKey(a), found.find(c => isIt(c, a)) ?? null); if (!live) return; }
          setKnown(k => new Map([...k, ...got]));
        } else {
          const got = await printsOf(oracles, search, (done, total) => { if (live) setBusy(`Getting printings and prices: ${done} of ${total}`); });
          if (!live) return;
          setPrints(p => new Map([...p, ...oracles.map(o => [o, got.get(o) ?? []] as const)]));
          setBusy(null);
        }
      } catch { if (live) { setTrouble(x => ({ ...x, cards: true })); setBusy(null); } }
    }, from === "paste" ? 700 : 0);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the keys say when there is something new to ask
  }, [askKey, oracleKey, tries, from]);

  // The server takes a few seconds to read the price list, and so do the printings here: at the same time
  useEffect(() => { void api.kingdom([]).catch(() => { /* it is asked again below, and says so then */ }); }, [api]);
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
  const ids = useMemo(() => [...prints.values()].flat().map(p => p.id).filter(i => !asked.has(i)), [prints, asked]), idKey = `${ids.length}|${ids[0] ?? ""}`;
  useEffect(() => {
    if (!ids.length) return;
    let live = true;
    void api.kingdom(ids).then(r => { if (!live) return; setShelf(s => ({ ...s, ...r.shelf })); setMade(r.made); setAsked(a => new Set([...a, ...ids])); setTrouble(x => ({ ...x, kingdom: false })); }, () => { if (live) setTrouble(x => ({ ...x, kingdom: true })); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as above
  }, [api, idKey, tries]);

  const { lines, unknown } = useMemo(() => {
    if (!needs) return { lines: null, unknown: [] };
    const way = onTheWay(orders), forDeck = deck ? way.deck(deck) : null, unknown: string[] = [];
    const lines = needs.flatMap((n): Line[] => {
      const p = n.ask && known.get(identKey(n.ask)), o = n.o ?? (p ? oracleOf(p) : "");
      if (!o) { if (n.ask && known.has(identKey(n.ask))) unknown.push(n.n); return []; }
      let q = n.q;
      if (n.want) q -= way.want.get(n.want) ?? 0;
      else if (forDeck) { const came = Math.min(q, forDeck.get(o) ?? 0); q -= came; if (came) forDeck.set(o, forDeck.get(o)! - came); }
      if (q <= 0) return [];
      const which = n.which ?? (n.exact && p ? { only: { id: p.id, s: p.set, sn: p.set_name, cn: p.collector_number } } : {});
      return [{ key: n.key, n: p?.name ?? n.n, o, q, ...which, f: n.f, c: n.c ?? rules.c, img: n.img ?? p?.id ?? "", ...(n.want ? { want: n.want } : {}), ...edits[n.key] }];
    });
    return { lines, unknown };
  }, [needs, deck, known, orders, edits, rules.c]);

  return { lines, unknown, prints, shelf, made, busy: busy ?? (ids.length > 0 && !trouble.kingdom ? "Asking Card Kingdom what it has…" : null), trouble, again: () => setTries(n => n + 1), deck };
}
