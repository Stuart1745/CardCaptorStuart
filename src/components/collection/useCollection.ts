"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { track } from "@/lib/usage";
import { CollectionError, applyOps, type CollectionBinder, type CollectionOp } from "@/lib/collection";
import type { KingdomRows, StoreRates } from "@/lib/storePrices";
import type { PastTrade } from "@/lib/trade";
import type { GridDoc, IndexDoc } from "@/lib/priceHistory";
import { OfflineError, type Keeper, type Waiting } from "@/lib/offline";
import type { AppChangesApi } from "./AppChanges";
import type { BackupsApi } from "./Backups";
import type { ShareApi } from "./ShareTrades";
import type { CostsApi } from "./useCostGroups";

export interface CollectionChange { changed: CollectionBinder[]; deleted: string[] }
/** Where the collection is kept. The page uses /api/collection. */
export interface CollectionApi {
  load(): Promise<CollectionBinder[]>;
  /** Throws CollectionError when refused, OfflineError when the site can't be reached; after any other error it isn't known whether it arrived */
  change(request: string, ops: CollectionOp[]): Promise<CollectionChange>;
  /** What this browser keeps for when there is no connection */
  offline?: Keeper;
  /** Card Kingdom's prices, by Scryfall ID */
  kingdom?(ids: string[]): Promise<KingdomRows>;
  /** What Card Kingdom calls these printings: "name|edition" */
  kingdomNames?(ids: string[]): Promise<Record<string, string>>;
  /** What the local store pays */
  rates?: { load(): Promise<StoreRates | null>; save(r: StoreRates): Promise<void> };
  /** Past prices: null when none are kept yet. `start` begins keeping them. */
  history?: { load(): Promise<{ index: IndexDoc; grids: GridDoc[] } | null>; start(): Promise<void> };
  /** What connected AI apps changed */
  appChanges?: AppChangesApi;
  /** Copies of the collection from earlier days */
  backups?: BackupsApi;
  /** What groups of cards cost together */
  costs?: CostsApi;
  /** The trade binder anyone with its link can see */
  share?: ShareApi;
  /** Trades that were recorded, newest first */
  trades?: { load(): Promise<PastTrade[]>; save(t: PastTrade): Promise<void>; remove(id: string): Promise<void> };
}

/** `late`: about changes made without a connection, not what was just done here */
export interface Notice { text: string; undo?: CollectionOp[]; bad?: boolean; late?: boolean }
/** `late`: it had to wait for a connection, so what was made after it stands on its own */
interface Pending extends Waiting { late?: boolean; /** Settles once this browser has kept it, or can't */ stored?: Promise<void> }

const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * The collection, with changes shown at once and saved one after another. A change that can't be
 * saved is taken back and said so; the last one saved can be undone.
 * Without a connection it shows the collection as this browser last had it, and keeps changes here until
 * the site can be reached. They are only sent once the collection has been loaded again.
 */
