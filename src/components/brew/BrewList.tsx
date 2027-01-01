"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, FileUp, Loader2, Plus, X } from "lucide-react";
import { brewCard, haves, identityOf, missingOf, packCards, pictureOf, shelfOf, stockOf, tally, unpackCards, type Brew, type BrewCard, type Package } from "@/lib/brew";
import { scryfallGet } from "@/lib/cardPrices";
import type { Card } from "@/lib/cardSearch";
import { rulesFor } from "@/lib/deckCheck";
import { commanderIdeas, draftFor, draftText, poolOf } from "@/lib/deckIdeas";
import { inDecks } from "@/lib/deckPlaces";
import { MOST_FILES, MOST_TEXT, SHARED_KEY, asList, nameFrom, type Incoming } from "@/lib/deckImport";
import { DECK_FORMATS, isCommanderDeck, newDeckId, parseDecklist, type Deck } from "@/lib/decks";
import type { CollectionBinder } from "@/lib/collection";
import { keepLast, lastSeen } from "@/lib/lastSeen";
import { track } from "@/lib/usage";
import { ManaIcon } from "../ManaIcon";
import { NO_LANDS, useFacts, useLands } from "../build/useFile";
import { useCollection, type CollectionApi } from "../collection/useCollection";
import { Dialog, Problem, cardImage, plural } from "../collection/ui";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { BracketField, ThemePicker, Themes } from "./Aim";
import { ImportError, importDeck } from "./importDeck";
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
  const [brews, setBrews] = useState<Brew[] | null>(readList), [packages, setPackages] = useState<Package[] | null>(null), [failed, setFailed] = useState(false), [making, setMaking] = useState(false), [shared, setShared] = useState<Incoming[]>([]), [notes, setNotes] = useState<string[]>([]), { shares } = useDeckShares();
  useEffect(() => {
    let live = true;
    api.brews.load().then(l => { if (!live) return; setBrews(l); keepLast("brews", l.map(b => ({ ...b, cards: packCards(b.cards) }))); }, () => { if (live) setFailed(true); });
    api.packages.load().then(l => { if (live) setPackages(l); }, () => { /* said above */ });
    return () => { live = false; };
  }, [api]);
  // Sent here from ManaBox or another app: the dialog opens with it filled in
  // eslint-disable-next-line react-hooks/set-state-in-effect -- it is only there in the browser, once
  useEffect(() => { const l = takeShared(); if (l.length) { setShared(l); setMaking(true); } }, []);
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
      {notes.length > 0 && <div role="alert" className={`mb-4 p-4 flex items-start justify-between gap-3 ${panelCls}`}><div className="text-sm"><p className="font-semibold">Some lines couldn&apos;t be found and were left out:</p><ul className="mt-1 space-y-1">{notes.map(n => <li key={n}>{n}</li>)}</ul></div><button type="button" aria-label="Dismiss" onClick={() => setNotes([])} className="p-1"><X className="w-4 h-4" aria-hidden /></button></div>}
      {!brews ? !failed && <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading your decks…</p>
        : !brews.length ? <p className="max-w-prose">Nothing here yet. Start with a commander, a draft made from your cards, a deck from ManaBox, Moxfield or Archidekt, or a deck from your Deck Hub.</p>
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
      {making && <NewDeck api={api} binders={binders} shared={shared} onMany={(l, n) => { setBrews(b => [...l, ...b ?? []]); setNotes(n); }} onClose={() => { setMaking(false); setShared([]); }} />}
    </>
  );
}

const STARTS = [["commander", "A commander"], ["draft", "My cards"], ["list", "Import"], ["hub", "A deck I have"], ["empty", "Nothing"]] as const;
type Start = (typeof STARTS)[number][0];
/** Decks sent here from another app on the phone (app/share/deck), once */
const takeShared = (): Incoming[] => { try { const s = sessionStorage.getItem(SHARED_KEY); sessionStorage.removeItem(SHARED_KEY); const l = JSON.parse(s ?? "[]"); return Array.isArray(l) ? l : []; } catch { return []; } };

