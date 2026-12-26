// Changes to the collection made by connected AI apps, each kept with the binders as they were, so it can
// be undone from the app or on the Collection page. users/{uid}/collectionHistory, the last KEEP of them.

import { gunzipSync, gzipSync } from "node:zlib";
import { CollectionError, type CollectionBinder, type CollectionOp, type FileBinder } from "@/lib/collection";
import { changeCollection, type CollectionChange } from "./collection";
import { commit, getDoc, listDocs, type Write } from "./firestore";

/** Each binder a change touched: `rev` once changed (null: deleted), `before` it (null: it was new) */
interface Touch { id: string; rev: number | null; before: number | null }
interface HistoryDoc extends Record<string, unknown> { at: string; app: string; action: string; undone?: boolean; touched: string; was: string }
export interface AppChange { id: string; at: string; app: string; action: string; undone: boolean }

const KEEP = 60;
const dir = (uid: string) => `users/${uid}/collectionHistory`;
const pack = (was: FileBinder[]) => gzipSync(JSON.stringify(was)).toString("base64");
const unpack = (s: string) => JSON.parse(gunzipSync(Buffer.from(s, "base64")).toString("utf8")) as FileBinder[];

/** Make a change for an app and keep how things were, in the same commit. */
export async function changeAs(uid: string, app: string, action: string, ops: CollectionOp[]): Promise<CollectionChange & { id: string }> {
  // IDs sort by time, newest last
  const id = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
  const result = await changeCollection(uid, { request: `app-${id}`, ops }, (before, changed, deleted): Write[] => {
    const was = [...changed.map(b => b.id), ...deleted].flatMap(i => { const b = before.get(i); return b ? [{ id: b.id, binder: b.binder, kind: b.kind, cards: b.cards }] : []; });
    const touched: Touch[] = [...changed.map(b => ({ id: b.id, rev: b.rev, before: before.get(b.id)?.rev ?? null })), ...deleted.map(i => ({ id: i, rev: null, before: before.get(i)?.rev ?? null }))];
    const data: HistoryDoc = { at: new Date().toISOString(), app, action, touched: JSON.stringify(touched), was: pack(was) };
    return [{ create: `${dir(uid)}/${id}`, data }];
  });
  void tidy(uid);
  return { ...result, id };
}

async function tidy(uid: string) {
  try {
    const old = (await listDocs(dir(uid), ["at"])).map(d => d.id).sort().slice(0, -KEEP);
    if (old.length) await commit(old.map(i => ({ delete: `${dir(uid)}/${i}` })));
  } catch { /* the next change tries again */ }
}

/** The kept changes, newest first. */
export async function appChanges(uid: string): Promise<AppChange[]> {
  return (await listDocs<HistoryDoc>(dir(uid), ["at", "app", "action", "undone"])).map(d => ({ id: d.id, at: d.data.at, app: d.data.app, action: d.data.action, undone: !!d.data.undone })).sort((a, b) => b.id.localeCompare(a.id));
}

/** Put the binders a change touched back as they were. Refused if anything has changed them since. */
export async function undoAppChange(uid: string, id: string): Promise<CollectionChange & { action: string }> {
  const kept = /^[\w-]{4,40}$/.test(id) ? await getDoc<HistoryDoc>(`${dir(uid)}/${id}`) : null;
  if (!kept) throw new CollectionError("That change isn't kept anymore.");
  if (kept.data.undone) throw new CollectionError("That change was already undone.");
  const touched = JSON.parse(kept.data.touched) as Touch[], was = new Map(unpack(kept.data.was).map(b => [b.id, b]));
  const ops: CollectionOp[] = [{ op: "restore", binders: touched.map(t => ({ id: t.id, rev: t.rev, was: was.get(t.id) ?? null })) }];
  const result = await changeCollection(uid, { request: `undo-${id}`, ops }, () => [{ patch: `${dir(uid)}/${id}`, data: { undone: true }, ifUpdateTime: kept.updateTime }])
    .catch(e => { throw e instanceof CollectionError && /changed since/.test(e.message) ? new CollectionError("Those binders have changed since, so it can't be undone. If a later change here did that, undo it first.") : e; });
  await follow(uid, id, touched, result.changed);
  return { ...result, action: kept.data.action };
}

/** The binders are now as an earlier change left them, under a new number. Tell that change, so it can be undone next. */
async function follow(uid: string, id: string, touched: Touch[], now: CollectionBinder[]) {
  try {
    const renumber = new Map<string, number>(touched.flatMap(t => { const b = now.find(b => b.id === t.id); return b && t.before !== null ? [[`${t.id}/${t.before}`, b.rev] as const] : []; }));
    const writes = (await listDocs<HistoryDoc>(dir(uid), ["touched", "undone"])).filter(d => d.id < id && !d.data.undone).flatMap((d): Write[] => {
      const t = JSON.parse(d.data.touched) as Touch[], next = t.map(x => ({ ...x, rev: renumber.get(`${x.id}/${x.rev}`) ?? x.rev }));
      return JSON.stringify(t) === JSON.stringify(next) ? [] : [{ patch: `${dir(uid)}/${d.id}`, data: { touched: JSON.stringify(next) } }];
    });
    await commit(writes);
  } catch { /* undone all the same; only undoing the one before it is lost */ }
}
