// Looks on the local store's online shelf for the cards on the want list (lib/storeStock.ts), a few times
// a day, and sends one notification for what came in. .github/workflows/stock.yml asks for it.
//
// Only through the product search that Shopify's stores offer to programs, signed (lib/server/webBot.ts),
// about one card a second, and never past a refusal: when the store says no or slow down, that is the
// end of it until the next time.
import { onShelf, shelved, stockAlert, type InStock, type Listing, type Shop } from "@/lib/storeStock";
import type { Want } from "@/lib/wants";
import { ConflictError, commit, getDoc, listDocs, type Write } from "./firestore";
import { sendToAll } from "./push";
import { PROFILE, signed, signingKey, type SigningKey } from "./webBot";

/** users/{uid}/alerts/stock: when it was last looked, and what is still to be said (JSON of InStock[]) */
interface State { at: string; tell: string }
export type Ask = (domain: string, name: string) => Promise<Listing[]>;
export type Looked = "off" | "early" | { looked: number; left: number; inStock: number };

class Refused extends Error {}
const PAUSE = 1100, PAGE = 50, SAVE_EVERY = 15;

/** Everything in stock that the store's search finds for a card's name */
export const askStore = (key: SigningKey): Ask => async (domain, name) => {
  await new Promise(r => setTimeout(r, PAUSE));
  const url = `https://${domain}/api/ucp/mcp`;
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_catalog", arguments: { meta: { "ucp-agent": { profile: PROFILE } }, catalog: { query: name, filters: { available: true }, pagination: { limit: PAGE }, context: { address_country: "US", currency: "USD" } } } } });
  const res = await fetch(url, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000),
    headers: { Accept: "application/json, text/event-stream", "User-Agent": "CardcaptorStuart/1.0 (+https://ccs.stuartrampy.me)", ...signed(url, body, key) },
    body,
  });
  if (!res.ok) throw new Refused(`The store answered ${res.status}`);
  return readAnswer(await res.json());
};

export function readAnswer(body: unknown): Listing[] {
  const { result, error } = body as { result?: { isError?: boolean; structuredContent?: { products?: Listing[] }; content?: { text?: string }[] }; error?: { message?: string } };
  if (error || result?.isError) throw new Refused(`The store's search said: ${(error?.message ?? result?.content?.[0]?.text ?? "no").slice(0, 200)}`);
  const found = result?.structuredContent ?? JSON.parse(result?.content?.[0]?.text ?? "null") as { products?: Listing[] } | null;
  if (!Array.isArray(found?.products)) throw new Refused("The store's search answered something else");
  return found.products;
}

/**
 * Look for an account's wants, those not looked for the longest first, until `seconds` are up.
 * `gap`: hours that must have passed since the last look.
 */
export async function checkStock(uid: string, { gap = 2.5, seconds = 200, ask, send = sendToAll, now = () => new Date() }: { gap?: number; seconds?: number; ask?: Ask; send?: typeof sendToAll; now?: () => Date } = {}): Promise<Looked> {
  const at = `users/${uid}`, stateAt = `${at}/alerts/stock`, shop = (await getDoc<Shop>(`${at}/settings/shop`))?.data;
  if (!shop?.domain) return "off";
  if (!ask) { const key = await signingKey(); if (!key) return "off"; ask = askStore(key); }
  const began = now().getTime(), state = await getDoc<State>(stateAt);
  if (state && began - Date.parse(state.data.at) < gap * 3_600_000) return "early";
  // Taken before looking, so that two at once don't both ask
  const start = { at: now().toISOString(), tell: state?.data.tell ?? "[]" };
  try { await commit([state ? { patch: stateAt, data: start, ifUpdateTime: state.updateTime } : { create: stateAt, data: start }]); } catch (e) { if (e instanceof ConflictError) return "early"; throw e; }

  const wants = (await listDocs<Omit<Want, "id">>(`${at}/wants`)).map(d => ({ ...d.data, id: d.id }) as Want).sort((a, b) => (a.shop?.at ?? "").localeCompare(b.shop?.at ?? ""));
  let tell = JSON.parse(start.tell) as InStock[], looked = 0, inStock = 0, writes: Write[] = [], news: InStock[] = [], failed: unknown = null;
  const save = async () => {
    if (!writes.length) return;
    const all = [...tell.filter(t => !news.some(n => n.n === t.n)), ...news];
    try { await commit([...writes, { patch: stateAt, data: { tell: JSON.stringify(all) } }]); tell = all; } catch (e) {
      // A card was taken off the list meanwhile: save the rest one by one
      if (!(e instanceof ConflictError)) throw e;
      for (const w of writes) await commit([w]).catch(e => { if (!(e instanceof ConflictError)) throw e; });
      tell = all;
      await commit([{ patch: stateAt, data: { tell: JSON.stringify(all) } }]);
    }
    writes = []; news = [];
  };
  const answers = new Map<string, Listing[]>();
  for (const w of wants) {
    if (now().getTime() - began >= seconds * 1000) break;
    const name = w.n.split(" // ")[0];
    try { if (!answers.has(name)) answers.set(name, await ask(shop.domain, name)); } catch (e) { failed = e; break; }
    const found = onShelf(w, answers.get(name)!, shop.domain), r = shelved(w, found, now().toISOString(), shop.when);
    writes.push({ patch: `${at}/wants/${w.id}`, data: { shop: { ...r.shop } } });
    if (r.news) news.push({ n: w.n, usd: found!.usd!, t: found!.t!, ...(w.target === undefined ? {} : { target: w.target }) });
    looked++;
    if (found) inStock++;
    if (writes.length >= SAVE_EVERY) await save();
  }
  await save();
  // Kept until it got through: the next look tries again
  if (tell.length) {
    const r = await send(uid, { ...stockAlert(shop.name || "Your store", tell), url: "/collection/wants", tag: "stock" });
    if (r.sent || !r.failed) await commit([{ patch: stateAt, data: { tell: "[]" } }]);
    else failed ??= new Error("The alert didn't get through");
  }
  if (failed) throw failed;
  return { looked, left: wants.length - looked, inStock };
}

let running: Promise<boolean> | null = null;
/** Look for every account that watches a store. True when anything was looked for. */
export function stockDue(): Promise<boolean> {
  running ??= (async () => {
    let any = false; const failed: unknown[] = [];
    for (const o of await listDocs("priceOwners")) try { any = typeof await checkStock(o.id) === "object" || any; } catch (e) { failed.push(e); }
    if (failed.length) throw failed[0];
    return any;
  })().finally(() => { running = null; });
  return running;
}
