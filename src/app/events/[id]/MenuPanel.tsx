"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ThumbsUp } from "lucide-react";
import { ManaIcon } from "@/components/ManaIcon";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "@/components/formStyles";
import { useEventsApi } from "@/components/useEventsApi";
import { MOST_VOTES, type EventView, type Menu, type MenuItem } from "@/lib/events";
import type { Run } from "./EventPage";

/** What's on the menu, most votes first as they stood when the page opened, so that nothing moves under a thumb. Null until it's here. */
export function useMenu(event: EventView): { items: MenuItem[] | null; failed: boolean } {
  const { call } = useEventsApi();
  const [got, setGot] = useState<{ key: string; items: MenuItem[] | null } | null>(null);
  const { id, menu, votes = {} } = event, key = menu ? `${menu.of}/${menu.pod ?? ""}` : "";
  useEffect(() => {
    if (!key) return;
    let gone = false;
    call<{ items: MenuItem[] }>(`/${id}/menu`).then(({ items }) => {
      if (!gone) setGot({ key, items: items.filter(x => !x.gone || votes[x.id]).sort((a, b) => (votes[b.id] ?? 0) - (votes[a.id] ?? 0) || a.name.localeCompare(b.name)) });
    }).catch(() => { if (!gone) setGot({ key, items: null }); });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- votes only set the first order
  }, [id, key]);
  const here = got?.key === key ? got : null;
  return { items: here?.items ?? null, failed: !!here && !here.items };
}

