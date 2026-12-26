"use client";

import React from "react";
import { AlertTriangle, CircleCheck, Loader2 } from "lucide-react";
import type { DeckCheck, TokenNeed } from "@/lib/deckCheck";
import { neutralBtn } from "../formStyles";
import type { CheckState } from "./useDeckCheck";

type CardLink = (name: string, label: React.ReactNode, key: string) => React.ReactNode;
const list = new Intl.ListFormat("en-US");
const upper = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Whether the deck is ready to play: one line when it is, and what to fix when it isn't. */
export function DeckChecks({ state, cardLink, onEdit }: { state: CheckState; cardLink: CardLink; onEdit?: () => void }) {
  if (state.step === "checking") return <p role="status" className="flex items-center gap-2 mb-8 text-sm text-paper-600 dark:text-paper-300"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Checking the deck…</p>;
  if (state.step === "failed") return <p role="alert" className="flex flex-wrap items-center gap-3 mb-8 text-sm text-paper-700 dark:text-paper-200">Scryfall couldn&apos;t be reached, so this deck wasn&apos;t checked. <button type="button" onClick={state.again} className={neutralBtn}>Try again</button></p>;
  const { problems, notes, fine } = state.check;
  if (!problems.length && !fine.length && !notes.length) return null;
  const more = notes.map(n => <p key={n} className="mt-1 text-sm text-paper-600 dark:text-paper-300 max-w-prose">{n}</p>);
  if (!problems.length) return (
    <div className="mb-8">
      {fine.length > 0 && <p className="flex items-start gap-2 text-paper-700 dark:text-paper-200"><CircleCheck className="w-5 h-5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden /><span><strong className="font-semibold">Ready to play:</strong> {list.format(fine)}.</span></p>}
      {more}
    </div>
  );
  return (
    <section aria-labelledby="checks-heading" className="mb-8 bg-white dark:bg-paper-900 rounded-2xl border border-amber-300 dark:border-amber-700 shadow-sm p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="checks-heading" className="font-brand font-bold text-lg flex items-center gap-2"><AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" aria-hidden /> {problems.length === 1 ? "One thing to fix" : `${problems.length} things to fix`}</h2>
        {onEdit && <button type="button" onClick={onEdit} className={neutralBtn}>Edit Deck</button>}
      </div>
      <ul className="mt-3 space-y-4">
        {problems.map(p => (
          <li key={p.title}>
            <h3 className="font-semibold">{p.title}</h3>
            <p className="text-sm text-paper-700 dark:text-paper-200 max-w-prose">{p.detail}</p>
            {p.cards.length > 0 && <ul className="mt-1 text-sm space-y-0.5">{p.cards.map(c => <li key={c.name}>{cardLink(c.name, c.name, `check-${p.title}-${c.name}`)}{c.note && <span className="text-paper-600 dark:text-paper-300"> ({c.note})</span>}</li>)}</ul>}
          </li>
        ))}
      </ul>
      {fine.length > 0 && <p className="mt-4 text-sm text-paper-600 dark:text-paper-300">{upper(list.format(fine))}.</p>}
      {more}
    </section>
  );
}

/** Tokens, emblems and counters the deck needs on the table, in the same grid as its cards. */
export function TokenList({ check: { tokens, extras }, id, onShow, onHide }: { check: DeckCheck; id: string; onShow: (image: string | undefined, el: HTMLElement, focus: boolean) => void; onHide: () => void }) {
  if (!tokens.length && !extras.length) return null;
  const makers = (t: TokenNeed) => { const short = t.from.map(n => n.split(" // ")[0]); return short.length > 2 ? `${short.slice(0, 2).join(", ")} and ${short.length - 2} more` : short.join(" and "); };
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="text-lg font-brand font-bold text-paper-900 dark:text-paper-100 pb-2 mb-4 border-b border-paper-100 dark:border-paper-800">Tokens to bring <span className="text-paper-500 dark:text-paper-400 font-normal">({tokens.length})</span></h2>
      {tokens.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-3 gap-y-5">
          {tokens.map(t => {
            const large = t.image?.replace("/normal/", "/large/");
            return (
              <li key={t.id} className="min-w-0">
                <a href={t.uri} target="_blank" rel="noopener noreferrer" title={t.text || undefined} className="group block"
                  onMouseEnter={e => onShow(large, e.currentTarget.firstElementChild as HTMLElement, false)} onMouseLeave={onHide} onFocus={e => onShow(large, e.currentTarget.firstElementChild as HTMLElement, true)} onBlur={onHide}>
                  <span className="block aspect-[488/680] rounded-[4.5%/3.2%] overflow-hidden shadow-sm ring-1 ring-paper-900/10 dark:ring-white/10 group-hover:ring-2 group-hover:ring-sakura-500 bg-paper-200 dark:bg-paper-800">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {t.image && <img src={t.image} alt="" loading="lazy" className="w-full h-full object-cover" />}
                  </span>
                  <span className="mt-1.5 block text-xs font-medium text-paper-800 dark:text-paper-100 break-words">{t.name}{t.about && <span className="text-paper-600 dark:text-paper-300">, {t.about}</span>}</span>
                </a>
                <p title={t.from.join(", ")} className="text-[11px] leading-tight text-paper-600 dark:text-paper-300 mt-0.5">From {makers(t)}</p>
              </li>
            );
          })}
        </ul>
      )}
      {extras.length > 0 && <p className={`text-sm text-paper-700 dark:text-paper-200 max-w-prose ${tokens.length ? "mt-5" : ""}`}><span className="font-semibold">Also handy:</span> {list.format(extras.map(e => `${e.name} (${e.cards} ${e.cards === 1 ? "card" : "cards"})`))}.</p>}
    </section>
  );
}
