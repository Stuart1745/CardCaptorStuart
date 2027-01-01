"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, ExternalLink, Loader2, MessageSquare } from "lucide-react";
import { lastSeen, keepLast } from "@/lib/lastSeen";
import { unread, type DeckComment, type DeckShare, type SharedDeck } from "@/lib/sharedDeck";
import { soft } from "../brew/parts";
import { Dialog, Problem, plural } from "../collection/ui";
import { dangerBtn, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { useEventsApi } from "../useEventsApi";
import { CommentForm, CommentList, type Saying } from "./Comments";

const seenKey = (s: DeckShare) => `shared-${s.id}`;
export const newIn = (s: DeckShare) => unread(s, lastSeen<string>(seenKey(s)));
const said = (e: unknown) => (e instanceof Error ? e.message : "That didn't work. Try again in a moment.");

/** The owner's links to decks being built: null while loading or when they couldn't be loaded */
export function useDeckShares() {
  const { call, isHost } = useEventsApi("/api/shared-decks"), [shares, setShares] = useState<DeckShare[] | null>(null);
  useEffect(() => { if (!isHost) return; let live = true; call<{ shares: DeckShare[] }>().then(r => { if (live) setShares(r.shares); }, () => { /* decks can be built without it */ }); return () => { live = false; }; }, [call, isHost]);
  const share = useCallback(async (brew: string) => { const s = (await call<{ share: DeckShare }>("", "POST", { brew })).share; setShares(l => [...(l ?? []).filter(x => x.brew !== brew), s]); return s; }, [call]);
  const stop = useCallback(async (brew: string) => { await call(`?brew=${encodeURIComponent(brew)}`, "DELETE"); setShares(l => (l ?? []).filter(x => x.brew !== brew)); }, [call]);
  /** As many comments as there are now, all of them read */
  const saw = useCallback((s: DeckShare, comments: DeckComment[]) => {
    keepLast(seenKey(s), new Date().toISOString());
    setShares(l => (l ?? []).map(x => (x.id === s.id ? { ...x, comments: comments.length, said: comments.filter(c => !c.owner).map(c => c.at) } : x)));
  }, []);
  return { shares, share, stop, saw, call };
}
export type DeckShares = ReturnType<typeof useDeckShares>;

/** In the builder: make the link, and read what friends said */
export function ShareDeck({ brew, name, shares, before, inDeck, onCard, onAdd, onClose }: {
  brew: string; name: string; shares: DeckShares; /** Save the deck first, so the link shows it */ before: () => Promise<void>; inDeck: (name: string) => boolean; onCard: (name: string) => void; onAdd: (name: string) => Promise<string | null>; onClose: () => void;
}) {
  const s = shares.shares?.find(x => x.brew === brew), { call, saw } = shares, [comments, setComments] = useState<DeckComment[] | null>(null);
  const [busy, setBusy] = useState(false), [copied, setCopied] = useState(false), [stopping, setStopping] = useState(false), [error, setError] = useState<string | null>(null);
  const id = s?.id, url = id ? `${window.location.origin}/decks/shared/${id}` : "";
  const now = useCallback((l: DeckComment[]) => { setComments(l); if (id) saw({ id, brew, comments: 0, said: [] }, l); }, [id, brew, saw]);
  useEffect(() => { if (!id) return; let live = true; call<{ deck: SharedDeck }>(`/${id}`).then(r => { if (live) now(r.deck.comments); }, e => { if (live) setError(said(e)); }); return () => { live = false; }; }, [id, call, now]);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 2000); return () => clearTimeout(t); }, [copied]);
  const run = async (what: () => Promise<unknown>) => { setBusy(true); setError(null); try { await what(); } catch (e) { setError(said(e)); } finally { setBusy(false); } };
  const change = async (path: string, method: "POST" | "DELETE", body?: Saying) => { try { now((await call<{ comments: DeckComment[] }>(path, method, body)).comments); return null; } catch (e) { return said(e); } };

  if (!s) return (
    <Dialog title="Share this deck" onClose={onClose} footer={<div className="flex justify-end"><button type="button" disabled={busy} onClick={() => void run(async () => { await before(); await shares.share(brew); })} className={`${primaryBtn} min-h-11`}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Make a link</button></div>}>
      <p className="max-w-prose">Friends with the link see {name} as it is at the time, and can comment on it or name cards to add. They don&apos;t need an account. They can&apos;t change anything, or see which cards you own.</p>
      {error && <div className="mt-3"><Problem>{error}</Problem></div>}
    </Dialog>
  );
  return (
    <Dialog title="Shared deck" onClose={onClose}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => setError(`Copy it from here: ${url}`))} className={`${primaryBtn} min-h-11`}>{copied ? <Check className="w-4 h-4" aria-hidden /> : <Copy className="w-4 h-4" aria-hidden />} <span aria-live="polite">{copied ? "Copied" : "Copy the link"}</span></button>
        <Link href={`/decks/shared/${s.id}`} className={`${neutralBtn} min-h-11`}>See it <ExternalLink className="w-4 h-4" aria-hidden /></Link>
        <button type="button" onClick={() => setStopping(true)} className={`${dangerBtn} min-h-11`}>Stop sharing</button>
      </div>
      {stopping && <div className="mt-4 p-4 rounded-xl bg-paper-100 dark:bg-paper-800"><p>The link stops working for everyone, and the comments are deleted. Sharing again makes a new link.</p>
        <div className="flex gap-2 mt-3"><button type="button" disabled={busy} onClick={() => void run(async () => { await shares.stop(brew); onClose(); })} className={`${primaryBtn} min-h-11`}>Stop sharing</button><button type="button" onClick={() => setStopping(false)} className={`${quietBtn} min-h-11`}>Keep it</button></div></div>}
      {error && <div className="mt-3"><Problem>{error}</Problem></div>}
      <details className="mt-3"><summary className={`cursor-pointer min-h-11 flex items-center text-sm font-medium underline underline-offset-2`}>Show a code to scan</summary><div className="mx-auto w-fit bg-white p-4 rounded-xl border border-paper-200"><QRCodeSVG value={url} size={200} level="M" title={`QR code for ${name}`} /></div></details>
      <h3 className="font-brand font-bold text-lg mt-4 mb-3">Comments</h3>
      {comments === null ? !error && <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading…</p>
        : comments.length ? <CommentList comments={comments} isOwner inDeck={inDeck} onCard={onCard} onAdd={onAdd} onRemove={c => change(`/${s.id}?comment=${encodeURIComponent(c)}`, "DELETE")} /> : <p className={soft}>Nobody has said anything yet.</p>}
      {comments && <div className="mt-5 pt-5 border-t border-paper-200 dark:border-paper-800"><CommentForm isOwner onSay={c => change(`/${s.id}`, "POST", c)} /></div>}
    </Dialog>
  );
}

/** How a link is doing, in a few words */
export function ShareNote({ share }: { share: DeckShare }) {
  const fresh = newIn(share);
  return <span className="inline-flex items-center gap-1.5"><MessageSquare className="w-4 h-4" aria-hidden /> {fresh ? plural(fresh, "new comment") : share.comments ? `Shared, ${plural(share.comments, "comment")}` : "Shared"}</span>;
}
