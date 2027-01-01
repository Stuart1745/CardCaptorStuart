"use client";

import React, { useEffect, useState } from "react";
import { Copy, MessageSquare, Shuffle } from "lucide-react";
import { brewText, pictureOf, tally, type BrewCard } from "@/lib/brew";
import { cardKey } from "@/lib/cardName";
import { rulesFor } from "@/lib/deckCheck";
import { HAND } from "@/lib/hands";
import type { DeckComment, SharedDeck } from "@/lib/sharedDeck";
import { DeckPane, type PaneView } from "../brew/DeckPane";
import { frontOf, panelCls, soft } from "../brew/parts";
import { Dialog, plural } from "../collection/ui";
import { neutralBtn } from "../formStyles";
import { PracticeHands } from "../hands/PracticeHands";
import { useEventsApi } from "../useEventsApi";
import { CommentForm, CommentList, When, type Saying } from "./Comments";

const none = () => undefined;
const said = (e: unknown) => (e instanceof Error ? e.message : "That didn't work. Try again in a moment.");

/** A deck being built, for anyone with its link: look through it, play it, and say what to change */
export function SharedDeckView({ start }: { start: SharedDeck }) {
  const { call, isHost } = useEventsApi("/api/shared-decks"), [deck, setDeck] = useState(start), [view, setView] = useState<PaneView>({ by: "category", as: "list" });
  const [open, setOpen] = useState<string | null>(null), [playing, setPlaying] = useState(false), [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const { id, cards, comments } = deck, t = tally(cards), rules = rulesFor(deck.format, t.size), boss = cards.filter(c => c.board === "commander");
  // The page is made without knowing it is the owner: their sign-in is only in the browser
  useEffect(() => { if (!isHost) return; let live = true; call<{ deck: SharedDeck }>(`/${id}`).then(r => { if (live) setDeck(r.deck); }, () => { /* it stays as a visitor sees it */ }); return () => { live = false; }; }, [isHost, call, id]);
  useEffect(() => { if (!copied) return; const c = setTimeout(() => setCopied(null), 2000); return () => clearTimeout(c); }, [copied]);
  const now = (l: DeckComment[]) => setDeck(d => ({ ...d, comments: l }));
  const say = async (s: Saying) => { try { now((await call<{ comments: DeckComment[] }>(`/${id}`, "POST", s)).comments); return null; } catch (e) { return said(e); } };
  const drop = async (c: string) => { try { now((await call<{ comments: DeckComment[] }>(`/${id}?comment=${encodeURIComponent(c)}`, "DELETE")).comments); return null; } catch (e) { return said(e); } };
  const at = (name: string) => cards.find(c => cardKey(c.name) === cardKey(name)), inDeck = (name: string) => !!at(name), card = open === null ? undefined : at(open), about = card ? comments.filter(c => c.card && cardKey(c.card) === cardKey(card.name)) : [];
  const list = { isOwner: deck.isOwner, onRemove: drop, inDeck };

  return (
    <>
      <header className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-brand font-bold break-words"><span className="washi">{deck.name}</span></h1>
        <p className="mt-2">{boss.length ? `${boss.map(c => frontOf(c.name)).join(" and ")}, ` : ""}{deck.format}. <span className="tabular-nums">{rules ? `${t.size} of ${rules.size}` : t.size} cards so far.</span></p>
        <p className={`text-sm ${soft}`}>Still being built. Last changed <When at={deck.at} />.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => document.getElementById("comments")?.scrollIntoView({ block: "start" })} className={`${neutralBtn} min-h-11 lg:hidden`}><MessageSquare className="w-4 h-4" aria-hidden /> {comments.length ? plural(comments.length, "comment") : "Comment"}</button>
          {t.size >= HAND && <button type="button" onClick={() => setPlaying(true)} className={`${neutralBtn} min-h-11`}><Shuffle className="w-4 h-4" aria-hidden /> Practice</button>}
          <button type="button" onClick={() => void navigator.clipboard.writeText(brewText(cards)).then(() => setCopied("yes"), () => setCopied("no"))} className={`${neutralBtn} min-h-11`}><Copy className="w-4 h-4" aria-hidden /> <span aria-live="polite">{copied === "yes" ? "Copied" : copied === "no" ? "Couldn't copy" : "Copy the list"}</span></button>
        </div>
      </header>
      <div className="grid gap-8 items-start lg:grid-cols-[minmax(0,1fr)_22rem]">
        <DeckPane deck={{ id, name: deck.name, format: deck.format, cards, made: deck.at, at: deck.at }} have={null} price={none} view={view} onView={setView} onOpen={(c: BrewCard) => setOpen(c.name)}>
          <p className={`text-sm ${soft}`}>{cards.length ? "Tap a card to read it or say something about it." : "There are no cards in it yet."}</p>
        </DeckPane>
        <section id="comments" aria-labelledby="comments-heading" className={`scroll-mt-4 md:scroll-mt-20 p-5 ${panelCls} lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto`}>
          <h2 id="comments-heading" className="font-brand font-bold text-lg mb-4">Comments {comments.length > 0 && <span className={`font-normal tabular-nums ${soft}`}>({comments.length})</span>}</h2>
          <CommentForm isOwner={deck.isOwner} onSay={say} />
          {comments.length > 0 && <div className="mt-6 pt-5 border-t border-paper-200 dark:border-paper-800"><CommentList comments={comments} onCard={setOpen} {...list} /></div>}
        </section>
      </div>
      {card && (
        <Dialog title={card.name} wide onClose={() => setOpen(null)}>
          <div className="grid gap-6 sm:grid-cols-[17rem_minmax(0,1fr)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pictureOf(card.printing, "large")} alt={card.name} className="mx-auto w-full max-w-[17rem] aspect-[488/680] rounded-[4.5%/3.2%] bg-paper-200 dark:bg-paper-800" />
            <div>{about.length > 0 && <div className="mb-5 pb-2 border-b border-paper-200 dark:border-paper-800"><CommentList comments={about.map(c => ({ ...c, card: undefined }))} {...list} /></div>}<CommentForm key={card.name} card={card.name} isOwner={deck.isOwner} onSay={say} /></div>
          </div>
        </Dialog>
      )}
      {playing && <Dialog title="Practice" wide onClose={() => setPlaying(false)}><PracticeHands deck={{ id, name: deck.name, format: deck.format, cards, thumbnail: "", colors: [] }} /></Dialog>}
    </>
  );
}
