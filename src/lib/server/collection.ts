// Changes to the card collection, on the server. Each request is a list of operations applied
// together: the binders they touch are read, changed with the same code the page uses
// (lib/collection.ts) and saved in one commit that is refused if any of them changed meanwhile.
// So a moved card can't be lost or doubled, whatever the connection does.

import * as z from "zod/v4";
import { CollectionError, applyOps, countOf, paidOf, type CollectionBinder, type CollectionCard, type CollectionOp } from "@/lib/collection";
import { ConflictError, commit, getDoc, listDocs, type Write } from "./firestore";

interface BinderDoc extends Record<string, unknown> { binder: string; kind: string; cards?: string; importedAt?: string; rev?: number; edited?: boolean; done?: string[] }

/** Firestore's limit is 1 MiB a document; past this a binder is full. The largest today is 171 KB. */
const FULL = 900_000;
/** How many request IDs a binder remembers, so a request sent twice is only done once */
const REMEMBER = 30;

const id = z.string().regex(/^[\w-]{1,120}$/);
const name = z.string().trim().min(1).max(80);
const quantity = z.number().int().min(1).max(9999);
const card = z.strictObject({
  n: z.string().min(1).max(300), s: z.string().max(10), sn: z.string().max(200), cn: z.string().max(20), r: z.string().max(2), q: quantity,
  id: z.uuid(), f: z.enum(["foil", "etched"]).optional(), p: z.number().min(0).max(1_000_000).optional(), c: z.string().max(20).optional(), l: z.string().max(10).optional(), a: z.string().max(10),
  misprint: z.boolean().optional(), altered: z.boolean().optional(), signed: z.boolean().optional(), proxy: z.boolean().optional(),
});
const pick = z.strictObject({ from: id, key: z.string().max(200), q: quantity });
const cards = z.array(card).max(50_000);
const fileBinder = z.strictObject({ id, binder: name, kind: z.string().max(20), cards });
const Request_ = z.strictObject({
  /** Made up by the browser for each change, and the same when it tries again */
  request: z.string().regex(/^[\w-]{8,64}$/),
  ops: z.array(z.discriminatedUnion("op", [
    z.strictObject({ op: z.literal("create"), id, name, kind: z.enum(["binder", "deck", "list"]).optional() }),
    z.strictObject({ op: z.literal("rename"), id, name }),
    z.strictObject({ op: z.literal("delete"), id, moveTo: id.nullable() }),
    z.strictObject({ op: z.literal("add"), to: id, cards: cards.min(1) }),
    z.strictObject({ op: z.literal("move"), picks: z.array(pick).min(1).max(20_000), to: id }),
    z.strictObject({ op: z.literal("remove"), picks: z.array(pick).min(1).max(20_000) }),
    z.strictObject({ op: z.literal("edit"), pick, card }),
    z.strictObject({ op: z.literal("change"), picks: z.array(pick).min(1).max(20_000), set: z.strictObject({
      f: z.enum(["foil", "etched"]).nullable().optional(), c: z.string().max(20).nullable().optional(), l: z.string().max(10).nullable().optional(), p: z.number().min(0).max(1_000_000).nullable().optional(),
      misprint: z.boolean().optional(), altered: z.boolean().optional(), signed: z.boolean().optional(), proxy: z.boolean().optional(),
    }) }),
    z.strictObject({ op: z.literal("replaceAll"), binders: z.array(fileBinder).min(1).max(300) }),
    z.strictObject({ op: z.literal("restore"), binders: z.array(z.strictObject({ id, rev: z.number().int().nullable(), was: fileBinder.nullable() })).min(1).max(300) }),
  ])).min(1).max(700),
});

const at = (uid: string) => `users/${uid}/collection`;

/** Binders with what is needed to change them: all of them, or only the ones named. */
async function read(uid: string, only?: string[]) {
  const docs = only ? (await Promise.all(only.map(i => getDoc<BinderDoc>(`${at(uid)}/${i}`)))).filter(d => d !== null) : await listDocs<BinderDoc>(at(uid));
  return docs.map(d => ({
    updateTime: d.updateTime, done: d.data.done ?? [],
    binder: {
      id: d.id, binder: d.data.binder, kind: d.data.kind, cards: JSON.parse(d.data.cards ?? "[]") as CollectionCard[],
      importedAt: d.data.importedAt, rev: d.data.rev ?? 0, ...(d.data.edited ? { edited: true } : {}),
    } satisfies CollectionBinder,
  }));
}

