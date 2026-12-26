"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { track } from "@/lib/usage";
import { CollectionError, applyOps, type CollectionBinder, type CollectionOp } from "@/lib/collection";
import type { KingdomRows, StoreRates } from "@/lib/storePrices";
import type { PastTrade } from "@/lib/trade";
import type { GridDoc, IndexDoc } from "@/lib/priceHistory";
import type { AppChangesApi } from "./AppChanges";
import type { ShareApi } from "./ShareTrades";

export interface CollectionChange { changed: CollectionBinder[]; deleted: string[] }
/** Where the collection is kept. The page uses /api/collection. */
export interface CollectionApi {
  load(): Promise<CollectionBinder[]>;
  /** Throws CollectionError when refused; any other error means it isn't known whether it arrived */
  change(request: string, ops: CollectionOp[]): Promise<CollectionChange>;
  /** Card Kingdom's prices, by Scryfall ID */
  kingdom?(ids: string[]): Promise<KingdomRows>;
  /** What the local store pays */
  rates?: { load(): Promise<StoreRates | null>; save(r: StoreRates): Promise<void> };
  /** Past prices: null when none are kept yet. `start` begins keeping them. */
  history?: { load(): Promise<{ index: IndexDoc; grids: GridDoc[] } | null>; start(): Promise<void> };
  /** What connected AI apps changed */
  appChanges?: AppChangesApi;
  /** The trade binder anyone with its link can see */
  share?: ShareApi;
  /** Trades that were recorded, newest first */
  trades?: { load(): Promise<PastTrade[]>; save(t: PastTrade): Promise<void>; remove(id: string): Promise<void> };
}

export interface Notice { text: string; undo?: CollectionOp[]; bad?: boolean }
interface Pending { request: string; ops: CollectionOp[]; done: string; canUndo: boolean }

const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * The collection, with changes shown at once and saved one after another. A change that can't be
 * saved is taken back and said so; the last one saved can be undone.
 */
export function useCollection(api: CollectionApi | null) {
  const [base, setBase] = useState<CollectionBinder[] | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const saved = useRef<CollectionBinder[]>([]);
  const queue = useRef<Pending[]>([]);
  const running = useRef(false);

  const keep = useCallback((b: CollectionBinder[]) => { saved.current = b; setBase(b); }, []);
  const load = useCallback(async () => {
    if (!api) return;
    const began = performance.now(), ms = () => Math.round(performance.now() - began);
    try { const b = await api.load(); keep(b); setLoadError(null); track("collection load", { ms: ms(), binders: b.length }); }
    catch (e) { track("collection load", { ms: ms(), error: e instanceof Error ? e.message : String(e) }); setLoadError(e instanceof Error ? e.message : "Couldn't load your collection."); }
  }, [api, keep]);
  useEffect(() => { void load(); }, [load]);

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
    while (queue.current.length) {
      const p = queue.current[0], before = new Map(saved.current.map(b => [b.id, b]));
      const began = performance.now(), told = (tries: number, error?: string) => track("collection change", { ops: p.ops.map(o => o.op).join(), undo: !p.canUndo, ms: Math.round(performance.now() - began), tries, error });
      let tries = 0;
      try {
        let result: CollectionChange;
        for (; ; tries++) {
          // The same request ID each time, so a change whose answer got lost isn't made twice
          try { result = await api.change(p.request, p.ops); break; }
          catch (e) { if (e instanceof CollectionError || tries >= 3) throw e; await pause(800 * 2 ** tries); }
        }
        told(tries + 1);
        const after = new Map(before);
        for (const b of result.changed) after.set(b.id, b);
        for (const id of result.deleted) after.delete(id);
        keep([...after.values()]);
        const was = (id: string) => { const b = before.get(id); return b ? { id, binder: b.binder, kind: b.kind, cards: b.cards } : null; };
        setNotice({
          text: p.done,
          undo: p.canUndo ? [{ op: "restore", binders: [
            ...result.changed.map(b => ({ id: b.id, rev: b.rev, was: was(b.id) })),
            ...result.deleted.filter(id => before.has(id)).map(id => ({ id, rev: null, was: was(id) })),
          ] }] : undefined,
        });
        queue.current.shift();
      } catch (e) {
        // Later changes may build on this one, so none of them can be trusted
        told(tries + 1, e instanceof Error ? e.message : String(e));
        const lost = queue.current.length;
        queue.current = [];
        setNotice({ bad: true, text: `${e instanceof Error ? e.message : "That couldn't be saved."}${lost > 1 ? ` ${lost} changes were not saved.` : ""}` });
        setPending([]);
        await load();
        break;
      }
      setPending([...queue.current]);
    }
    running.current = false;
    if (queue.current.length) void run();
  }, [api, keep, load]);

  /** Make changes. Returns what is wrong with them, or null when they are on their way. */
  const change = useCallback((ops: CollectionOp[], done: string, canUndo = true): string | null => {
    try { latest.current = [...applyOps(latest.current ?? [], ops).values()]; }
    catch (e) { return e instanceof CollectionError ? e.message : "That change can't be made."; }
    queue.current.push({ request: crypto.randomUUID(), ops, done, canUndo });
    setPending([...queue.current]);
    void run();
    return null;
  }, [run]);

  const saving = pending.length > 0;
  useEffect(() => {
    if (!saving) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saving]);

  return { binders, loadError, reload: load, change, saving, notice, setNotice };
}
export type CollectionStore = ReturnType<typeof useCollection>;
