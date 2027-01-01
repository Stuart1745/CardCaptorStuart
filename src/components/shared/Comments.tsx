"use client";

import React, { useEffect, useId, useState, useSyncExternalStore } from "react";
import { Loader2, Plus } from "lucide-react";
import { scryfallGet } from "@/lib/cardPrices";
import { keepLast, lastSeen } from "@/lib/lastSeen";
import { MOST_WORDS, type DeckComment } from "@/lib/sharedDeck";
import { frontOf, soft } from "../brew/parts";
import { Problem } from "../collection/ui";
import { inputCls, labelCls, neutralBtn, primaryBtn } from "../formStyles";

export type Saying = { name?: string; text: string; card?: string; add?: string };
const never = () => () => {};
/** Times are in the reader's own zone, which the server doesn't know */
export function When({ at }: { at: string }) {
  const here = useSyncExternalStore(never, () => true, () => false);
  return <time dateTime={at}>{here ? new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""}</time>;
}

/** What people said about a deck, newest first */
export function CommentList({ comments, isOwner, onRemove, onCard, onAdd, inDeck }: {
  comments: DeckComment[]; isOwner: boolean; onRemove: (id: string) => Promise<string | null>; onCard?: (name: string) => void; /** Put a card someone named into the deck */ onAdd?: (name: string) => Promise<string | null>; inDeck: (name: string) => boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<{ id: string; text: string } | null>(null);
  const run = async (id: string, what: () => Promise<string | null>) => { setBusy(id); setError(null); const e = await what(); if (e) setError({ id, text: e }); setBusy(null); };
  const link = "inline-flex items-center min-h-11 md:min-h-8 font-medium underline underline-offset-2";
  return (
    <ul className="divide-y divide-paper-200 dark:divide-paper-800" data-quiet>
      {comments.map(c => (
        <li key={c.id} className="py-3 first:pt-0">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3"><strong className="break-words min-w-0">{c.name}</strong><span className={`text-xs tabular-nums ${soft}`}><When at={c.at} /></span></p>
          {c.card && <p className="text-sm">About {onCard && inDeck(c.card) ? <button type="button" onClick={() => onCard(c.card!)} className={link}>{frontOf(c.card)}</button> : <span className="font-medium">{frontOf(c.card)}{!inDeck(c.card) && " (no longer in the deck)"}</span>}</p>}
          {c.text && <p className="mt-0.5 whitespace-pre-wrap break-words">{c.text}</p>}
          {c.add && <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm"><span>Would add <strong>{c.add}</strong></span>{inDeck(c.add) ? <span className={soft}>It&apos;s in the deck.</span> : onAdd && <button type="button" disabled={busy === c.id} onClick={() => void run(c.id, () => onAdd(c.add!))} className={`${neutralBtn} min-h-11 md:min-h-9 !py-1`}><Plus className="w-4 h-4" aria-hidden /> Add it</button>}</p>}
          {(c.mine || isOwner) && <button type="button" disabled={busy === c.id} onClick={() => void run(c.id, () => onRemove(c.id))} className={`${link} text-sm ${soft}`}>{c.mine ? "Take it back" : "Delete"}</button>}
          {error?.id === c.id && <Problem>{error.text}</Problem>}
        </li>
      ))}
    </ul>
  );
}

/** Say something about the deck, or about one card of it */
export function CommentForm({ card, isOwner, onSay }: { card?: string; isOwner: boolean; onSay: (s: Saying) => Promise<string | null> }) {
  const id = useId(), [name, setName] = useState(() => (typeof window === "undefined" ? "" : lastSeen<string>("my-name") ?? "")), [text, setText] = useState(""), [add, setAdd] = useState(""), [names, setNames] = useState<string[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [done, setDone] = useState(false), q = add.trim();
  useEffect(() => {
    if (q.length < 3) return;
    const stop = new AbortController(), t = setTimeout(() => void scryfallGet<{ data: string[] }>(`/cards/autocomplete?q=${encodeURIComponent(q)}`, stop.signal).then(r => { if (!stop.signal.aborted) setNames((r?.data ?? []).slice(0, 12)); }, () => { /* it can be typed in full */ }), 300);
    return () => { clearTimeout(t); stop.abort(); };
  }, [q]);
  const say = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null); setDone(false);
    const wrong = await onSay({ text, ...(isOwner ? {} : { name }), ...(card ? { card } : {}), ...(q ? { add: q } : {}) });
    setBusy(false);
    if (wrong) return setError(wrong);
    if (!isOwner) keepLast("my-name", name.trim());
    setText(""); setAdd(""); setDone(true);
  };
  return (
    <form onSubmit={e => void say(e)} className="space-y-3">
      {!isOwner && <div><label htmlFor={`${id}-name`} className={labelCls}>Your name</label><input id={`${id}-name`} suppressHydrationWarning value={name} onChange={e => setName(e.target.value)} required maxLength={40} autoComplete="given-name" className={inputCls} /></div>}
      <div><label htmlFor={`${id}-text`} className={labelCls}>{card ? `What about ${frontOf(card)}?` : isOwner ? "Your comment" : "What would you change?"}</label><textarea id={`${id}-text`} rows={3} value={text} onChange={e => { setText(e.target.value); setDone(false); }} maxLength={MOST_WORDS} className={inputCls} /></div>
      {!isOwner && <div><label htmlFor={`${id}-add`} className={labelCls}>{card ? "A card to play instead" : "A card to add"} <span className="font-normal">(optional)</span></label><input id={`${id}-add`} value={add} onChange={e => setAdd(e.target.value)} list={`${id}-names`} maxLength={150} autoComplete="off" className={inputCls} /><datalist id={`${id}-names`}>{names.map(n => <option key={n} value={n} />)}</datalist></div>}
      {error && <Problem>{error}</Problem>}
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={busy || (!text.trim() && !q)} className={`${primaryBtn} min-h-11`}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Post it</button><span role="status" className={`text-sm ${soft}`}>{done && "Posted."}</span></div>
      {!isOwner && <p className={`text-xs ${soft}`}>Everyone with the link can see your name and what you write. You can take it back from this browser.</p>}
    </form>
  );
}
