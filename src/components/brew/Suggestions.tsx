"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { namesIn, stockOf, tally, type Brew, type BrewCard, type Shelf } from "@/lib/brew";
import type { NearCombo } from "@/lib/bracketEdges";
import { cardKey } from "@/lib/cardName";
import type { Card } from "@/lib/cardSearch";
import { LIMITS } from "@/lib/aim";
import { THEMED, suggestionsFor, type Facts, type LandColors } from "@/lib/deckIdeas";
import { gameChangersIn, isCommanderDeck } from "@/lib/decks";
import { isGameChanger } from "@/lib/gameChangers";
import { track } from "@/lib/usage";
import { NO_LANDS, useFacts, useLands } from "../build/useFile";
import { Problem } from "../collection/ui";
import { inputCls, labelCls, neutralBtn, primaryBtn } from "../formStyles";
import { CardLook } from "./CardLook";
import { PickCards } from "./PickCards";
import { cardsByName, knownCard, priceOf } from "./cardsByName";
import { Choices, Tile, frontOf, panelCls, soft, tilesCls } from "./parts";

const FIRST = 6, MORE = 12;
type Which = "all" | "mine" | "new";

const useSuggested = (names: string, before: string, facts: Facts | null, lands: LandColors | null, themes: string, bracket: number | undefined) =>
  useMemo(() => (facts && names && lands ? suggestionsFor(names.split("|"), facts, new Set(before.split("|")), lands, { themes: themes ? themes.split("|") : [], bracket }) : null), [facts, names, before, lands, themes, bracket]);

