"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Loader2, Plus } from "lucide-react";
import { brewCard, haves, identityOf, missingOf, packCards, pictureOf, shelfOf, stockOf, tally, unpackCards, type Brew, type BrewCard, type Package } from "@/lib/brew";
import { scryfallGet } from "@/lib/cardPrices";
import type { Card } from "@/lib/cardSearch";
import { rulesFor } from "@/lib/deckCheck";
import { commanderIdeas, draftFor, draftText, poolOf } from "@/lib/deckIdeas";
import { inDecks } from "@/lib/deckPlaces";
import { DECK_FORMATS, newDeckId, parseDecklist, type Deck } from "@/lib/decks";
import type { CollectionBinder } from "@/lib/collection";
import { keepLast, lastSeen } from "@/lib/lastSeen";
import { track } from "@/lib/usage";
import { ManaIcon } from "../ManaIcon";
import { NO_LANDS, useFacts, useLands } from "../build/useFile";
import { useCollection, type CollectionApi } from "../collection/useCollection";
import { Dialog, Problem, cardImage, plural } from "../collection/ui";
import { inputCls, labelCls, primaryBtn, quietBtn } from "../formStyles";
import { PackageShelf } from "./Packages";
import { openInBuilder } from "./openInBuilder";
import { cardsByName, fromLines, learn } from "./cardsByName";
import { Choices, frontOf, panelCls, soft } from "./parts";
import { keepBrew } from "./useBrew";
import { DECKS_FAILED, useInDecks } from "./useInDecks";
import type { BrewApi } from "./useBrewApi";
import { ShareNote, useDeckShares } from "../shared/ShareDeck";

type Kept = Omit<Brew, "cards"> & { cards: string };
const readList = () => lastSeen<Kept[]>("brews")?.map(k => ({ ...k, cards: unpackCards(k.cards) })) ?? null;