/** The binders some changes touch, or undefined when they need all of them (names must be unique). */
function touched(ops: CollectionOp[]): string[] | undefined {
  const ids = new Set<string>();
  for (const o of ops) {
    if (o.op === "create" || o.op === "rename" || o.op === "replaceAll" || o.op === "restore") return undefined;
    if (o.op === "delete") { ids.add(o.id); if (o.moveTo) ids.add(o.moveTo); }
    if (o.op === "add" || o.op === "move") ids.add(o.to);
    if (o.op === "move" || o.op === "remove" || o.op === "change") for (const p of o.picks) ids.add(p.from);
    if (o.op === "edit") ids.add(o.pick.from);
  }
  return [...ids];
}

export async function readCollection(uid: string): Promise<CollectionBinder[]> {
  return (await read(uid)).map(d => d.binder);
}

export interface CollectionChange { changed: CollectionBinder[]; deleted: string[] }

/** What else to save in the same commit, from the binders before and after */
type Also = (before: Map<string, CollectionBinder>, changed: CollectionBinder[], deleted: string[]) => Write[];

/** Apply the changes in a request, and return the binders that are different now. */
export async function changeCollection(uid: string, body: unknown, also?: Also): Promise<CollectionChange> {
  const parsed = Request_.safeParse(body);
  if (!parsed.success) throw new CollectionError(`That change wasn't understood (${parsed.error.issues[0]?.path.join(".") || "body"}). Nothing was changed.`);
  const { request } = parsed.data, ops = parsed.data.ops as CollectionOp[], only = touched(ops);
  for (let tries = 0; ; tries++) {
    const docs = await read(uid, only), before = new Map(docs.map(d => [d.binder.id, d]));
    // Sent again after the answer was lost: it is already done, so just say how things are
    if (docs.some(d => d.done.includes(request))) return { changed: docs.filter(d => d.done.includes(request)).map(d => d.binder), deleted: deletedBy(ops).filter(i => !before.has(i)) };
    const after = applyOps(docs.map(d => d.binder), ops);
    const imported = ops.some(o => o.op === "replaceAll") ? new Date() : null;
    // Undoing an import leaves the collection as untouched as it was before it
    const edited = !imported && (!ops.every(o => o.op === "restore") || docs.some(d => d.binder.edited));
    const changed: CollectionBinder[] = [], deleted: string[] = [], writes: Write[] = [];
    for (const [i, b] of after) {
      const old = before.get(i);
      if (old && old.binder === b) continue;
      const next = { ...b, rev: (old?.binder.rev ?? b.rev) + 1, importedAt: imported?.toISOString() ?? old?.binder.importedAt, edited };
      const text = JSON.stringify(b.cards);
      if (Buffer.byteLength(text) > FULL) throw new CollectionError(`${b.binder} would be too full for one binder. Split it into two; nothing was changed.`);
      const data = {
        binder: b.binder, kind: b.kind, cards: text, rows: b.cards.length, count: countOf(b.cards), paid: paidOf(b.cards),
        rev: next.rev, edited, done: [...(old?.done ?? []), request].slice(-REMEMBER), changedAt: new Date(), ...(imported ? { importedAt: imported } : {}),
      };
      writes.push(old ? { patch: `${at(uid)}/${i}`, data, ifUpdateTime: old.updateTime } : { create: `${at(uid)}/${i}`, data });
      changed.push(next);
    }
    for (const [i, old] of before) if (!after.has(i)) { writes.push({ delete: `${at(uid)}/${i}`, ifUpdateTime: old.updateTime }); deleted.push(i); }
    try {
      if (also && writes.length) writes.push(...also(new Map(docs.map(d => [d.binder.id, d.binder])), changed, deleted));
      await commit(writes);
      // A binder that was already gone is deleted as far as the page is concerned
      return { changed, deleted: [...new Set([...deleted, ...deletedBy(ops).filter(i => !after.has(i))])] };
    } catch (e) {
      if (!(e instanceof ConflictError) || tries >= 6) throw e;
      await new Promise(r => setTimeout(r, 60 + Math.random() * 200));
    }
  }
}

const deletedBy = (ops: CollectionOp[]) => ops.flatMap(o => (o.op === "delete" ? [o.id] : o.op === "restore" ? o.binders.filter(b => !b.was).map(b => b.id) : []));