/** Pick the deck you'll play and vote for others, or vote on the box to open. */
export function MenuPanel({ event, menu, items, failed, closed, run, busy }: { event: EventView; menu: Menu; items: MenuItem[] | null; failed: boolean; closed: boolean; run: Run; busy: boolean }) {
  const [own, setOwn] = useState<string | null>(null);
  const me = event.mine, decks = menu.of === "decks", votes = me?.votes ?? [], canPick = !!me && !me.waiting && !closed, canVote = !!me && !closed;
  const taken = new Map((event.taken ?? []).map(id => [id, event.people?.find(p => !p.waiting && p.deck?.id === id)] as const));
  const soft = "text-paper-600 dark:text-paper-300", left = MOST_VOTES - votes.length;
  // The host picks from the list of people, so here they only need what friends chose
  const shown = items?.filter(x => !event.isHost || taken.has(x.id) || event.votes?.[x.id]);
  const pick = (deck: { id: string } | { name: string } | null) => run("/people", "PATCH", { person: me!.id, deck });

  return (
    <section className="mt-8" aria-labelledby="menu">
      <h2 id="menu" className="font-brand font-bold text-xl text-paper-900 dark:text-paper-100">{decks ? "Pick a deck" : "Vote on the box"}</h2>
      <p className={`mt-1 mb-4 max-w-prose ${soft}`}>
        {closed ? (decks ? "Who played what, and what people voted for." : "What people voted for.")
          : event.isHost ? (decks ? "Friends pick one each and vote for decks they'd like to see. Set anyone's pick in the list below." : "What friends would like to open. When you've settled on one, choose it in Edit event.")
          : !me ? (decks ? "Sign up to pick the one you'll play." : "Sign up to vote for what you'd like to open.")
          : decks ? `${me.waiting ? "You can pick one if you get a spot." : "The one you pick is yours for the night."} Vote for any you'd like to play or see: ${left} of ${MOST_VOTES} votes left.`
          : `Vote for any you'd like to open: ${left} of ${MOST_VOTES} votes left.`}
      </p>

      {canPick && decks && (
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2" aria-live="polite">
          <p className="text-paper-900 dark:text-paper-100 break-words min-w-0">{me.deck ? <>You&apos;re playing <b>{me.deck.name}</b>.</> : "You haven't picked one yet."}</p>
          {me.deck && <button type="button" disabled={busy} onClick={() => void pick(null)} className={quietBtn}>{me.deck.id ? "Put it back" : "Never mind"}</button>}
          {!me.deck && own === null && <button type="button" onClick={() => setOwn("")} className={neutralBtn}>I&apos;ll bring my own</button>}
          {!me.deck && own !== null && (
            <form className="w-full max-w-md" onSubmit={async e => { e.preventDefault(); if (await pick({ name: own })) setOwn(null); }}>
              <label htmlFor="own-deck" className={labelCls}>Your deck or its commander <span className="font-normal text-paper-500 dark:text-paper-400">(optional, others who signed up see it)</span></label>
              <div className="flex gap-2">
                <input id="own-deck" type="text" autoFocus maxLength={60} autoComplete="off" value={own} onChange={e => setOwn(e.target.value)} className={inputCls} />
                <button type="submit" disabled={busy} className={primaryBtn}>Save</button>
                <button type="button" onClick={() => setOwn(null)} className={quietBtn}>Cancel</button>
              </div>
            </form>
          )}
        </div>
      )}

      {failed ? <p className={soft}>The {decks ? "decks" : "boxes"} couldn&apos;t be loaded. Refresh the page to try again.</p>
        : !items || !shown ? <p role="status" className={soft}>Loading the {decks ? "decks" : "boxes"}…</p>
        : items.length === 0 ? <p className={soft}>{menu.pod ? `No deck is in ${menu.pod} anymore.` : `There are no ${decks ? "decks" : "boxes with packs left"} to choose from.`}</p>
        : shown.length === 0 ? <p className={soft}>{decks ? "No picks or votes yet." : "No votes yet."}</p> : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {shown.map(x => {
            const href = `/${decks ? "decks" : "play-box"}/${x.id}`;
            const isTaken = taken.has(x.id), by = taken.get(x.id), mine = !!me?.deck?.id && me.deck.id === x.id && isTaken, n = event.votes?.[x.id] ?? 0, voted = votes.includes(x.id);
            return (
              <li key={x.id} className={`flex rounded-xl border overflow-hidden bg-white dark:bg-paper-900 ${mine ? "border-sakura-500 ring-1 ring-sakura-500" : "border-paper-200 dark:border-paper-800"}`}>
                {x.image && <Link href={href} tabIndex={-1} aria-hidden className="relative w-24 shrink-0 bg-paper-200 dark:bg-paper-800">
                  {/* eslint-disable-next-line @next/next/no-img-element -- card art from Scryfall and pasted addresses */}
                  <img src={x.image} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" style={{ objectPosition: "center 25%" }} />
                </Link>}
                <div className="flex-1 min-w-0 p-3 flex flex-col gap-2">
                  <div className="min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <Link href={href} className="font-semibold text-paper-900 dark:text-paper-100 hover:underline underline-offset-2 break-words min-w-0">{x.name}</Link>
                      {x.colors.length > 0 && <span className="flex gap-0.5 shrink-0 pt-0.5">{x.colors.map(c => <ManaIcon key={c} symbol={c} size={20} />)}</span>}
                    </div>
                    <p className={`text-sm ${soft}`}>{x.about}</p>
                  </div>
                  <div className="mt-auto flex flex-wrap items-center gap-2">
                    {decks && (mine ? <span className="text-sm font-semibold text-sakura-700 dark:text-sakura-300 py-2">Your deck</span>
                      : isTaken ? <span className={`text-sm font-medium py-2 break-words min-w-0 ${soft}`}>{by ? `${by.name} has it` : "Taken"}</span>
                      : canPick && <button type="button" disabled={busy} aria-label={`Play ${x.name}`} onClick={() => void pick({ id: x.id })} className={neutralBtn}>I&apos;ll play this</button>)}
                    {canVote ? (
                      <button type="button" disabled={busy || (!voted && left <= 0)} aria-pressed={voted} aria-label={`Vote for ${x.name}, ${n} so far`} onClick={() => void run("/people", "PATCH", { person: me.id, vote: x.id, on: !voted })}
                        className={`${quietBtn} ml-auto tabular-nums ${voted ? "!text-sakura-700 dark:!text-sakura-300 bg-sakura-50 dark:bg-sakura-900/30" : ""}`}><ThumbsUp className={`w-4 h-4 ${voted ? "fill-current" : ""}`} aria-hidden /> {n}</button>
                    ) : n > 0 && <span className={`ml-auto inline-flex items-center gap-1.5 text-sm font-medium tabular-nums ${soft}`}><ThumbsUp className="w-4 h-4" aria-hidden /> {n}<span className="sr-only"> {n === 1 ? "vote" : "votes"}</span></span>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
