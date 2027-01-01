"use client";

import Link from "next/link";
import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, doc, getDocs, writeBatch } from "firebase/firestore";
import { Hammer, Layers, HeartPulse, Lightbulb, Plus, Shield, PackageOpen, Swords, Users } from "lucide-react";
import { DeckCard } from "@/components/DeckCard";
import { deckValues } from "@/lib/cardPrices";
import { DeckEditor } from "@/components/DeckEditor";
import { useAuth, useOwnerSpot } from "@/components/AuthProvider";
import { db } from "@/lib/firebase";
import { isAdminUser } from "@/lib/admin";
import { BRACKETS, BRACKET_SUMMARY, DEFAULT_DECKS, type Deck, deckBracket } from "@/lib/decks";

/** Hub filters: everything, the automatic groups (precon or not, bracket) and the pods. */
type Filter = "all" | "precon" | "own" | "apart" | `bracket:${number}` | `pod:${string}`;

function matches(deck: Deck, f: Filter): boolean {
  if (f === "all") return true;
  if (f === "precon") return !!deck.precon;
  if (f === "own") return !deck.precon;
  if (f === "apart") return !!deck.apart;
  if (f.startsWith("bracket:")) return deckBracket(deck)?.value === Number(f.slice("bracket:".length));
  return !!deck.pods?.includes(f.slice("pod:".length));
}

const NO_DECKS: Deck[] = [];

