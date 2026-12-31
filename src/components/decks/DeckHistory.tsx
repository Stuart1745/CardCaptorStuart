"use client";

import React, { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { Loader2 } from "lucide-react";
import { nothing, sizeOf, type DeckChange, type DeckVersion, type Lines } from "@/lib/deckHistory";
import type { Deck } from "@/lib/decks";
import { track } from "@/lib/usage";
import { Dialog, Problem, plural } from "../collection/ui";
import { neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { deckVersions, goBack } from "./historyApi";

const soft = "text-paper-600 dark:text-paper-300";
const when = (iso: string) => { const d = new Date(iso); return d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit" }); };
const named = (l: Lines) => `${l.qty > 1 ? `${l.qty} ` : ""}${l.name.split(" // ")[0]}`;
const FIRST = 8;

/** Card names after a word, the first few until the rest are asked for */
function Names({ label, cards }: { label: string; cards: string[] }) {
  const [all, setAll] = useState(false), more = cards.length - FIRST;
  if (!cards.length) return null;
  return <p><span className={`font-semibold ${soft}`}>{label}:</span> {(all || more < 3 ? cards : cards.slice(0, FIRST)).join(", ")}{!all && more >= 3 && <> <button type="button" onClick={() => setAll(true)} className="font-medium underline underline-offset-2">and {more} more</button></>}</p>;
}
const Change = ({ c, words }: { c: DeckChange; words: [string, string, string, string] }) => (
  <div className="space-y-1 text-sm">
    <Names label={words[0]} cards={c.added.map(named)} /><Names label={words[1]} cards={c.cut.map(named)} /><Names label={words[2]} cards={c.reprinted.map(n => n.split(" // ")[0])} /><Names label={words[3]} cards={c.also} />
  </div>
);

/** What was changed in a deck, newest first, and going back to before any of it */
export function DeckHistory({ user, deckId, onBack, onClose }: { user: User; deckId: string; onBack: (deck: Deck) => void; onClose: () => void }) {
  const [got, setGot] = useState<Awaited<ReturnType<typeof deckVersions>> | null>(null), [error, setError] = useState<string | null>(null), [said, setSaid] = useState<string | null>(null), [sure, setSure] = useState<string | null>(null), [busy, setBusy] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => { let gone = false; deckVersions(user, deckId).then(g => { if (!gone) { setGot(g); setError(null); } }, e => { if (!gone) setError(e instanceof Error ? e.message : "The history couldn't be loaded."); }); return () => { gone = true; }; }, [user, deckId, tries]);
  const back = async (v: DeckVersion) => {
    setBusy(true); setError(null);
    try {
      const deck = await goBack(user, deckId, v.id);
      onBack(deck); setSaid(got?.gone ? `${deck.name} is back.` : `${deck.name} is as it was before ${when(v.at)}. That can be taken back here too.`); setSure(null); setTries(n => n + 1);
      track("deck history", { did: "went back" });
    } catch (e) { setError(e instanceof Error ? e.message : "That couldn't be put back."); }
    setBusy(false);
  };
  return (
    <Dialog title="History" onClose={onClose}>
      <div aria-live="polite">
        {error && <div className="mb-3 flex flex-wrap items-center gap-3"><Problem>{error}</Problem>{!got && <button type="button" onClick={() => { setError(null); setTries(n => n + 1); }} className={neutralBtn}>Try again</button>}</div>}
        {said && <p role="status" className="mb-3 font-medium">{said}</p>}
      </div>
      {!got ? !error && <p role="status" className={`flex items-center gap-2 ${soft}`}><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading…</p>
        : !got.versions.length ? <p>Nothing yet. From now on, each time you save this deck, the version before is kept here.</p>
        : <p className={`text-sm ${soft}`}>The last 30 changes, made here or by an AI app you connected. Key cards you mark on the deck&apos;s page aren&apos;t listed by themselves.</p>}
      <ul className="mt-1 divide-y divide-paper-100 dark:divide-paper-800">
        {got?.versions.map(v => (
          <li key={v.id} className="py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><p className="font-semibold">{when(v.at)}</p><p className={`text-sm tabular-nums ${soft}`}>{v.app ? `Changed by ${v.app}` : v.action}. {plural(v.size, "card")} before.</p></div>
              {sure !== v.id && (nothing(v.back) ? <span className={`shrink-0 text-sm py-2 ${soft}`}>As it is now</span> : <button type="button" disabled={busy} onClick={() => { setSure(v.id); setSaid(null); }} aria-label={`Go back to before ${when(v.at)}`} className={`${neutralBtn} shrink-0`}>{got.gone ? "Bring it back" : "Go back"}</button>)}
            </div>
            <div className="mt-2"><Change c={v.did} words={["In", "Out", "Other printing", "Also changed"]} /></div>
            {sure === v.id && (
              <div className="mt-3 p-4 rounded-xl bg-paper-50 dark:bg-paper-800/60">
                {got.gone ? <p className="mb-3">The deck comes back with its {plural(v.size, "card")}.</p> : <><p className="mb-2 font-medium">Going back to before this change{sizeOf(v.back.added) + sizeOf(v.back.cut) > 0 ? " would:" : " changes no cards."}</p><Change c={v.back} words={["Put in", "Take out", "Other printing", "Change back"]} /><p className={`mt-2 text-sm ${soft}`}>Your binders aren&apos;t touched.</p></>}
                <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => void back(v)} className={primaryBtn}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} {got.gone ? "Bring it back" : "Go back to this"}</button><button type="button" disabled={busy} onClick={() => setSure(null)} className={quietBtn}>Cancel</button></div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
