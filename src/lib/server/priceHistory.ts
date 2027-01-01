// Adds today's prices to the owner's price history (lib/priceHistory.ts says how it is kept), once a day.
// .github/workflows/prices.yml asks for it. Asking takes no key: it only ever does what is due, and says
// nothing about whose cards or what they are worth.

import { DAILY, daysBetween, halfOf, ownedCards, packGrid, packKeys, packPrice, priceKey, unpackGrid, unpackKeys, type GridDoc, type IndexDoc, type Totals } from "@/lib/priceHistory";
import { countOf, paidOf } from "@/lib/collection";
import { backUp } from "./backups";
import { readCollection } from "./collection";
import { ConflictError, commit, getDoc, listDocs, type Write } from "./firestore";
import { checkJumps } from "./jumps";
import { scryfall } from "./scryfall";
import { checkWants } from "./wants";

/** Dollars for normal, foil and etched */
type Prices = Map<string, [number | null, number | null, number | null]>;

/** Today's prices from Scryfall, 75 at a time and about two requests a second, as it asks. All of them, or an error. */
export async function scryfallPrices(ids: string[]): Promise<Prices> {
  const out: Prices = new Map(), num = (s?: string | null) => (s ? parseFloat(s) : null);
  for (let i = 0; i < ids.length; i += 75) {
    for (let tries = 0; ; tries++) {
      if (tries) await new Promise(r => setTimeout(r, 5000 * tries));
      const res = await scryfall("https://api.scryfall.com/cards/collection", {
        method: "POST", cache: "no-store",
        headers: { "User-Agent": "CardcaptorStuart/1.0 (+https://ccs.stuartrampy.me)", Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ identifiers: ids.slice(i, i + 75).map(id => ({ id })) }),
      }).catch(() => null);
      if (res?.ok) {
        for (const c of ((await res.json()) as { data: { id: string; prices?: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null } }[] }).data) out.set(c.id, [num(c.prices?.usd), num(c.prices?.usd_foil), num(c.prices?.usd_etched)]);
        break;
      }
      if (tries >= 3) throw new Error(`Scryfall answered ${res?.status ?? "nothing"}`);
    }
  }
  return out;
}

/** The same choice as `printingPrice` in lib/cardPrices.ts: the finish asked for, or whatever it does come in */
const priceIn = ([usd, foil, etched]: [number | null, number | null, number | null], f: string) => (f === "etched" ? etched ?? foil ?? usd : f === "foil" ? foil ?? etched ?? usd : usd ?? foil ?? etched);

/** Record today for one account. False when today is already there. */
export async function recordPrices(uid: string, today: string, pricesFor = scryfallPrices): Promise<boolean> {
  const at = `users/${uid}/prices`, [index, days] = await Promise.all([getDoc<IndexDoc>(`${at}/index`), getDoc<GridDoc>(`${at}/days`)]);
  const dates = days?.data.dates.split(",") ?? [];
  if (dates.some(d => d >= today)) return false;
  const binders = await readCollection(uid), keys = index ? unpackKeys(index.data.keys) : [], known = new Set(keys);
  // Cards on lists too: what a wanted card used to cost is worth knowing
  for (const c of binders.flatMap(b => b.cards)) { const k = priceKey(c); if (!known.has(k)) { known.add(k); keys.push(k); } }
  if (!keys.length) return false;
  const prices = await pricesFor([...new Set(keys.map(k => k.split("|")[0]))]);
  const usd = (k: string) => { const [id, f] = k.split("|"), p = prices.get(id); return p ? priceIn(p, f) : null; };
  const column = keys.map(k => packPrice(usd(k)));
  // Better a day missing than a day of nothing
  if (column.filter(Boolean).length < column.length / 2) throw new Error("Most cards came back without a price");

  /** A document with today added, keeping its last `keep` dates */
  const add = async (doc: GridDoc | undefined, keep: number): Promise<GridDoc> => {
    const old = doc?.dates.split(",") ?? [], grid = doc ? await unpackGrid(doc.prices, old.length) : new Uint16Array(), left = old.slice(-(keep - 1)), skip = old.length - left.length, n = left.length + 1;
    const next = new Uint16Array(keys.length * n);
    for (let r = 0; r < keys.length; r++) { for (let c = 0; c < left.length; c++) next[r * n + c] = grid[r * old.length + skip + c] ?? 0; next[r * n + left.length] = column[r]; }
    return { dates: [...left, today].join(), prices: await packGrid(next, n) };
  };
  const owned = ownedCards(binders), worth = owned.reduce((s, c) => s + (usd(priceKey(c)) ?? 0) * c.q, 0);
  const totals: Totals = { ...(index ? JSON.parse(index.data.totals) as Totals : {}), [today]: [Math.round(worth * 100) / 100, paidOf(owned), countOf(owned)] };
  const weekly = !index?.data.weekly || daysBetween(index.data.weekly, today) >= 7;
  const next = { keys: packKeys(keys), weekly: weekly ? today : index!.data.weekly, totals: JSON.stringify(totals) };
  const writes: Write[] = [
    index ? { patch: `${at}/index`, data: next, ifUpdateTime: index.updateTime } : { create: `${at}/index`, data: next },
    { set: `${at}/days`, data: { ...await add(days?.data, DAILY) } },
  ];
  if (weekly) { const half = halfOf(today); writes.push({ set: `${at}/${half}`, data: { ...await add((await getDoc<GridDoc>(`${at}/${half}`))?.data, 99) } }); }
  try { await commit(writes); } catch (e) {
    // Another request got there first
    if (e instanceof ConflictError) return false;
    throw e;
  }
  return true;
}

let running: Promise<boolean> | null = null, failedAt = 0;

/** Record today for everyone whose prices are kept (`priceOwners`), look for owned cards that jumped, and check their want lists. One at a time, and not again right after a failure. */
export function recordDue(): Promise<boolean> {
  if (Date.now() - failedAt < 60_000) return Promise.reject(new Error("It just failed; try again in a minute"));
  running ??= (async () => {
    let any = false;
    const today = new Date().toISOString().slice(0, 10);
    const failed: unknown[] = [];
    // Backups first. The want list is looked at even when the history couldn't be added to
    for (const o of await listDocs("priceOwners")) for (const job of [(uid: string) => backUp(uid), recordPrices, checkJumps, checkWants]) try { any = await job(o.id, today) || any; } catch (e) { failed.push(e); }
    if (failed.length) throw failed[0];
    return any;
  })().catch(e => { failedAt = Date.now(); throw e; }).finally(() => { running = null; });
  return running;
}

/** Start keeping an account's prices */
export const keepPrices = (uid: string) => commit([{ set: `priceOwners/${uid}`, data: { since: new Date() } }]);
