"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { aimCheck } from "@/lib/aim";
import { brewCard, pictureOf, stockOf, tally, type Brew, type BrewCard, type Shelf } from "@/lib/brew";
import { cardKey } from "@/lib/cardName";
import { formatPrice } from "@/lib/cardPrices";
import type { Card } from "@/lib/cardSearch";
import { rulesFor } from "@/lib/deckCheck";
import { isCommanderDeck, type BracketEstimate, type Deck } from "@/lib/decks";
import { bestFor, upgradesFor, type Upgrade } from "@/lib/upgrades";
import { track } from "@/lib/usage";
import { NO_LANDS, useFacts, useLands } from "../build/useFile";
import { Problem, plural } from "../collection/ui";
import { neutralBtn, primaryBtn } from "../formStyles";
import { CardLook } from "./CardLook";
import { askedFor, cardsByName, knownCard, priceOf } from "./cardsByName";
import { Choices, Mine, frontOf, panelCls, soft } from "./parts";

const CAPS = [["1", "$1"], ["5", "$5"], ["20", "$20"], ["any", "Any price"]] as const;
type Cap = (typeof CAPS)[number][0];
const link = "font-medium underline underline-offset-2 min-h-11 inline-flex items-center text-left";

/** Swaps for a deck that is full: a card to take out, one to put in, and why. Nothing changes until one is made. */
export function Upgrades({ deck, hub, est, shelf, onSwap, onCut, onOpen, onEdit, onAdd }: {
  deck: Brew; /** The deck on the Deck Hub it goes with, for its combos */ hub: Deck | null; /** The bracket check of the deck as it is */ est: BracketEstimate | null; shelf: Shelf | null;
  onSwap: (out: BrewCard, add: BrewCard) => void; onCut: (c: BrewCard) => void; onOpen: (c: BrewCard) => void; onEdit: (e: Pick<Brew, "stay" | "skip">) => void; onAdd: (c: Card, maybe?: boolean) => void;
}) {
  const boss = deck.cards.filter(c => c.board === "commander"), led = isCommanderDeck(deck) && boss.length > 0, facts = useFacts(led), landFile = useLands(led), lands = landFile.data ?? (landFile.failed ? NO_LANDS : null);
  const [which, setWhich] = useState<"mine" | "buy">("mine"), [cap, setCap] = useState<Cap>("5"), [changers, setChangers] = useState(false), [open, setOpen] = useState<string | null>(null), [asked, setAsked] = useState(0), [failed, setFailed] = useState(false), [tries, setTries] = useState(0), [note, setNote] = useState<string | null>(null), [swapping, setSwapping] = useState<string | null>(null);
  const { aim, themes } = deck, tooMuch = useMemo(() => (aim ? aimCheck(deck.cards, aim, est).over : []), [deck.cards, aim, est]);
  // Combo pieces stay in, unless it's the combo that puts the deck over its bracket
  const combos = useMemo(() => ((est ?? hub?.bracketEstimate)?.combos ?? []).filter(c => !(c.twoCard && aim && aim < 4)).flatMap(c => c.cards.map(cardKey)), [est, hub, aim]);
  const rules = useMemo(() => ({ keep: new Set([...combos, ...deck.stay ?? []]), no: new Set(deck.skip ?? []), changers, aim: { themes, bracket: aim }, over: tooMuch }), [combos, deck.stay, deck.skip, changers, themes, aim, tooMuch]);
  const free = useMemo(() => (shelf ? [...shelf.values()].flatMap(s => (s.free && s.copy ? [s.copy.n] : [])) : null), [shelf]);
  // The best of what isn't free, to look up what each costs
  const best = useMemo(() => { if (which !== "buy" || !facts.data || !lands || !free) return null; const mine = new Set(free.map(cardKey)); return bestFor(deck.cards, facts.data, lands, { ...rules, from: facts.data.names.filter(n => !mine.has(cardKey(n))) }); }, [which, facts.data, lands, free, deck.cards, rules]);
  const priced = !best || best.every(askedFor), max = cap === "any" ? Infinity : Number(cap);
  const swaps = useMemo(() => {
    if (!facts.data || !lands || !free || !priced) return null;
    const from = which === "mine" ? free : best!.filter(n => { const p = priceOf(knownCard(n)); return p !== undefined && p <= max; });
    return upgradesFor(deck.cards, facts.data, lands, { ...rules, from });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `asked` stands in for the prices that came in
  }, [facts.data, lands, free, best, priced, which, max, deck.cards, rules, asked]);

  const want = [...new Set([...(best ?? []), ...(swaps ?? []).map(s => s.add)])].filter(n => !askedFor(n)).join("|");
  useEffect(() => {
    if (!want) return;
    const stop = new AbortController();
    cardsByName(want.split("|"), stop.signal).then(() => { if (!stop.signal.aborted) { setAsked(n => n + 1); setFailed(false); } }, () => { if (!stop.signal.aborted) setFailed(true); });
    return () => stop.abort();
  }, [want, tries]);

  if (!led) return <p className="max-w-prose">{isCommanderDeck(deck) ? "Pick a commander first: the swaps go by what it asks for." : "Swaps are for Commander decks: they go by the commander."}</p>;
  const size = tally(deck.cards).size, full = rulesFor(deck.format, size)?.size ?? size, over = size - full, stay = deck.stay?.length ?? 0, skip = deck.skip?.length ?? 0;
  const swap = async (u: Upgrade) => {
    setNote(null); setSwapping(u.add);
    try {
      const c = knownCard(u.add) ?? (await cardsByName([u.add])).get(cardKey(u.add));
      if (c) { onSwap(u.out, brewCard(c, { copy: stockOf(shelf, c.name)?.copy })); track("deck builder", { did: "swap", from: which, land: u.land }); } else setNote(`${frontOf(u.add)} couldn't be found on Scryfall.`);
    } catch { setNote("Scryfall didn't answer. Try again in a moment."); }
    setSwapping(null);
  };
  const item = (u: Upgrade) => {
    const c = knownCard(u.add), id = stockOf(shelf, u.add)?.copy?.id ?? c?.id, face = "block w-full max-w-36 aspect-[488/680] rounded-[4.5%/3.2%] overflow-hidden bg-paper-200 dark:bg-paper-800 ring-1 ring-paper-900/10 dark:ring-white/10 hover:ring-2 hover:ring-sakura-500";
    const why = (l: string[]) => <ul className={`mt-1 space-y-1 text-sm leading-snug ${soft}`}>{l.map(w => <li key={w}>{w}</li>)}</ul>;
    return (
      <li key={`${u.out.name}|${u.add}`} className={`p-4 ${panelCls}`}>
        <div className="grid grid-cols-[minmax(0,1fr)_1.25rem_minmax(0,1fr)] gap-x-3">
          <div className="min-w-0 flex flex-col">
            <p className={`mb-1.5 text-sm font-semibold ${soft}`}>Take out</p>
            <button type="button" onClick={() => onOpen(u.out)} aria-label={`About ${u.out.name}`} className={face}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u.out.image} alt="" loading="lazy" className="w-full h-full object-cover" />
            </button>
            <p className="mt-2 font-semibold leading-snug">{frontOf(u.out.name)}</p>
            {why(u.whyOut)}
            <button type="button" onClick={() => onEdit({ stay: [...deck.stay ?? [], cardKey(u.out.name)] })} aria-label={`Keep ${u.out.name}`} className={`mt-auto text-sm ${link}`}>Keep it</button>
          </div>
          <ArrowRight className={`w-5 h-5 mt-24 ${soft}`} aria-hidden />
          <div className="min-w-0 flex flex-col">
            <p className={`mb-1.5 text-sm font-semibold ${soft}`}>Put in</p>
            <button type="button" onClick={() => setOpen(u.add)} aria-label={`About ${u.add}`} className={face}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {id && <img src={pictureOf(id)} alt="" loading="lazy" className="w-full h-full object-cover" />}
            </button>
            <p className="mt-2 font-semibold leading-snug">{frontOf(u.add)}</p>
            <p className="text-sm tabular-nums"><Mine shelf={shelf} name={u.add} price={priceOf(c)} /></p>
            {why(u.whyAdd)}
            <button type="button" onClick={() => onEdit({ skip: [...deck.skip ?? [], cardKey(u.add)] })} aria-label={`Don't suggest ${u.add}`} className={`mt-auto text-sm ${link}`}>Not this one</button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" disabled={!!swapping} onClick={() => void swap(u)} aria-label={`Swap ${u.out.name} for ${u.add}`} className={`${primaryBtn} flex-1 justify-center`}>{swapping === u.add && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Swap</button>
          {over > 0 && <button type="button" onClick={() => onCut(u.out)} aria-label={`Only take out ${u.out.name}`} className={neutralBtn}>Only take it out</button>}
        </div>
      </li>
    );
  };
  const spells = (swaps ?? []).filter(u => !u.land), ground = (swaps ?? []).filter(u => u.land), cost = which === "buy" ? (swaps ?? []).reduce((n, u) => n + (priceOf(knownCard(u.add)) ?? 0), 0) : 0, listCls = "mt-3 grid gap-4";
  return (
    <div className="space-y-6">
      <div>
        <Choices label="Put in" className="flex w-full" options={[["mine", "Cards I have free"], ["buy", "Cards to buy"]] as const} value={which} onPick={setWhich} />
        {which === "buy" && <div className="mt-3 flex flex-wrap items-center gap-3"><span className="text-sm font-medium">Up to</span><Choices label="The most one card may cost" options={CAPS} value={cap} onPick={setCap} /></div>}
        {!aim && <label className="mt-1 flex items-center gap-2 py-2 cursor-pointer w-fit"><input type="checkbox" className="w-5 h-5" checked={changers} onChange={e => setChangers(e.target.checked)} /> <span className="text-sm">Game Changers too. They can raise the bracket.</span></label>}
        <p className={`text-sm max-w-prose ${aim ? "mt-3" : ""} ${soft}`}>{aim && `What goes in is within Bracket ${aim} by itself${tooMuch.length ? ", and what puts the deck over it goes out first" : ""}. `}These are guesses from what the cards say and how much each is played, so a card that works in a way they can&apos;t see may be listed. Commanders, key cards{combos.length ? ", combo pieces" : ""} and what you keep stay in.</p>
      </div>
      {over < 0 && <p>The deck is {plural(-over, "card")} short. Suggestions has cards to add; a swap keeps it at the size it is.</p>}
      {over > 0 && <p>The deck has {plural(over, "card")} too many, so you can also only take a card out.</p>}
      {note && <Problem>{note}</Problem>}
      {failed && <div className="flex flex-wrap items-center gap-3"><Problem>Scryfall didn&apos;t answer, so {which === "buy" ? "the prices are missing" : "some pictures are missing"}.</Problem><button type="button" onClick={() => { setFailed(false); setTries(n => n + 1); }} className={neutralBtn}>Try again</button></div>}
      {facts.failed ? <p className="flex flex-wrap items-center gap-3">What cards do couldn&apos;t be loaded. <button type="button" onClick={facts.again} className={neutralBtn}>Try again</button></p>
        : !swaps ? !(failed && which === "buy") && <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> {best ? "Looking up prices…" : "Comparing every card…"}</p>
        : !swaps.length && <p>{which === "mine" ? "None of your free cards would clearly do more than what is in the deck." : "Nothing at that price would clearly do more than what is in the deck."}</p>}
      {cost > 0 && <p className="tabular-nums">All {swaps!.length} together would cost about {formatPrice(cost)}.</p>}
      {spells.length > 0 && <section><h3 className="font-brand font-bold text-lg">{plural(spells.length, "swap")}, the biggest gain first</h3><ul className={listCls}>{spells.map(item)}</ul></section>}
      {ground.length > 0 && <section><h3 className="font-brand font-bold text-lg">Lands for lands</h3><ul className={listCls}>{ground.map(item)}</ul></section>}
      {stay + skip > 0 && <p className={`text-sm ${soft}`}>{[stay && `You're keeping ${plural(stay, "card")}`, skip && `${stay ? "" : "You're "}passing on ${skip}`].filter(Boolean).join(" and ")}. <button type="button" onClick={() => onEdit({ stay: [], skip: [] })} className={link}>Consider them again</button></p>}
      {open && <CardLook name={open} card={knownCard(open)} shelf={shelf} inDeck={deck.cards.some(c => c.board !== "sideboard" && cardKey(c.name) === cardKey(open))} onAdd={() => { const c = knownCard(open); if (c) onAdd(c); setOpen(null); }} onMaybe={() => { const c = knownCard(open); if (c) onAdd(c, true); setOpen(null); }} onClose={() => setOpen(null)} />}
    </div>
  );
}