export default function DecksPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user), ownerSpot = useOwnerSpot();
  const router = useRouter();
  // Null until they have loaded: showing the built-in ones meanwhile made the page jump when they changed
  const [loaded, setDecks] = useState<Deck[] | null>(null), decks = loaded ?? NO_DECKS;
  // Market value of each deck's printings, for signed-in visitors
  const [values, setValues] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!user || !decks.length) return;
    let cancelled = false;
    deckValues(decks)
      .then(v => { if (!cancelled) setValues(Object.fromEntries(Object.entries(v).map(([id, d]) => [id, d.total]))); })
      .catch(() => { /* Scryfall unreachable: no value stickers */ });
    return () => { cancelled = true; };
  }, [user, decks]);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  // A pod tag on a deck page links here as /decks?pod=Name
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("pod");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the URL after hydration
    if (p) setFilter(`pod:${p}`);
  }, []);
  const allPods = [...new Set(decks.flatMap(d => d.pods ?? []))].sort((a, b) => a.localeCompare(b));
  const brackets = [...new Set(decks.map(d => deckBracket(d)?.value).filter((v): v is number => !!v))].sort((a, b) => a - b);
  const precons = decks.filter(d => d.precon).length;
  const shown = decks.filter(d => matches(d, filter));
  const pickPod = (p: string) => { setFilter(`pod:${p}`); window.scrollTo({ top: 0, behavior: "smooth" }); };

  /** One filter chip; the active one gets the gel-pen circle. */
  const chip = (f: Filter, label: string, title?: string) => {
    const active = filter === f;
    const count = decks.filter(d => matches(d, f)).length;
    return (
      <button key={f} type="button" aria-pressed={active} title={title} onClick={() => setFilter(active && f !== "all" ? "all" : f)}
        className={`text-sm px-3 py-1.5 rounded-full border font-medium transition-colors ${active
          ? "gel-circle bg-transparent border-transparent text-sakura-700 dark:text-sakura-300"
          : "bg-white dark:bg-paper-900 border-paper-200 dark:border-paper-700 text-paper-700 dark:text-paper-300 hover:bg-paper-50 dark:hover:bg-paper-800"}`}>
        {label} <span className={active ? "opacity-75" : "text-paper-500"}>{count}</span>
      </button>
    );
  };
  const rowLabel = "inline-flex items-center gap-1.5 text-sm font-semibold text-paper-600 dark:text-paper-400 w-full sm:w-24 shrink-0";

  useEffect(() => {
    const load = async () => {
      if (!db || !navigator.onLine) return setDecks(was => was ?? DEFAULT_DECKS);
      try {
        const snap = await getDocs(collection(db, "decks"));
        if (snap.empty) {
          // First admin visit: save the original hard-coded decks (refused for everyone else).
          if (isAdmin) {
            const batch = writeBatch(db);
            for (const { id, ...data } of DEFAULT_DECKS) batch.set(doc(db, "decks", id), data);
            await batch.commit();
          }
          setDecks(DEFAULT_DECKS);
        } else {
          const all = snap.docs.map(d => ({ id: d.id, ...d.data() } as Deck));
          // What isn't together goes last
          all.sort((a, b) => Number(!!a.apart) - Number(!!b.apart) || (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.name.localeCompare(b.name));
          setDecks(all);
        }
      } catch {
        // Database unavailable: the built-in decks.
        setDecks(was => was ?? DEFAULT_DECKS);
      }
    };
    load();
    // Re-run once auth restores so the admin seed isn't attempted anonymously.
  }, [user?.uid, isAdmin]);

  return (
    <main className="flex-1 bg-transparent p-4 md:p-8">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-3xl font-brand font-bold text-paper-900 dark:text-paper-50"><span className="washi">Deck Hub</span></h1>
            <p className="text-paper-500 dark:text-paper-400 mt-1">Your constructed decks, with shareable QR codes.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/life" className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 py-2 font-medium rounded-lg transition-colors whitespace-nowrap bg-paper-100 dark:bg-paper-800 text-paper-700 dark:text-paper-200 hover:bg-paper-200 dark:hover:bg-paper-700">
              <HeartPulse className="w-4 h-4" aria-hidden />
              Life counter
            </Link>
            {ownerSpot !== null && (
              <>
              <Link href="/decks/brew" className={`${ownerSpot} flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 py-2 font-medium rounded-lg transition-colors whitespace-nowrap bg-paper-100 dark:bg-paper-800 text-paper-700 dark:text-paper-200 hover:bg-paper-200 dark:hover:bg-paper-700`}>
                <Hammer className="w-4 h-4" aria-hidden />
                Deck builder
              </Link>
              <Link href="/decks/build" className={`${ownerSpot} flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 py-2 font-medium rounded-lg transition-colors whitespace-nowrap bg-paper-100 dark:bg-paper-800 text-paper-700 dark:text-paper-200 hover:bg-paper-200 dark:hover:bg-paper-700`}>
                <Lightbulb className="w-4 h-4" aria-hidden />
                What can I build?
              </Link>
              <Link href="/decks/pools" className={`${ownerSpot} flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 py-2 font-medium rounded-lg whitespace-nowrap transition-colors bg-paper-100 dark:bg-paper-800 text-paper-700 dark:text-paper-200 hover:bg-paper-200 dark:hover:bg-paper-700`}>
                <PackageOpen className="w-4 h-4" aria-hidden />
                Event pools
              </Link>
              <Link href="/decks/games" className={`${ownerSpot} flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 py-2 font-medium rounded-lg whitespace-nowrap transition-colors bg-paper-100 dark:bg-paper-800 text-paper-700 dark:text-paper-200 hover:bg-paper-200 dark:hover:bg-paper-700`}>
                <Swords className="w-4 h-4" aria-hidden />
                Game log
              </Link>
              <button
                type="button"
                onClick={() => setIsEditorOpen(true)}
                className={`${ownerSpot} flex flex-1 sm:flex-none items-center gap-2 px-4 py-2 bg-accent hover:bg-accent-hover text-on-accent font-medium rounded-lg shadow-sm transition-colors justify-center`}
              >
                <Plus className="w-4 h-4" />
                New Deck
              </button>
              </>
            )}
          </div>
        </div>

        {!loaded ? (
          <div key="loading">
            <p role="status" className="sr-only">Loading the decks…</p>
            <div aria-hidden className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 animate-pulse motion-reduce:animate-none">
              <div className="col-span-full h-32 rounded-xl bg-paper-100 dark:bg-paper-800" />
              {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-80 rounded-xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900" />)}
            </div>
          </div>
        ) : (
        <React.Fragment key="decks">
        <div className="flex flex-col gap-2.5 mb-6" role="group" aria-label="Filter decks">
          <div className="flex flex-wrap items-center gap-2">
            <span className={rowLabel}><Layers className="w-4 h-4" aria-hidden /> Show:</span>
            {chip("all", "All decks")}
            {precons > 0 && chip("precon", "Precons")}
            {precons > 0 && precons < decks.length && chip("own", "Own builds")}
            {decks.some(d => d.apart) && chip("apart", "Taken apart")}
          </div>
          {brackets.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className={rowLabel}><Shield className="w-4 h-4" aria-hidden /> Brackets:</span>
              {brackets.map(n => chip(`bracket:${n}`, `Bracket ${n} · ${BRACKETS[n]}`, BRACKET_SUMMARY[n]))}
              <Link href="/brackets" className="text-sm font-semibold text-sakura-700 dark:text-sakura-300 hover:underline underline-offset-2">What the brackets mean</Link>
            </div>
          )}
          {allPods.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className={rowLabel}><Users className="w-4 h-4" aria-hidden /> Pods:</span>
              {allPods.map(p => chip(`pod:${p}`, p))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {shown.map(deck => (
            <DeckCard key={deck.id} deck={deck} onPodSelect={pickPod} value={values[deck.id]} />
          ))}
        </div>
        </React.Fragment>
        )}
      </div>

      {isEditorOpen && (
        <DeckEditor
          allPods={allPods}
          onClose={() => setIsEditorOpen(false)}
          onSaved={saved => {
            setIsEditorOpen(false);
            setDecks(prev => [saved, ...(prev ?? []).filter(d => d.id !== saved.id)]);
            router.push(`/decks/${saved.id}`);
          }}
        />
      )}
    </main>
  );
}