/** Cards that would go in this deck: by what the commander asks for and how much each is played, combos one card away, and a list from EDHREC */
export function Suggestions({ deck, shelf, onAdd, onAddCards, onSearch }: { deck: Brew; shelf: Shelf | null; onAdd: (c: Card, maybe?: boolean) => void; onAddCards: (cards: BrewCard[], said: string) => void; onSearch: () => void }) {
  const boss = deck.cards.filter(c => c.board === "commander"), led = isCommanderDeck(deck) && boss.length > 0, facts = useFacts(led), lands = useLands(led);
  const [which, setWhich] = useState<Which>("all"), [many, setMany] = useState<Record<string, number>>({}), [open, setOpen] = useState<string | null>(null), [text, setText] = useState(""), [pasted, setPasted] = useState<{ name: string; qty: number }[] | null>(null), [note, setNote] = useState<string | null>(null);
  const [cards, setCards] = useState<ReadonlyMap<string, Card>>(new Map()), [failed, setFailed] = useState(false), [near, setNear] = useState<{ of: string; combos: NearCombo[] } | null>(null);
  const names = boss.map(c => c.name).join("|"), here = deck.cards.filter(c => c.board !== "sideboard").map(c => cardKey(c.name)).sort().join("|"), there = new Set(here.split("|"));
  // A card that goes in stays where it was in the list, so the list doesn't move under a finger
  const [before] = useState(here);
  const all = useSuggested(names, before, facts.data, lands.data ?? (lands.failed ? NO_LANDS : null), (deck.themes ?? []).join("|"), deck.aim);
  // A card that would finish a two-card combo has no place in a deck for Bracket 3 or lower
  const { aim } = deck, calm = !!aim && aim < 4, finish = (near?.combos ?? []).filter(c => calm && !there.has(cardKey(c.add))), off = new Set(finish.map(c => cardKey(c.add)));
  const free = (n: string) => !!stockOf(shelf, n)?.free, has = tally(deck.cards), group = (g: string) => has.jobs.find(j => j.label === g);
  const groups = [...Map.groupBy((all ?? []).filter(s => !off.has(cardKey(s.name)) && (which === "all" || free(s.name) === (which === "mine"))), s => s.group)].map(([g, l]) => ({ g, l, shown: l.slice(0, many[g] ?? FIRST) }));

  const ask = [...new Set([...groups.flatMap(x => x.shown.map(s => s.name)), ...(near?.combos ?? []).map(c => c.add)])].filter(n => !cards.has(cardKey(n))).join("|");
  useEffect(() => {
    if (!ask) return;
    const stop = new AbortController(), t = setTimeout(() => void cardsByName(ask.split("|"), stop.signal).then(m => { if (!stop.signal.aborted) { setCards(o => new Map([...o, ...m])); setFailed(false); } }, () => { if (!stop.signal.aborted) setFailed(true); }), 250);
    return () => { clearTimeout(t); stop.abort(); };
  }, [ask]);
  // Commander Spellbook is asked once the deck has been left alone for a moment
  useEffect(() => {
    if (!led || there.size < 10) return;
    const stop = new AbortController(), pick = (b: string) => deck.cards.filter(c => c.board === b).map(c => ({ card: c.name, quantity: c.qty }));
    const t = setTimeout(() => void fetch("/api/near-combos", { method: "POST", signal: stop.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ commanders: pick("commander"), main: pick("main") }) }).then(r => (r.ok ? r.json() : null)).then((d: { combos?: NearCombo[] } | null) => { if (d?.combos) setNear({ of: here, combos: d.combos }); }).catch(() => { /* the rest shows without them */ }), 1500);
    return () => { clearTimeout(t); stop.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `here` stands in for the cards
  }, [here, led]);

  const add = (name: string, maybe?: boolean) => { const c = cards.get(cardKey(name)) ?? knownCard(name); if (c) return onAdd(c, maybe); void cardsByName([name]).then(m => { const c = m.get(cardKey(name)); if (c) onAdd(c, maybe); else setNote(`${name} couldn't be found on Scryfall.`); }, () => setNote("Scryfall didn't answer. Try again in a moment.")); };
  const tile = (name: string, note?: string) => { const c = cards.get(cardKey(name)); return <Tile key={name} name={name} id={stockOf(shelf, name)?.copy?.id ?? c?.id} price={priceOf(c)} shelf={shelf} inDeck={there.has(cardKey(name))} note={note} onAdd={() => add(name)} onOpen={() => setOpen(name)} />; };
  const read = () => {
    const l = namesIn(text, n => facts.data?.card(n)?.name);
    if (!l.length) return setNote("No card names were found in that. Copy the card names, or a decklist.");
    setNote(null); setPasted(l); track("deck builder", { did: "pasted suggestions", cards: l.length });
  };
  const combos = (calm ? [] : near?.combos ?? []).filter(c => !there.has(cardKey(c.add)) && (which === "all" || free(c.add) === (which === "mine"))), link = `https://edhrec.com/route/?cc=${encodeURIComponent(frontOf(boss[0]?.name ?? ""))}`;

  if (!led) return <p className="max-w-prose">{isCommanderDeck(deck) ? "Pick a commander and suggestions for it show up here. " : "Suggestions are for Commander decks: they go by the commander. "}<button type="button" onClick={onSearch} className="font-semibold underline underline-offset-2">Find cards</button> searches all of them.</p>;
  return (
    <div className="space-y-8">
      <div>
        <Choices label="Which cards" className="flex w-full" options={[["all", "All"], ["mine", "I have free"], ["new", "I'd need"]] as const} value={which} onPick={setWhich} />
        <p className={`mt-2 text-sm ${soft}`}>By {deck.themes?.length ? "your themes, " : ""}what {frontOf(boss[0].name).split(",")[0]}{boss.length > 1 ? " and the other commander ask" : " asks"} for, and how much each card is played in Commander decks on EDHREC. What fits is a guess from what the cards say.{aim && ` Cards that Bracket ${aim} has no room for are left out.`}</p>
        {finish.length > 0 && <p className={`mt-1 text-sm ${soft}`}>Also left out, because {finish.length === 1 ? "it" : "each"} would finish a two-card combo: {finish.map(c => `${frontOf(c.add)} (with ${frontOf(c.have)})`).join(", ")}.</p>}
      </div>
      {note && <Problem>{note}</Problem>}
      {failed && <Problem>Scryfall didn&apos;t answer, so some pictures and prices are missing.</Problem>}
      {facts.failed ? <p className="flex flex-wrap items-center gap-3">The suggestions couldn&apos;t be loaded. <button type="button" onClick={facts.again} className={neutralBtn}>Try again</button></p>
        : !all ? <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Going through every card…</p>
        : !groups.length && <p>{which === "mine" ? "None of your free cards stand out for this deck." : "Nothing to suggest."}</p>}
      {groups.map(({ g, l, shown }) => { const j = group(g); return (
        <section key={g}>
          <h3 className="font-brand font-bold text-lg">{g}</h3>
          {(j || g === "Lands") && <p className={`text-sm tabular-nums ${soft}`}>This deck has {j?.n ?? has.lands}. Most have about {j?.about ?? 37}.</p>}
          {g === "Game Changers" && aim && <p className={`text-sm tabular-nums ${soft}`}>This deck has {gameChangersIn(deck.cards).length}. Bracket {aim} allows {LIMITS[aim].changers === Infinity ? "any number" : `up to ${LIMITS[aim].changers}${LIMITS[aim].fast ? `, ${LIMITS[aim].fast} of them fast mana` : ", none of them fast mana"}`}.</p>}
          <ul className={`mt-3 ${tilesCls}`}>{shown.map(s => tile(s.name, g !== "Game Changers" && isGameChanger(s.name) ? ["Game Changer", ...s.why.slice(0, 1)].join(", ") : g === "Good in these colors" || g === "Lands" ? undefined : s.why.slice(0, 2).join(", ")))}</ul>
          {l.length > shown.length && <button type="button" onClick={() => setMany(m => ({ ...m, [g]: shown.length + MORE }))} className={`${neutralBtn} mt-4`}>{g === THEMED ? "More for your themes" : g === "Game Changers" ? "More Game Changers" : g === "Fits the commander" ? "More that fit" : g === "Good in these colors" ? "More in these colors" : `More ${g.toLowerCase()}`}</button>}
        </section>
      ); })}
      {combos.length > 0 && (
        <section>
          <h3 className="font-brand font-bold text-lg">One card from a combo</h3>
          <p className={`text-sm ${soft}`}>Two-card combos from Commander Spellbook. They can raise the deck&apos;s bracket.</p>
          <ul className={`mt-3 ${tilesCls}`}>{combos.map(c => tile(c.add, `With ${frontOf(c.have)}: ${c.produces.slice(0, 2).join(", ")}`))}</ul>
        </section>
      )}
      <section className={`p-4 ${panelCls}`}>
        <h3 className="font-brand font-bold text-lg">From EDHREC&apos;s own page</h3>
        <p className="mt-1 text-sm">EDHREC doesn&apos;t let other sites read its pages, so this part is by hand: open the page, copy the cards you like, or all of it, and paste it here. You then see what you have and pick what goes in.</p>
        <a href={link} target="_blank" rel="noopener noreferrer" className={`${neutralBtn} mt-3`}><ExternalLink className="w-4 h-4" aria-hidden /> {frontOf(boss[0].name)} on EDHREC</a>
        <label className={`${labelCls} mt-4`} htmlFor="su-paste">What you copied</label>
        <textarea id="su-paste" rows={4} value={text} onChange={e => setText(e.target.value)} className={`${inputCls} text-sm`} />
        <button type="button" disabled={!text.trim() || !facts.data} onClick={read} className={`${primaryBtn} mt-3`}>See the cards</button>
      </section>
      {pasted && <PickCards title="From EDHREC" names={pasted} deck={deck} shelf={shelf} onAdd={l => { onAddCards(l, "Cards from EDHREC added"); setPasted(null); setText(""); }} onClose={() => setPasted(null)} />}
      {open && <CardLook name={open} card={cards.get(cardKey(open))} shelf={shelf} inDeck={there.has(cardKey(open))} onAdd={() => { add(open); setOpen(null); }} onMaybe={() => { add(open, true); setOpen(null); }} onClose={() => setOpen(null)} />}
    </div>
  );
}
