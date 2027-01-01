"use client";

import React, { useState } from "react";
import { Check, X } from "lucide-react";
import { byCost, haveKey, tally, type Brew, type BrewCard, type Grouping, type Have } from "@/lib/brew";
import { cardKey } from "@/lib/cardName";
import { formatPrice } from "@/lib/cardPrices";
import { groupDeck, groupDeckByRole, isCommanderDeck } from "@/lib/decks";
import { FloatingPreview } from "../FloatingPreview";
import { ManaIcon } from "../ManaIcon";
import { Choices, Cost, and, frontOf, good, panelCls, soft, warm } from "./parts";

export interface PaneView { by: Grouping; as: "list" | "pictures" }

/** How the deck is coming along: lands and jobs against what most decks have, the curve and the colors */
function Progress({ deck }: { deck: Brew }) {
  const t = tally(deck.cards), tall = Math.max(1, ...t.curve), jobs = [{ label: "Lands", about: 37, n: t.lands }, ...t.jobs], pips = [..."WUBRG"].filter(c => t.pips[c]);
  if (!deck.cards.length) return null;
  return (
    <section aria-label="How it is coming along" className={`p-4 grid sm:grid-cols-2 gap-x-6 gap-y-4 ${panelCls}`}>
      {isCommanderDeck(deck) && (
        <div>
          <h3 className="text-sm font-semibold mb-1.5">What it has <span className={`font-normal ${soft}`}>(most have about)</span></h3>
          <ul className="text-sm tabular-nums space-y-1">{jobs.map(j => <li key={j.label} className="grid grid-cols-[6rem_1fr_auto] items-center gap-2">{j.label}<span className="h-2 rounded-full bg-paper-200 dark:bg-paper-800 overflow-hidden"><span className="block h-full rounded-full bg-sakura-500" style={{ width: `${Math.min(100, (j.n / j.about) * 100)}%` }} /></span><span>{j.n} <span className={soft}>({j.about})</span></span></li>)}</ul>
        </div>
      )}
      <div>
        <h3 className="text-sm font-semibold mb-1.5">Mana curve <span className={`font-normal tabular-nums ${soft}`}>(average {t.average.toFixed(1)})</span></h3>
        <ul className="flex items-end gap-1 h-20" aria-label="Spells by mana value">{t.curve.map((n, i) => <li key={i} className="flex-1 h-full flex flex-col justify-end text-center text-[11px] leading-tight tabular-nums"><span className={n ? "" : "invisible"}>{n}</span><span className="block rounded-t bg-sakura-400 dark:bg-sakura-600" style={{ height: `${(n / tall) * 60}%`, minHeight: n ? 2 : 0 }} /><span className={soft}><span className="sr-only"> at </span>{i === 7 ? "7+" : i}</span></li>)}</ul>
        {pips.length > 0 && <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums" title="Colored mana symbols in the costs">{pips.map(c => <span key={c} className="inline-flex items-center gap-1"><ManaIcon symbol={c} size={18} /> {t.pips[c]}</span>)}</p>}
      </div>
    </section>
  );
}

/** The cards of the deck, grouped, each with whether the owner has it */
export function DeckPane({ deck, have, price, view, onView, onOpen, onRemove, children }: { deck: Brew; have: Map<string, Have> | null; price: (name: string) => number | undefined; view: PaneView; onView: (v: PaneView) => void; onOpen: (c: BrewCard) => void; /** Left out where the deck can't be changed */ onRemove?: (c: BrewCard) => void; children?: React.ReactNode }) {
  const [look, setLook] = useState<{ image: string; anchor: DOMRect } | null>(null), one = isCommanderDeck(deck);
  const boss = deck.cards.filter(c => c.board === "commander"), side = deck.cards.filter(c => c.board === "sideboard").sort((a, b) => a.cmc - b.cmc || a.name.localeCompare(b.name)), main = deck.cards.filter(c => c.board === "main");
  const groups = [
    ...(boss.length ? [{ label: boss.length > 1 ? "Commanders" : "Commander", cards: boss, count: boss.length }] : []),
    ...(view.by === "cost" ? byCost(main) : view.by === "type" ? groupDeck(main) : groupDeckByRole(main)) as { label: string; cards: BrewCard[]; count: number }[],
    ...(side.length ? [{ label: one ? "Maybeboard" : "Sideboard", cards: side, count: side.reduce((n, c) => n + c.qty, 0) }] : []),
  ];
  const mark = (c: BrewCard) => {
    const h = have?.get(haveKey(c));
    if (!h) return null;
    if (!h.missing) return <span className={good}><Check className="w-4 h-4" aria-label="You have it" /></span>;
    if (h.decks.length) return <span title={`Yours is in ${and(h.decks.map(d => d.binder))}`} className={`text-xs font-medium max-w-28 truncate ${warm}`}>In {h.decks[0].binder}</span>;
    const p = price(c.name);
    return <span title="You don't have it" className={`text-sm tabular-nums ${soft}`}>{p !== undefined ? formatPrice(p * h.missing) : "Missing"}</span>;
  };
  const show = (c: BrewCard, el: HTMLElement) => { if (c.image && matchMedia("(hover: hover)").matches) setLook({ image: c.image.replace("/normal/", "/large/"), anchor: el.getBoundingClientRect() }); };
  return (
    <div className="space-y-5 min-w-0">
      <Progress deck={deck} />
      {children}
      {deck.cards.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Choices label="Group by" options={[["category", "Category"], ["type", "Type"], ["cost", "Mana"]] as const} value={view.by} onPick={by => onView({ ...view, by })} />
          <Choices label="Show as" options={[["list", "List"], ["pictures", "Pictures"]] as const} value={view.as} onPick={as => onView({ ...view, as })} />
        </div>
      )}
      <div className={view.as === "list" ? "md:columns-2 lg:columns-1 xl:columns-2 gap-8" : "space-y-7"}>
        {groups.map(g => (
          <section key={g.label} className={view.as === "list" ? "mb-6 break-inside-avoid-column" : ""}>
            <h3 className="font-brand font-bold pb-1 border-b border-paper-200 dark:border-paper-800">{g.label} <span className={`font-sans font-normal tabular-nums ${soft}`}>({g.count})</span></h3>
            {view.as === "list" ? (
              <ul className="mt-1">
                {g.cards.map(c => (
                  <li key={cardKey(c.name)} className="flex items-center">
                    <button type="button" onClick={() => { setLook(null); onOpen(c); }} onMouseEnter={e => show(c, e.currentTarget)} onMouseLeave={() => setLook(null)} className="flex-1 min-w-0 min-h-11 lg:min-h-9 flex items-center gap-2 text-left rounded-md px-2 -ml-2 hover:bg-paper-100 dark:hover:bg-paper-800">
                      <span className="flex-1 min-w-0 truncate">{c.qty > 1 && <span className="tabular-nums">{c.qty} </span>}{frontOf(c.name)}{c.key && <span className={`text-xs ${soft}`}> key</span>}</span>
                      <Cost text={c.cost} />{mark(c)}
                    </button>
                    {onRemove && <button type="button" aria-label={`Take out ${c.name}`} onClick={() => { setLook(null); onRemove(c); }} className="shrink-0 w-10 h-11 lg:h-9 grid place-items-center rounded-md text-paper-500 dark:text-paper-400 hover:bg-paper-100 dark:hover:bg-paper-800"><X className="w-4 h-4" aria-hidden /></button>}
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-2.5 gap-y-4">
                {g.cards.map(c => (
                  <li key={cardKey(c.name)}>
                    <button type="button" onClick={() => onOpen(c)} aria-label={c.name} className="relative block w-full aspect-[488/680] rounded-[4.5%/3.2%] overflow-hidden bg-paper-200 dark:bg-paper-800 ring-1 ring-paper-900/10 dark:ring-white/10 hover:ring-2 hover:ring-sakura-500">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={c.image} alt="" loading="lazy" className="w-full h-full object-cover" />
                      {c.qty > 1 && <span className="absolute top-1.5 right-1.5 text-xs font-bold px-1.5 py-0.5 rounded-md bg-paper-900/85 text-white">×{c.qty}</span>}
                    </button>
                    {have && <span className="mt-1 flex min-h-5 items-center">{mark(c)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      {look && (
        <FloatingPreview anchor={look.anchor} maxWidth={300} interactive={false} side="right">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={look.image} alt="" className="w-full rounded-[4.5%/3.2%] shadow-xl" />
        </FloatingPreview>
      )}
    </div>
  );
}
