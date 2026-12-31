"use client";

import { useCallback, useRef } from "react";
import type { CostGroup } from "@/lib/scan/groups";

/** Where groups of cards with a known cost are kept, for how they did (/collection/groups) */
export interface CostsApi {
  /** Newest first */
  load(): Promise<CostGroup[]>;
  save(g: CostGroup): Promise<void>;
  remove(id: string): Promise<void>;
}

/** Note what a group cost when its cards are saved, and take that back if the save is refused or undone. */
export function useCostGroups(api: CostsApi | undefined) {
  const last = useRef<{ made: string; gone: CostGroup[] } | null>(null), queue = useRef<Promise<unknown>>(Promise.resolve());
  const then = useCallback((run: () => Promise<unknown>) => (queue.current = queue.current.then(run).catch(() => { /* kept on this device and sent later */ })), []);
  /** Null when what was just saved has no cost, so that there is nothing to take back. `instead`: it covers every card added to that binder that day, so groups noted for the same cards make way */
  const note = useCallback((g: CostGroup | null, instead?: boolean) => {
    if (!api || !g) { last.current = null; return; }
    const mine = last.current = { made: g.id, gone: [] as CostGroup[] };
    void then(async () => {
      if (instead) mine.gone = (await api.load()).filter(x => x.id === g.id || (x.on === g.on && x.to === g.to));
      for (const x of mine.gone) if (x.id !== g.id) await api.remove(x.id);
      await api.save(g);
    });
  }, [api, then]);
  const takeBack = useCallback(() => {
    const was = last.current;
    last.current = null;
    if (!api || !was) return queue.current;
    return then(async () => { if (!was.gone.some(x => x.id === was.made)) await api.remove(was.made); for (const x of was.gone) await api.save(x); });
  }, [api, then]);
  /** Once everything so far is saved */
  const settled = useCallback(() => queue.current, []);
  return { note, takeBack, settled };
}
