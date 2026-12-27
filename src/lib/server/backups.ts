// Copies of the whole collection, so that a bad import or a slip can be taken back days later. One each
// day something changed, made with the daily prices (lib/server/priceHistory.ts).
// users/{uid}/backups/{id}: what it is, with the binders as gzipped JSON in parts/{0,1,...}.
// They are in the same database as the collection: they help against mistakes, not against losing the
// database. Export on the Collection page makes a copy to keep elsewhere.
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { compare, toKeep, type Backup, type BinderDiff } from "@/lib/backups";
import { CollectionError, countOf, type CollectionBinder, type FileBinder } from "@/lib/collection";
import { changeCollection, readCollection, type CollectionChange } from "./collection";
import { ConflictError, commit, getDoc, listDocs, type Write } from "./firestore";

interface BackupDoc extends Record<string, unknown> { at: string; cards: number; binders: number; why: Backup["why"]; parts: number; /** Hash of the binders, to see whether anything changed */ sum: string }
/** Under Firestore's 1 MiB a document */
const PART = 900_000;
const dir = (uid: string) => `users/${uid}/backups`;
const plain = (binders: CollectionBinder[]): FileBinder[] => [...binders].sort((a, b) => a.id.localeCompare(b.id)).map(b => ({ id: b.id, binder: b.binder, kind: b.kind, cards: b.cards }));

const list = async (uid: string) => (await listDocs<BackupDoc>(dir(uid), ["at", "cards", "binders", "why", "parts", "sum"])).sort((a, b) => b.id.localeCompare(a.id));
/** The backups, newest first */
export const backups = async (uid: string): Promise<Backup[]> => (await list(uid)).map(({ id, data: { at, cards, binders, why } }) => ({ id, at, cards, binders, why }));

/** Keep a copy of the collection as it is. False when it is the same as in the newest backup, or empty. */
export async function backUp(uid: string, why: Backup["why"] = "day", now = new Date()): Promise<boolean> {
  const had = await list(uid), day = now.toISOString().slice(0, 10);
  if (why === "day" && had.some(b => b.id.slice(0, 10) === day && b.data.why === "day")) return false;
  const binders = plain(await readCollection(uid)), text = JSON.stringify(binders), sum = createHash("sha256").update(text).digest("hex");
  if (!binders.some(b => b.cards.length) || had[0]?.data.sum === sum) return false;
  const bytes = new Uint8Array(gzipSync(text)), id = why === "day" ? day : `${day}-${now.toISOString().slice(11, 19).replace(/:/g, "")}`, parts = Math.ceil(bytes.length / PART);
  const data: BackupDoc = { at: now.toISOString(), cards: countOf(binders.filter(b => b.kind !== "list").flatMap(b => b.cards)), binders: binders.length, why, parts, sum };
  try {
    await commit([{ create: `${dir(uid)}/${id}`, data }, ...Array.from({ length: parts }, (_, i): Write => ({ set: `${dir(uid)}/${id}/parts/${i}`, data: { bytes: bytes.subarray(i * PART, (i + 1) * PART) } }))]);
  } catch (e) { if (e instanceof ConflictError) return false; throw e; }
  // Only once the new one is safe
  const keep = toKeep([id, ...had.map(b => b.id)], day), gone = had.filter(b => !keep.has(b.id));
  if (gone.length) await commit(gone.flatMap((b): Write[] => [{ delete: `${dir(uid)}/${b.id}` }, ...Array.from({ length: b.data.parts }, (_, i) => ({ delete: `${dir(uid)}/${b.id}/parts/${i}` }))])).catch(() => { /* the next one tries again */ });
  return true;
}

/** The binders in a backup. Refused when a part is missing or it isn't what was saved. */
async function open(uid: string, id: string): Promise<{ binders: FileBinder[]; at: string }> {
  const kept = /^\d{4}-\d\d-\d\d(-\d{6})?$/.test(id) ? await getDoc<BackupDoc>(`${dir(uid)}/${id}`) : null;
  if (!kept) throw new CollectionError("That backup isn't kept anymore.");
  const parts = await Promise.all(Array.from({ length: kept.data.parts }, (_, i) => getDoc<{ bytes: Uint8Array }>(`${dir(uid)}/${id}/parts/${i}`)));
  let text = "";
  try { text = gunzipSync(Buffer.concat(parts.map(p => p!.data.bytes))).toString("utf8"); } catch { /* checked below */ }
  if (createHash("sha256").update(text).digest("hex") !== kept.data.sum) throw new CollectionError("That backup is damaged. Nothing was changed; try another one.");
  return { binders: JSON.parse(text) as FileBinder[], at: kept.data.at };
}

export async function compareBackup(uid: string, id: string): Promise<BinderDiff[]> {
  const [then, now] = await Promise.all([open(uid, id), readCollection(uid)]);
  return compare(then.binders, plain(now));
}

/** Put the collection, or one binder, back as it was in a backup. How it is now is backed up first. */
export async function putBack(uid: string, id: string, only?: string, now = new Date()): Promise<CollectionChange> {
  const { binders } = await open(uid, id), was = new Map(binders.map(b => [b.id, b]));
  await backUp(uid, "before", now);
  const have = await readCollection(uid), rev = new Map(have.map(b => [b.id, b.rev])), differ = new Set(compare(binders, plain(have)).map(d => d.id));
  const ids = (only === undefined ? [...differ] : [only]).filter(i => differ.has(i));
  if (!ids.length) throw new CollectionError("Nothing is different from that backup.");
  if (only !== undefined) {
    const b = was.get(only), clash = b && have.find(h => h.id !== only && h.binder.trim().toLowerCase() === b.binder.trim().toLowerCase());
    if (clash) throw new CollectionError(`Another binder is called "${b.binder}" now. Rename it first.`);
  }
  return changeCollection(uid, { request: `back-${crypto.randomUUID()}`, ops: [{ op: "restore", binders: ids.map(i => ({ id: i, rev: rev.get(i) ?? null, was: was.get(i) ?? null })) }] });
}