export function useCollection(api: CollectionApi | null) {
  const [base, setBase] = useState<CollectionBinder[] | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const saved = useRef<CollectionBinder[]>([]);
  const queue = useRef<Pending[]>([]);
  const running = useRef(false);
  /** Whether what is shown came from the site, not from what this browser kept */
  const fresh = useRef(false);
  /** Requests this browser has kept, so they outlast the page */
  const kept = useRef(new Set<string>());
  const [asOf, setAsOf] = useState<string | null>(null), [waiting, setWaiting] = useState(false);

  const keep = useCallback((b: CollectionBinder[]) => { saved.current = b; setBase(b); void api?.offline?.keep(b); }, [api]);
  /** Whether the site answered */
  const load = useCallback(async (): Promise<boolean> => {
    if (!api) return false;
    const began = performance.now(), ms = () => Math.round(performance.now() - began);
    try { const b = await api.load(); fresh.current = true; keep(b); setAsOf(null); setLoadError(null); track("collection load", { ms: ms(), binders: b.length }); return true; }
    catch (e) { if (!(e instanceof OfflineError)) track("collection load", { ms: ms(), error: e instanceof Error ? e.message : String(e) }); setLoadError(e instanceof Error ? e.message : "Couldn't load your collection."); return false; }
  }, [api, keep]);
  const loading = useRef<Promise<boolean> | null>(null);
  /** One at a time, so an answer from before a change can't arrive after it */
  const loadOnce = useCallback(() => (loading.current ??= load().finally(() => { loading.current = null; })), [load]);

  const binders = useMemo(() => {
    if (!base) return null;
    let now = base;
    for (const p of pending) try { now = [...applyOps(now, p.ops).values()]; } catch { /* the server will say why */ }
    return [...now].sort((a, b) => a.binder.localeCompare(b.binder));
  }, [base, pending]);
  const latest = useRef(binders);
  useEffect(() => { latest.current = binders; }, [binders]);

  const run = useCallback(async () => {
    if (running.current || !api) return;
    running.current = true;
    const missed: string[] = [];
    /** Leave the rest for when there is a connection */
    const hold = () => { fresh.current = false; for (const p of queue.current) p.late = true; setWaiting(true); };
    while (queue.current.length) {
      // What this browser kept may be old, so nothing is changed, or could be undone, from there
      if (!fresh.current && !(await loadOnce())) { hold(); break; }
      const p = queue.current[0];
      await p.stored;
      const before = new Map(saved.current.map(b => [b.id, b]));
      const began = performance.now(), told = (tries: number, error?: string) => track("collection change", { ops: p.ops.map(o => o.op).join(), undo: !p.canUndo, ms: Math.round(performance.now() - began), tries, error });
      let tries = 0;
      try {
        let result: CollectionChange;
        for (; ; tries++) {
          // The same request ID each time, so a change whose answer got lost isn't made twice
          try { result = await api.change(p.request, p.ops); break; }
          catch (e) { if (e instanceof CollectionError || tries >= 3 || (e instanceof OfflineError && !navigator.onLine)) throw e; await pause(800 * 2 ** tries); }
        }
        told(tries + 1);
        setWaiting(false);
        void api.offline?.drop(p.request);
        const after = new Map(before);
        for (const b of result.changed) after.set(b.id, b);
        for (const id of result.deleted) after.delete(id);
        keep([...after.values()]);
        const was = (id: string) => { const b = before.get(id); return b ? { id, binder: b.binder, kind: b.kind, cards: b.cards } : null; };
        // If anything else changed these binders meanwhile, putting them back as they were here would lose that
        const ours = result.changed.every(b => b.rev <= (before.get(b.id)?.rev ?? 0) + 1);
        setNotice({
          text: p.done,
          undo: p.canUndo && ours ? [{ op: "restore", binders: [
            ...result.changed.map(b => ({ id: b.id, rev: b.rev, was: was(b.id) })),
            ...result.deleted.filter(id => before.has(id)).map(id => ({ id, rev: null, was: was(id) })),
          ] }] : undefined,
        });
        queue.current.shift();
      } catch (e) {
        told(tries + 1, e instanceof Error ? e.message : String(e));
        if (e instanceof OfflineError && api.offline && kept.current.has(p.request)) { hold(); break; }
        void api.offline?.drop(p.request);
        setWaiting(false);
        // Made without a connection: each stands on its own, and the server refuses what no longer fits
        if (p.late && e instanceof CollectionError) { missed.push(`${p.done}: ${e.message}`); queue.current.shift(); setPending([...queue.current]); continue; }
        // Later changes may build on this one, so none of them can be trusted
        const lost = queue.current.length;
        for (const q of queue.current) void api.offline?.drop(q.request);
        queue.current = [];
        setNotice({ bad: true, text: `${e instanceof Error ? e.message : "That couldn't be saved."}${lost > 1 ? ` ${lost} changes were not saved.` : ""}` });
        setPending([]);
        await load();
        break;
      }
      setPending([...queue.current]);
    }
    running.current = false;
    if (missed.length) setNotice({ bad: true, late: true, text: `Made without a connection, and couldn't be saved. ${missed.join(" ")}` });
    if (missed.length) void load();
    if (queue.current.length && !queue.current.some(p => p.late)) void run();
  }, [api, keep, load, loadOnce]);

  // What this browser has first, then what the site has, then any changes that were waiting
  useEffect(() => {
    if (!api) return;
    let gone = false;
    fresh.current = false;
    void (async () => {
      const [had, waited] = await Promise.all([api.offline?.read(), api.offline?.waiting()]);
      if (gone) return;
      if (had && !fresh.current) { saved.current = had.binders; setBase(had.binders); setAsOf(had.at); }
      const more = (waited ?? []).filter(w => !queue.current.some(p => p.request === w.request)).map(w => ({ ...w, late: true }));
      for (const w of more) kept.current.add(w.request);
      queue.current.unshift(...more);
      if (more.length) setPending([...queue.current]);
      if (queue.current.length) void run(); else await loadOnce();
    })();
    return () => { gone = true; };
  }, [api, loadOnce, run]);
  // Back in touch: load, and send what was waiting
  const cut = waiting || asOf !== null;
  useEffect(() => {
    if (!cut) return;
    const again = () => { if (document.visibilityState === "hidden") return; if (queue.current.length) void run(); else void loadOnce(); };
    const timer = setInterval(again, 30_000);
    window.addEventListener("online", again); document.addEventListener("visibilitychange", again);
    return () => { clearInterval(timer); window.removeEventListener("online", again); document.removeEventListener("visibilitychange", again); };
  }, [cut, run, loadOnce]);

  /** Make changes. Returns what is wrong with them, or null when they are on their way. */
  const change = useCallback((ops: CollectionOp[], done: string, canUndo = true): string | null => {
    try { latest.current = [...applyOps(latest.current ?? [], ops).values()]; }
    catch (e) { return e instanceof CollectionError ? e.message : "That change can't be made."; }
    const p: Pending = { request: crypto.randomUUID(), ops, done, canUndo };
    queue.current.push(p);
    setPending([...queue.current]); setNotice(null);
    // Kept here before it is sent, so closing the page can't lose it
    p.stored = api?.offline?.add({ request: p.request, ops, done, canUndo }).then(ok => { if (ok) kept.current.add(p.request); });
    void run();
    return null;
  }, [run, api]);

  const saving = pending.length > 0 && !waiting;
  useEffect(() => {
    if (!saving) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saving]);

  return {
    binders, loadError, reload: load, change, saving, notice, setNotice,
    /** When what is shown was loaded, if that wasn't now; null once the site has answered */
    asOf: loadError ? asOf : null,
    /** Changes only on this device so far */
    waiting: waiting ? pending.length : 0,
  };
}
export type CollectionStore = ReturnType<typeof useCollection>;