/** Start a deck: from a commander, a draft of owned cards, a list, file or link, a deck on the hub, or nothing */
function NewDeck({ api, binders, shared, onMany, onClose }: { api: BrewApi; binders: CollectionBinder[] | null; /** What came from another app */ shared: Incoming[]; /** Several decks were brought in at once */ onMany: (brews: Brew[], notes: string[]) => void; onClose: () => void }) {
  const router = useRouter(), [start, setStart] = useState<Start>(shared.length ? "list" : "commander"), [name, setName] = useState(shared.length === 1 ? shared[0].name : ""), [format, setFormat] = useState("Commander"), [text, setText] = useState(shared.length === 1 ? shared[0].text : ""), [boss, setBoss] = useState<Card | null>(null);
  const [files, setFiles] = useState<Incoming[]>(shared.length > 1 ? shared : []), [done, setDone] = useState(0), [themes, setThemes] = useState<string[]>([]), [aim, setAim] = useState<number | undefined>(), [picking, setPicking] = useState(false);
  const [hub, setHub] = useState<Deck[] | null>(null), [deck, setDeck] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), led = start === "commander" || start === "draft";
  const facts = useFacts(led || picking), lands = useLands(start === "draft"), many = start === "list" && files.length > 0;
  const pool = useMemo(() => (binders ? poolOf(binders, false) : null), [binders]), shelf = useMemo(() => (binders ? shelfOf(binders, "") : null), [binders]);
  const mine = useMemo(() => (facts.data && pool ? commanderIdeas(facts.data, pool, themes) : null), [facts.data, pool, themes]);
  useEffect(() => { if (start !== "hub" || hub) return; let live = true; api.hub.load().then(l => { if (live) setHub(l.filter(d => d.cards?.length)); }, () => { if (live) setError("Your Deck Hub couldn't be loaded."); }); return () => { live = false; }; }, [start, hub, api]);

  const choose = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const l = [...e.target.files ?? []].slice(0, MOST_FILES); e.target.value = ""; setError(null);
    if (!l.length) return;
    const big = l.find(f => f.size > MOST_TEXT);
    if (big) return setError(`${big.name} is too large for a decklist.`);
    const read = await Promise.all(l.map(async f => ({ name: nameFrom(f.name), text: asList(await f.text()) })));
    if (read.length === 1) { setFiles([]); setText(read[0].text); setName(n => n || read[0].name); } else setFiles(read);
  };
  const bringMany = async () => {
    setBusy(true); setError(null);
    const made: Brew[] = [], notes: string[] = [], left: Incoming[] = [];
    let why = "";
    for (const [i, f] of files.entries()) {
      setDone(i + 1);
      try { const r = await importDeck(api, f, { format, themes, aim }, shelf); made.push(r.brew); if (r.missed.length) notes.push(`${r.brew.name}: ${r.missed.join(", ")}`); }
      catch (e) { left.push(f); why ||= e instanceof ImportError ? `${f.name || "A deck"}: ${e.message}` : "Scryfall or the site didn't answer. Try again in a moment."; }
    }
    if (made.length) { track("deck builder", { did: "start", from: "files", decks: made.length, failed: left.length }); onMany(made, notes); }
    if (!left.length) return onClose();
    setFiles(left); setDone(0); setBusy(false); setError(`${made.length ? `${plural(made.length, "deck")} came in. ` : ""}${plural(left.length, "deck")} couldn't be brought in. ${why}`);
  };
  const make = async () => {
    if (many) return bringMany();
    setBusy(true); setError(null);
    try {
      let cards: BrewCard[] = [], missed: string[] = [], called = name.trim(), brew: Brew;
      if (start === "hub") {
        const from = hub?.find(d => d.id === deck);
        if (!from) { setBusy(false); return setError("Pick a deck first."); }
        return router.push(`/decks/brew/${encodeURIComponent(await openInBuilder(api, from))}`);
      }
      if (start === "list") {
        if (!text.trim()) { setBusy(false); return setError("Choose a file, or paste a list or a link first."); }
        ({ brew, missed } = await importDeck(api, { name: "", text }, { name: called, format, themes, aim }, shelf));
      } else {
        if (led) {
          if (!boss) { setBusy(false); return setError("Pick a commander first."); }
          cards = [brewCard(boss, { board: "commander", copy: stockOf(shelf, boss.name)?.copy })];
          called ||= frontOf(boss.name).split(",")[0];
          if (start === "draft") {
            const idea = mine?.find(i => i.name === boss.name) ?? { name: boss.name, colors: "", reasons: [], fits: 0, score: 0 }, r = await fromLines(parseDecklist(draftText(idea, draftFor(boss.name, facts.data!, pool!, lands.data ?? NO_LANDS, { themes, bracket: aim }))).filter(l => l.board !== "commander"), shelf);
            cards = [...cards, ...r.cards]; missed = r.missed;
          }
        }
        const at = new Date().toISOString();
        brew = { id: `brew-${newDeckId(called || "deck")}`, name: called || "New deck", format: led && format !== "Brawl" ? "Commander" : format, cards, ...(themes.length ? { themes } : {}), ...(aim ? { aim } : {}), made: at, at };
        await api.brews.save(brew); keepBrew(brew);
      }
      track("deck builder", { did: "start", from: start, cards: brew.cards.length, missed: missed.length, themes: themes.length, bracket: brew.aim ?? 0 });
      if (missed.length) try { sessionStorage.setItem("ccs-brew-missed", JSON.stringify(missed)); } catch { /* it opens without saying so */ }
      router.push(`/decks/brew/${encodeURIComponent(brew.id)}`);
    } catch (e) { setError(e instanceof ImportError ? e.message : "That didn't work. Check your connection and try again."); setBusy(false); }
  };
  const go = many ? (busy ? `Bringing in ${done} of ${files.length}` : `Bring in ${plural(files.length, "deck")}`) : start === "list" ? "Bring it in" : "Start building", one = led || isCommanderDeck({ format });
  return (
    <Dialog title="New deck" wide onClose={onClose} footer={<div className="flex items-center justify-end gap-3"><button type="button" disabled={busy || (start === "draft" && (!facts.data || !pool))} onClick={() => void make()} className={primaryBtn}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} {go}</button></div>}>
      <div className="space-y-5">
        <div>
          <span className={labelCls}>Start from</span>
          <div role="group" aria-label="Start from" className="flex flex-wrap gap-2">{STARTS.map(([v, l]) => <button key={v} type="button" aria-pressed={start === v} onClick={() => { setStart(v); setError(null); }} className={`min-h-11 px-4 rounded-full border text-sm font-medium transition-colors ${start === v ? "border-sakura-600 bg-sakura-100 dark:bg-sakura-950 dark:border-sakura-400" : "border-paper-300 dark:border-paper-700"}`}>{l}</button>)}</div>
          {start === "draft" && <p className={`mt-2 text-sm ${soft}`}>A first 99 for that commander from cards you have that aren&apos;t in another deck.</p>}
        </div>
        {start === "list" && (
          <div className="space-y-4">
            <div>
              <label className={`${neutralBtn} min-h-11 cursor-pointer focus-within:ring-2 focus-within:ring-sakura-500`}><FileUp className="w-4 h-4" aria-hidden /> Choose files<input type="file" multiple accept=".txt,.csv,.dec,text/plain,text/csv" onChange={e => void choose(e)} className="sr-only" /></label>
              <ul className={`mt-2 space-y-1 text-sm max-w-prose ${soft}`}>
                <li><strong className="font-semibold">ManaBox:</strong> open the deck, tap the three dots, then Export, and choose that file here. Several at once is fine.</li>
                <li><strong className="font-semibold">Archidekt:</strong> paste the deck&apos;s link below.</li>
                <li><strong className="font-semibold">Moxfield:</strong> on the deck&apos;s page choose Export, copy the list, and paste it below. Its links can&apos;t be read.</li>
              </ul>
            </div>
            {many ? (
              <div>
                <h3 className={labelCls}>{plural(files.length, "deck")} to bring in</h3>
                <ul className={`divide-y divide-paper-100 dark:divide-paper-800 ${panelCls}`}>{files.map((f, i) => <li key={`${f.name}${i}`} className="flex items-center justify-between gap-3 pl-4 pr-2 py-1"><span className="min-w-0"><span className="block font-medium truncate">{f.name || `Deck ${i + 1}`}</span><span className={`block text-sm tabular-nums ${soft}`}>{plural(parseDecklist(f.text).reduce((n, l) => n + l.qty, 0), "card")}</span></span><button type="button" disabled={busy} aria-label={`Leave out ${f.name || `deck ${i + 1}`}`} onClick={() => setFiles(l => l.filter(x => x !== f))} className="p-3"><X className="w-4 h-4" aria-hidden /></button></li>)}</ul>
              </div>
            ) : (
              <div><label className={labelCls} htmlFor="nd-list">Or paste a list or an Archidekt link</label><textarea id="nd-list" rows={9} value={text} onChange={e => setText(e.target.value)} placeholder={"Commander\n1 Kaalia of the Vast\n\nDeck\n1 Sol Ring\n1 Arcane Signet"} className={`${inputCls} font-mono text-sm`} /><p className={`mt-1.5 text-sm ${soft}`}>Lists from Arena and MTGO work too. Categories and tags are kept.</p></div>
            )}
          </div>
        )}
        {start !== "hub" && (
          <div className="grid sm:grid-cols-2 gap-4">
            {!many && <div><label className={labelCls} htmlFor="nd-name">Name</label><input id="nd-name" value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder={boss && led ? frontOf(boss.name).split(",")[0] : "Can wait"} className={inputCls} /></div>}
            <div><label className={labelCls} htmlFor="nd-format">Format</label><select id="nd-format" value={format} onChange={e => setFormat(e.target.value)} className={inputCls}>{(led ? ["Commander", "Brawl"] : DECK_FORMATS).map(f => <option key={f}>{f}</option>)}</select></div>
            {one && <BracketField id="nd-bracket" value={aim} onChange={setAim} />}
            {one && <div><span className={labelCls}>Themes</span>{!picking && <div className="flex flex-wrap gap-2"><Themes value={themes} facts={facts.data} onRemove={t => setThemes(l => l.filter(x => x !== t))} /><button type="button" onClick={() => setPicking(true)} className={`${neutralBtn} min-h-11`}>{themes.length ? "Change" : "Pick themes"}</button></div>}{picking && <button type="button" onClick={() => setPicking(false)} className={`${neutralBtn} min-h-11`}>Done</button>}</div>}
          </div>
        )}
        {picking && one && start !== "hub" && <div className={`p-4 ${panelCls}`}>{facts.data ? <ThemePicker value={themes} onChange={setThemes} facts={facts.data} commanders={boss && led ? [boss.name] : []} /> : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading the themes…</p>}</div>}
        {led && <PickCommander value={boss} onPick={setBoss} owned={mine?.map(i => ({ name: i.name, id: i.copy!.id, fits: i.fits })) ?? null} themed={themes.length > 0} brawl={format === "Brawl"} />}
        {start === "hub" && (!hub ? !error && <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading your Deck Hub…</p>
          : <div><label className={labelCls} htmlFor="nd-deck">Deck</label><select id="nd-deck" value={deck} onChange={e => setDeck(e.target.value)} className={inputCls}><option value="">Pick one</option>{hub.map(d => <option key={d.id} value={d.id}>{d.name}{d.apart ? " (taken apart)" : ""}</option>)}</select><p className={`mt-1.5 text-sm ${soft}`}>Work on it here, then save it back. The deck on your hub stays as it is until you do.</p></div>)}
        {/* On a phone the end of the dialog is out of sight when the button is pressed */}
        {error && <div key={error} ref={el => el?.scrollIntoView({ block: "nearest" })}><Problem>{error}</Problem></div>}
      </div>
    </Dialog>
  );
}

/** Find a commander: the owner's own first, or any by name */
export function PickCommander({ value, onPick, owned, themed, brawl, start = "mine" }: { /** Themes were picked, and order the owned ones */ themed?: boolean; /** "any": no choice between owned and all */ start?: "mine" | "any"; value: Card | null; onPick: (c: Card) => void; owned: { name: string; id: string; fits: number }[] | null; brawl: boolean }) {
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
      <p aria-live="polite" className="min-h-6 text-sm">{value ? <>Commander: <strong>{value.name}</strong></> : any ? "The most played come first." : themed ? "The ones that ask for your themes come first." : "The ones your cards support best come first."}</p>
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
