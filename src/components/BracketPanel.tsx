"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Shield } from "lucide-react";
import { BRACKET_SUMMARY, deckBracket, gameChangersIn, type Deck } from "@/lib/decks";
import { gameChangerAlternatives, gameChangerCategory, isGameChanger } from "@/lib/gameChangers";
import { bracketCuts, bracketName, bracketStepsUp, replacementQueries, type BracketCard, type NearCombo } from "@/lib/bracketEdges";

type CardLink = (name: string, label: React.ReactNode, key: string) => React.ReactNode;

const SCRYFALL_GAP_MS = 150;
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * The deck's bracket in full: what the bracket expects, its Game Changers by category, and how
 * close it is to the next bracket either way. Cutting one or two cards that would drop it a
 * bracket comes with replacements in the deck's colors; one card that would push it up is
 * listed as a warning.
 */
export function BracketPanel({ deck, cardLink }: { deck: Deck; cardLink: CardLink }) {
  const bracket = deckBracket(deck);
  const { floor, cuts } = useMemo(() => bracketCuts(deck), [deck]);
  const gameChangers = gameChangersIn(deck.cards ?? []);
  const inDeck = useMemo(() => new Set((deck.cards ?? []).flatMap(c => [c.name, c.name.split(" // ")[0]])), [deck]);

  // Two-card combos one card away (Commander Spellbook); only matters while the rules allow no combos
  const [near, setNear] = useState<NearCombo[]>([]);
  const cardsKey = (deck.cards ?? []).map(c => `${c.board}:${c.name}`).join("|");
  useEffect(() => {
    if (floor > 3 || !deck.cards?.length) return;
    let cancelled = false;
    const pick = (board: string) => (deck.cards ?? []).filter(c => c.board === board).map(c => ({ card: c.name, quantity: c.qty }));
    fetch("/api/near-combos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ commanders: pick("commander"), main: pick("main") }) })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!cancelled && d?.combos) setNear(d.combos); })
      .catch(() => { /* the up-steps that don't need Spellbook still show */ });
    return () => { cancelled = true; };
    // cardsKey stands in for deck.cards
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardsKey, floor]);

  // Replacements for each card a cut names: the Game Changer list's own suggestions, else Scryfall
  const cutCards = useMemo(() => {
    const m = new Map<string, BracketCard>();
    for (const c of cuts) for (const card of c.cards) m.set(card.name, card);
    return [...m.values()];
  }, [cuts]);
  const fixed = useMemo(() => Object.fromEntries(cutCards.filter(c => c.gameChanger)
    .map(c => [c.name, gameChangerAlternatives(c.name, deck.colors, inDeck)])), [cutCards, deck.colors, inDeck]);
  const [searched, setSearched] = useState<Record<string, string[]>>({});
  useEffect(() => {
    const wanted = cutCards.filter(c => !c.gameChanger);
    if (!wanted.length) return;
    let cancelled = false;
    (async () => {
      const out: Record<string, string[]> = {};
      const avoid = new Set([...inDeck, ...cutCards.map(c => c.name)]);
      for (const c of wanted) {
        const card = deck.cards?.find(x => x.name === c.name);
        if (!card) continue;
        for (const q of replacementQueries(card, deck.colors)) {
          try {
            const res = await fetch(`https://api.scryfall.com/cards/search?order=edhrec&q=${encodeURIComponent(q)}`, { headers: { Accept: "application/json" } });
            await pause(SCRYFALL_GAP_MS);
            if (!res.ok) continue;
            const names = ((await res.json()) as { data: { name: string }[] }).data.map(d => d.name)
              .filter(n => !avoid.has(n) && !avoid.has(n.split(" // ")[0]) && !isGameChanger(n)).slice(0, 3);
            if (names.length) { out[c.name] = names; break; }
          } catch { break; }
        }
        if (cancelled) return;
      }
      if (!cancelled) setSearched(out);
    })();
    return () => { cancelled = true; };
  }, [cutCards, deck.cards, deck.colors, inDeck]);

  if (!bracket) return null;
  const shown = bracket.value;
  // Only steps that go above the bracket shown (a deck set to 3 by hand is already past "any Game Changer")
  const steps = bracketStepsUp(deck, floor, near).filter(s => s.to > shown);
  const targets = [...new Set(cuts.map(c => c.to))];

  const suggestions = (c: BracketCard) => {
    const list = c.gameChanger ? fixed[c.name] : searched[c.name];
    if (!list) return <span className="text-paper-500 dark:text-paper-400">finding replacements…</span>;
    if (!list.length) return <span className="text-paper-500 dark:text-paper-400">no close match in these colors</span>;
    return list.map((n, i) => <React.Fragment key={n}>{i > 0 && ", "}{cardLink(n, n, `alt-${c.name}-${n}`)}</React.Fragment>);
  };

  return (
    <section aria-labelledby="bracket-heading" className="bg-white dark:bg-paper-900 rounded-2xl border border-paper-200 dark:border-paper-800 shadow-sm p-5 md:p-6 mb-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="bracket-heading" className="font-brand font-bold text-lg text-paper-900 dark:text-paper-100 flex items-center gap-2">
          <Shield className="w-5 h-5 text-paper-500 dark:text-paper-400" aria-hidden /> {bracket.label}{bracket.estimated ? " (estimated)" : ""}
        </h2>
        <Link href="/brackets" className="text-sm font-semibold text-sakura-700 dark:text-sakura-300 hover:underline underline-offset-2">All brackets and Game Changers →</Link>
      </div>
      <p className="mt-1 text-sm text-paper-600 dark:text-paper-300 max-w-prose">
        {BRACKET_SUMMARY[shown] ? `${BRACKET_SUMMARY[shown][0].toUpperCase()}${BRACKET_SUMMARY[shown].slice(1)}.` : bracket.detail}
      </p>
      {deck.bracket && floor !== deck.bracket && (
        <p className="mt-2 text-sm text-paper-700 dark:text-paper-200 max-w-prose">
          By the card rules alone it reads as <strong>{bracketName(floor)}</strong>.{" "}
          {floor > deck.bracket
            ? "The cards below are what lift it; the bracket shown is the owner's call."
            : "The step up to the bracket shown is the owner's call on power and disruption."}
        </p>
      )}

      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-paper-500 dark:text-paper-400 mb-2">Game Changers ({gameChangers.length})</h3>
          {gameChangers.length ? (
            <ul className="space-y-1 text-sm">
              {gameChangers.map(n => (
                <li key={n} className="flex flex-wrap items-baseline gap-x-2">
                  {cardLink(n, n, `gc-${n}`)}
                  <span className="text-xs text-paper-500 dark:text-paper-400">{gameChangerCategory(n)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-paper-600 dark:text-paper-300">None.</p>
          )}
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-paper-500 dark:text-paper-400 mb-2">Close to another bracket</h3>
          {targets.length === 0 && steps.length === 0 && (
            <p className="text-sm text-paper-600 dark:text-paper-300">Not within one or two cards of another bracket.</p>
          )}
          <div className="space-y-4">
            {targets.map(to => (
              <div key={to}>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-paper-900 dark:text-paper-100">
                  <ArrowDown className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden /> Down to {bracketName(to)}
                </p>
                <ul className="mt-1 space-y-2 text-sm">
                  {cuts.filter(c => c.to === to).map(c => (
                    <li key={c.cards.map(x => x.name).join("|")} className="pl-5">
                      <p className="text-paper-700 dark:text-paper-200">
                        Cut {c.cards.map((x, i) => <React.Fragment key={x.name}>{i > 0 && " and "}{cardLink(x.name, x.name, `cut-${to}-${x.name}`)}</React.Fragment>)}
                        <span className="text-paper-500 dark:text-paper-400"> ({c.cards.map(x => x.reasons.join(", ")).join("; ")})</span>
                      </p>
                      {c.cards.map(x => (
                        <p key={x.name} className="text-xs text-paper-600 dark:text-paper-300 mt-0.5">
                          {c.cards.length > 1 ? `For ${x.name.split(" // ")[0]}, try ` : "Try "}{suggestions(x)}
                        </p>
                      ))}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {steps.length > 0 && (
              <div>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-paper-900 dark:text-paper-100">
                  <ArrowUp className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden /> One card from going up
                </p>
                <ul className="mt-1 space-y-1 text-sm text-paper-700 dark:text-paper-200 pl-5 list-disc marker:text-paper-400">
                  {steps.map(s => <li key={s.text}>{s.text}</li>)}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
