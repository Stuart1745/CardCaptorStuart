// The shared trade binder on the server: tradeBinders/{id}, closed to browsers. It holds which binders
// are shared, not their cards, so the page always shows what is in them now.

import * as z from "zod/v4";
import { CollectionError } from "@/lib/collection";
import { forTrade, type TradeBinder, type TradeShare } from "@/lib/tradeBinder";
import { readCollection } from "./collection";
import { ID, newId } from "./events";
import { commit, findDocs, getDoc } from "./firestore";

interface ShareDoc extends Record<string, unknown> { uid: string; title: string; note: string; prices: boolean; binders: string[]; createdAt: string }

const Settings = z.strictObject({
  title: z.string().trim().min(1).max(80), note: z.string().trim().max(500), prices: z.boolean(),
  binders: z.array(z.string().regex(/^[\w-]{1,120}$/)).min(1).max(300),
});

const mine = async (uid: string) => (await findDocs<ShareDoc>("tradeBinders", "uid", uid)).sort((a, b) => a.data.createdAt.localeCompare(b.data.createdAt));

export async function readShare(uid: string): Promise<TradeShare | null> {
  const d = (await mine(uid))[0];
  return d ? { id: d.id, title: d.data.title, note: d.data.note, prices: d.data.prices, binders: d.data.binders } : null;
}

/** Start sharing, or change what is shared. The link stays the same until sharing is stopped. */
export async function saveShare(uid: string, body: unknown): Promise<TradeShare> {
  const parsed = Settings.safeParse(body);
  if (!parsed.success) throw new CollectionError(parsed.error.issues[0]?.path[0] === "binders" ? "Pick at least one binder to share." : "Give the page a name of up to 80 letters, and a note of up to 500.");
  const was = (await mine(uid))[0], id = was?.id ?? newId();
  await commit([was ? { patch: `tradeBinders/${id}`, data: parsed.data } : { create: `tradeBinders/${id}`, data: { ...parsed.data, uid, createdAt: new Date().toISOString() } }]);
  return { id, ...parsed.data };
}

/** Stop sharing: the link stops working for good. */
export async function stopShare(uid: string): Promise<void> {
  await commit((await mine(uid)).map(d => ({ delete: `tradeBinders/${d.id}` })));
}

/** The page for someone with the link, or null when there is none. */
export async function openShare(id: string): Promise<TradeBinder | null> {
  const d = ID.test(id) ? await getDoc<ShareDoc>(`tradeBinders/${id}`) : null;
  return d && { id, title: d.data.title, note: d.data.note, prices: d.data.prices, cards: forTrade(await readCollection(d.data.uid), d.data.binders) };
}