/** Every deck being built, and the packages that go into them */
export function BrewList({ api, cards }: { api: BrewApi; cards: CollectionApi }) {
  const { binders: kept } = useCollection(cards), placed = useInDecks(api.hub.load, kept), { binders, decks } = placed;
  const [brews, setBrews] = useState<Brew[] | null>(readList), [packages, setPackages] = useState<Package[] | null>(null), [failed, setFailed] = useState(false), [making, setMaking] = useState(false), { shares } = useDeckShares();
  useEffect(() => {
    let live = true;
    api.brews.load().then(l => { if (!live) return; setBrews(l); keepLast("brews", l.map(b => ({ ...b, cards: packCards(b.cards) }))); }, () => { if (live) setFailed(true); });
    api.packages.load().then(l => { if (live) setPackages(l); }, () => { /* said above */ });
    return () => { live = false; };
  }, [api]);
  const shown = useMemo(() => (brews ?? []).map(b => {
    // Its own deck on the hub, under another name by now, doesn't keep its cards from it
    const own = b.deckId && decks?.find(d => d.id === b.deckId), mine = binders && kept && decks && own && own.name.trim().toLowerCase() !== b.name.trim().toLowerCase() ? inDecks(kept, decks, own.id) : binders, m = mine ? missingOf(haves(b.cards, mine, b.name)) : null, n = (l: { missing: number }[]) => l.reduce((t, x) => t + x.missing, 0);
    return { b, size: tally(b.cards).size, none: m && n(m.none), busy: m && n(m.busy) };
  }), [brews, binders, decks, kept]);

  return (
    <>
      <Link href="/decks" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Deck Hub</Link>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-3xl font-brand font-bold"><span className="washi">Decks I&apos;m building</span></h1>
        <button type="button" onClick={() => setMaking(true)} className={primaryBtn}><Plus className="w-4 h-4" aria-hidden /> New deck</button>
      </div>
      {placed.failed && <div className="mb-4"><Problem>{DECKS_FAILED}</Problem></div>}
      {failed && <div className="mb-4"><Problem>Your decks couldn&apos;t be loaded{brews ? ", so this is how they were last time" : ""}. Reload to try again.</Problem></div>}
      {!brews ? !failed && <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading your decks…</p>
        : !brews.length ? <p className="max-w-prose">Nothing here yet. Start with a commander, a draft made from your cards, a list you have, or a deck from your Deck Hub.</p>
        : (
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {shown.map(({ b, size, none, busy }) => {
              const boss = b.cards.filter(c => c.board === "commander"), cover = boss[0] ?? b.cards.find(c => !/\bLand\b/.test(c.type)), ci = identityOf(b.cards) ?? "", of = rulesFor(b.format, size)?.size;
              return (
                <li key={b.id}>
                  <Link href={`/decks/brew/${encodeURIComponent(b.id)}`} className={`block h-full overflow-hidden hover:shadow-md transition-shadow ${panelCls}`}>
                    <span className="block aspect-[5/2] bg-paper-200 dark:bg-paper-800">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {cover && <img src={pictureOf(cover.printing, "art_crop")} alt="" className="w-full h-full object-cover object-[center_25%]" />}
                    </span>
                    <span className="block p-4">
                      <span className="flex items-start justify-between gap-3"><span className="font-semibold text-lg leading-snug">{b.name}</span><span className="shrink-0 flex gap-1 mt-1">{[...ci].map(c => <ManaIcon key={c} symbol={c} size={20} />)}</span></span>
                      <span className={`block text-sm ${soft}`}>{boss.length ? boss.map(c => frontOf(c.name)).join(" and ") : b.format}</span>
                      <span className="block mt-2 text-sm tabular-nums">{of ? `${size} of ${of} cards` : plural(size, "card")}{none !== null && size > 0 && (none || busy ? `, ${[none && `${none} to get`, busy && `${busy} in other decks`].filter(Boolean).join(", ")}` : ", all yours")}</span>
                      {shares?.filter(s => s.brew === b.id).map(s => <span key={s.id} className="block mt-1 text-sm font-medium"><ShareNote share={s} /></span>)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      <section aria-labelledby="packages-heading" className="mt-12">
        <h2 id="packages-heading" className="text-2xl font-brand font-bold mb-1">Packages</h2>
        <p className={`mb-4 max-w-prose ${soft}`}>Cards you put into decks together, like your ramp or a combo. Open a deck to add one to it.</p>
        <PackageShelf api={api} packages={packages} onChange={setPackages} binders={binders} />
      </section>
      {making && <NewDeck api={api} binders={binders} onClose={() => setMaking(false)} />}
    </>
  );
}

const STARTS = [["commander", "A commander"], ["draft", "My cards"], ["list", "A list"], ["hub", "A deck I have"], ["empty", "Nothing"]] as const;
type Start = (typeof STARTS)[number][0];
/** Start a deck: from a commander, a draft of owned cards, a list, a deck on the hub, or nothing */
function NewDeck({ api, binders, onClose }: { api: BrewApi; binders: CollectionBinder[] | null; onClose: () => void }) {
  const router = useRouter(), [start, setStart] = useState<Start>("commander"), [name, setName] = useState(""), [format, setFormat] = useState("Commander"), [text, setText] = useState(""), [boss, setBoss] = useState<Card | null>(null);
  const [hub, setHub] = useState<Deck[] | null>(null), [deck, setDeck] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const facts = useFacts(start === "draft" || start === "commander"), lands = useLands(start === "draft");
  const pool = useMemo(() => (binders ? poolOf(binders, false) : null), [binders]), shelf = useMemo(() => (binders ? shelfOf(binders, "") : null), [binders]);
  const mine = useMemo(() => (facts.data && pool ? commanderIdeas(facts.data, pool) : null), [facts.data, pool]), led = start === "commander" || start === "draft";
  useEffect(() => { if (start !== "hub" || hub) return; let live = true; api.hub.load().then(l => { if (live) setHub(l.filter(d => d.cards?.length)); }, () => { if (live) setError("Your Deck Hub couldn't be loaded."); }); return () => { live = false; }; }, [start, hub, api]);

  const make = async () => {
    setBusy(true); setError(null);
    try {
      let cards: BrewCard[] = [], missed: string[] = [], called = name.trim();
      if (led) {
        if (!boss) { setBusy(false); return setError("Pick a commander first."); }
        cards = [brewCard(boss, { board: "commander", copy: stockOf(shelf, boss.name)?.copy })];
        called ||= frontOf(boss.name).split(",")[0];
        if (start === "draft") {
          const idea = mine?.find(i => i.name === boss.name) ?? { name: boss.name, colors: "", reasons: [], fits: 0, score: 0 }, r = await fromLines(parseDecklist(draftText(idea, draftFor(boss.name, facts.data!, pool!, lands.data ?? NO_LANDS))).filter(l => l.board !== "commander"), shelf);
          cards = [...cards, ...r.cards]; missed = r.missed;
        }
      } else if (start === "list") {
        const lines = parseDecklist(text);
        if (!lines.length) { setBusy(false); return setError("Paste a list first, one card a line."); }
        ({ cards, missed } = await fromLines(lines, shelf));
        if (!cards.length) { setBusy(false); return setError("None of those are cards Scryfall knows."); }
        called ||= frontOf(cards.find(c => c.board === "commander")?.name ?? "New deck").split(",")[0];
      } else if (start === "hub") {
        const from = hub?.find(d => d.id === deck);
        if (!from) { setBusy(false); return setError("Pick a deck first."); }
        return router.push(`/decks/brew/${encodeURIComponent(await openInBuilder(api, from))}`);
      }
      const at = new Date().toISOString(), brew: Brew = { id: `brew-${newDeckId(called || "deck")}`, name: called || "New deck", format: led && format !== "Brawl" ? "Commander" : format, cards, made: at, at };
      await api.brews.save(brew);
      keepBrew(brew); track("deck builder", { did: "start", from: start, cards: cards.length, missed: missed.length });
      if (missed.length) try { sessionStorage.setItem("ccs-brew-missed", JSON.stringify(missed)); } catch { /* it opens without saying so */ }
      router.push(`/decks/brew/${encodeURIComponent(brew.id)}`);
    } catch { setError("That didn't work. Check your connection and try again."); setBusy(false); }
  };
  return (
    <Dialog title="New deck" wide onClose={onClose} footer={<div className="flex items-center justify-end gap-3"><button type="button" disabled={busy || (start === "draft" && (!facts.data || !pool))} onClick={() => void make()} className={primaryBtn}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Start building</button></div>}>
      <div className="space-y-5">
        <div>
          <span className={labelCls}>Start from</span>
          <div role="group" aria-label="Start from" className="flex flex-wrap gap-2">{STARTS.map(([v, l]) => <button key={v} type="button" aria-pressed={start === v} onClick={() => { setStart(v); setError(null); }} className={`min-h-11 px-4 rounded-full border text-sm font-medium transition-colors ${start === v ? "border-sakura-600 bg-sakura-100 dark:bg-sakura-950 dark:border-sakura-400" : "border-paper-300 dark:border-paper-700"}`}>{l}</button>)}</div>
          {start === "draft" && <p className={`mt-2 text-sm ${soft}`}>A first 99 for that commander from cards you have that aren&apos;t in another deck.</p>}
        </div>
        {start !== "hub" && (
          <div className="grid sm:grid-cols-2 gap-4">
            <div><label className={labelCls} htmlFor="nd-name">Name</label><input id="nd-name" value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder={boss && led ? frontOf(boss.name).split(",")[0] : "Can wait"} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="nd-format">Format</label><select id="nd-format" value={format} onChange={e => setFormat(e.target.value)} className={inputCls}>{(led ? ["Commander", "Brawl"] : DECK_FORMATS).map(f => <option key={f}>{f}</option>)}</select></div>
          </div>
        )}
        {led && <PickCommander value={boss} onPick={setBoss} owned={mine?.map(i => ({ name: i.name, id: i.copy!.id, fits: i.fits })) ?? null} brawl={format === "Brawl"} />}
        {start === "list" && <div><label className={labelCls} htmlFor="nd-list">Your list</label><textarea id="nd-list" rows={9} value={text} onChange={e => setText(e.target.value)} placeholder={"Commander\n1 Kaalia of the Vast\n\nDeck\n1 Sol Ring\n1 Arcane Signet"} className={`${inputCls} font-mono text-sm`} /><p className={`mt-1.5 text-sm ${soft}`}>An export from Archidekt, Moxfield, ManaBox or Arena works. Their categories are kept.</p></div>}
        {start === "hub" && (!hub ? !error && <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading your Deck Hub…</p>
          : <div><label className={labelCls} htmlFor="nd-deck">Deck</label><select id="nd-deck" value={deck} onChange={e => setDeck(e.target.value)} className={inputCls}><option value="">Pick one</option>{hub.map(d => <option key={d.id} value={d.id}>{d.name}{d.apart ? " (taken apart)" : ""}</option>)}</select><p className={`mt-1.5 text-sm ${soft}`}>Work on it here, then save it back. The deck on your hub stays as it is until you do.</p></div>)}
        {error && <Problem>{error}</Problem>}
      </div>
    </Dialog>
  );
}

/** Find a commander: the owner's own first, or any by name */
export function PickCommander({ value, onPick, owned, brawl, start = "mine" }: { /** "any": no choice between owned and all */ start?: "mine" | "any"; value: Card | null; onPick: (c: Card) => void; owned: { name: string; id: string; fits: number }[] | null; brawl: boolean }) {
  const [from, setFrom] = useState<"mine" | "any">(start), [text, setText] = useState(""), [found, setFound] = useState<{ of: string; cards: Card[] } | null>(null), [error, setError] = useState(false), [busy, setBusy] = useState<string | null>(null);
  const q = text.trim().toLowerCase(), any = from === "any", key = `${brawl}|${q}`;
  useEffect(() => {
    if (!any) return;
    const stop = new AbortController(), t = setTimeout(() => {
      scryfallGet<{ data: Card[] }>(`/cards/search?unique=cards&order=edhrec&q=${encodeURIComponent(`${q.replaceAll('"', "")} is:${brawl ? "brawler" : "commander"} legal:${brawl ? "brawl" : "commander"} game:paper -st:memorabilia prefer:usd-low`)}`, stop.signal)
        .then(r => { if (!stop.signal.aborted) { setFound({ of: key, cards: (r?.data ?? []).slice(0, 30) }); setError(false); } }, () => { if (!stop.signal.aborted) setError(true); });
    }, q ? 350 : 0);
    return () => { clearTimeout(t); stop.abort(); };
  }, [any, q, brawl, key]);
  const list = any ? (found?.of === key ? found.cards.map(c => ({ name: c.name, id: c.id, note: undefined as string | undefined, card: c })) : null) : owned && owned.filter(o => o.name.toLowerCase().includes(q)).slice(0, 30).map(o => ({ name: o.name, id: o.id, note: `${o.fits} fit`, card: undefined }));
  const pick = async (o: { name: string; card?: Card }) => {
    if (o.card) { learn([o.card]); return onPick(o.card); }
    setBusy(o.name);
    try { const c = [...(await cardsByName([o.name])).values()][0]; if (c) onPick(c); } catch { setError(true); } finally { setBusy(null); }
  };
  return (
    <div>
      <div className="flex flex-wrap items-end gap-3 mb-3">
        {start === "mine" && <Choices label="Which commanders" options={[["mine", "Mine"], ["any", "Any"]] as const} value={from} onPick={setFrom} />}
        <input type="search" aria-label="Find a commander" value={text} onChange={e => setText(e.target.value)} placeholder="Find a commander" className={`${inputCls} flex-1 min-w-40`} />
      </div>
      {error && <Problem>Scryfall didn&apos;t answer. Try again in a moment.</Problem>}
      <p aria-live="polite" className="min-h-6 text-sm">{value ? <>Commander: <strong>{value.name}</strong></> : any ? "The most played come first." : "The ones your cards support best come first."}</p>
      {!list ? !error && <p role="status" className="flex items-center gap-2 py-4"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> {any ? "Looking…" : "Going through your cards…"}</p>
        : !list.length ? <p className={`py-4 ${soft}`}>{any ? "No commander matches." : <>None of yours match. <button type="button" onClick={() => setFrom("any")} className="font-semibold underline underline-offset-2">Look at all of them</button></>}</p>
        : (
          <ul className="mt-1 grid grid-cols-3 sm:grid-cols-5 gap-3 max-h-[24rem] overflow-y-auto p-1 -m-1">
            {list.map(o => { const on = value?.name === o.name; return (
              <li key={o.name}>
                <button type="button" aria-pressed={on} aria-label={o.name} onClick={() => void pick(o)} className={`relative block w-full aspect-[488/680] rounded-[4.5%/3.2%] overflow-hidden bg-paper-200 dark:bg-paper-800 ${on ? "ring-4 ring-sakura-600 dark:ring-sakura-400" : "ring-1 ring-paper-900/10 dark:ring-white/10 hover:ring-2 hover:ring-sakura-500"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={cardImage(o.id, "normal")} alt="" loading="lazy" className="w-full h-full object-cover" />
                  {busy === o.name && <span className="absolute inset-0 grid place-items-center bg-paper-950/50"><Loader2 className="w-6 h-6 animate-spin text-white" aria-hidden /></span>}
                </button>
                {o.note && <span className={`block mt-1 text-xs tabular-nums ${soft}`}>{o.note}</span>}
              </li>
            ); })}
          </ul>
        )}
    </div>
  );
}
