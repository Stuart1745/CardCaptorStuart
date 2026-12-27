// The collection without a connection, for the owner. This browser keeps the last collection it loaded and
// any changes that couldn't be sent yet (IndexedDB), and public/sw.js keeps the pages that show it.
// components/collection/useCollection.ts decides when to use them.

import type { CollectionBinder, CollectionOp } from "@/lib/collection";

/** The site couldn't be reached, so it isn't known whether a change arrived */
export class OfflineError extends Error {}

export interface Waiting { request: string; ops: CollectionOp[]; done: string; canUndo: boolean }
/** What this browser keeps */
export interface Keeper {
  read(): Promise<{ at: string; binders: CollectionBinder[] } | null>;
  keep(binders: CollectionBinder[]): Promise<void>;
  /** Changes not known to be saved, oldest first */
  waiting(): Promise<Waiting[]>;
  /** False when it couldn't be kept */
  add(w: Waiting): Promise<boolean>;
  drop(request: string): Promise<void>;
}

const NAME = "ccs-offline";
let opened: Promise<IDBDatabase> | null = null;
const open = () => (opened ??= new Promise<IDBDatabase>((yes, no) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("kept"); r.result.createObjectStore("waiting", { autoIncrement: true }); };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opened = null; }; yes(r.result); };
  r.onerror = () => { opened = null; no(r.error); };
}));
async function run<T>(store: "kept" | "waiting", mode: IDBTransactionMode, job: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const t = (await open()).transaction(store, mode), r = job(t.objectStore(store));
  return new Promise((yes, no) => { t.oncomplete = () => yes(r ? r.result : undefined); t.onerror = t.onabort = () => no(t.error); });
}
type Row = Waiting & { uid: string };
const eachRow = (act: (c: IDBCursorWithValue) => void) => run("waiting", "readwrite", s => { const r = s.openCursor(); r.onsuccess = () => { if (r.result) { act(r.result); r.result.continue(); } }; });

/** Everything is lost without harm if the browser won't keep it: the site is in charge. */
export const keeperFor = (uid: string): Keeper => ({
  read: () => run<{ at: string; binders: CollectionBinder[] }>("kept", "readonly", s => s.get(uid)).then(v => v ?? null, () => null),
  keep: binders => run("kept", "readwrite", s => s.put({ at: new Date().toISOString(), binders }, uid)).then(() => {}, () => {}),
  waiting: () => run<Row[]>("waiting", "readonly", s => s.getAll()).then(l => (l ?? []).filter(w => w.uid === uid), () => []),
  add: w => run("waiting", "readwrite", s => s.add({ ...w, uid } satisfies Row)).then(() => true, () => false),
  drop: request => eachRow(c => { if ((c.value as Row).request === request) c.delete(); }).then(() => {}, () => {}),
});

/** How many changes are still only on this device */
export const countWaiting = () => run<number>("waiting", "readonly", s => s.count()).then(n => n ?? 0, () => 0);

const worker = () => (process.env.NODE_ENV === "production" && typeof navigator !== "undefined" && "serviceWorker" in navigator ? navigator.serviceWorker : null);
let asked = false;
/** Keep the pages that work without a connection, as the site has them now. Once a visit. */
export async function keepPages(): Promise<void> {
  const w = worker();
  if (!w || asked) return;
  asked = true;
  try {
    await w.register(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/sw.js`, { updateViaCache: "none" });
    (await w.ready).active?.postMessage("keep pages");
  } catch { asked = false; /* the site works without it */ }
}

/** Signing out: take the collection off this device. */
/** What the Play Box page showed last, so that it opens settled (app/play-box/page.tsx) */
export const LAST_BOXES = "ccs-play-box-v1";

export async function forgetOffline(): Promise<void> {
  try { localStorage.removeItem(LAST_BOXES); } catch { /* private mode */ }
  await Promise.allSettled([run("kept", "readwrite", s => { s.clear(); }), run("waiting", "readwrite", s => { s.clear(); })]);
}
