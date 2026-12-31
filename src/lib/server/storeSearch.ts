// What a local store has of a card, from Shopify's own catalog of the stores that run on it
// (https://shopify.dev/docs/agents/catalog/global-catalog), limited to that one store. It is made for
// programs, needs no key from the store, and the store itself is never asked.
//
// Its rules, which are why this works the way it does: only when the owner asks (no lookups on a
// schedule), no more than is needed, and prices and stock are kept for ten minutes at most, so nothing
// is saved here. The page forgets them too (SHELF_MINUTES in lib/storeStock.ts).
import { cardKey } from "@/lib/cardName";
import { readTitle, type Listing } from "@/lib/storeStock";

const CATALOG = "https://catalog.shopify.com/api/ucp/mcp", SITE = "https://ccs.stuartrampy.me";
/** Who is asking and what for: src/app/ucp-agent.json/route.ts. The catalog reads it. */
const PROFILE = `${SITE}/ucp-agent.json`;
/** Ten is the most that a caller without an account gets at once */
const PAGE = 10, PAGES = 3;

/** The catalog said no, or not now */
export class Refused extends Error {}

interface Product {
  title: string; handle?: string;
  variants?: { id: string; title?: string; url?: string; price?: { amount: number; currency: string }; availability?: { available?: boolean; running_low?: boolean }; options?: { name: string; label: string }[] }[];
}
interface Answer { result?: { isError?: boolean; structuredContent?: { products?: Product[]; pagination?: { has_next_page?: boolean; cursor?: string }; messages?: { type?: string; code?: string; content?: string }[] } }; error?: { message?: string } }

/** A listing with its condition and finish in the variant's title: "Near Mint, Foil" */
export const toListing = (p: Product): Listing => ({
  title: p.title, handle: p.handle, url: p.variants?.[0]?.url,
  variants: (p.variants ?? []).map(v => ({
    id: v.id.split("/").at(-1), url: v.url, title: (v.options ?? []).map(o => o.label).filter(x => !/^(english|normal|default title)$/i.test(x)).join(", "),
    price: v.price, availability: v.availability,
  })),
});

/** The store's listings for a card. Asks for more only while they are still that card. */
export async function searchStore(domain: string, name: string): Promise<Listing[]> {
  const out: Listing[] = [], isIt = (l?: Listing) => !!l && cardKey(readTitle(l.title)?.name ?? "") === cardKey(name);
  for (let page = 0, cursor: string | undefined; page < PAGES; page++) {
    const res = await fetch(CATALOG, {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000),
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "User-Agent": "CardcaptorStuart/1.0 (+https://ccs.stuartrampy.me)" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_catalog", arguments: { meta: { "ucp-agent": { profile: PROFILE } }, catalog: { query: name.replace(/\s*\/\/\s*/g, " "), filters: { shops: [domain] }, context: { address_country: "US", currency: "USD" }, pagination: { limit: PAGE, ...(cursor ? { cursor } : {}) } } } } }),
    });
    if (!res.ok) throw new Refused(`The catalog answered ${res.status}`);
    const { result, error } = await res.json() as Answer, s = result?.structuredContent, wrong = s?.messages?.find(m => m.type === "error");
    if (error || result?.isError || !Array.isArray(s?.products)) throw new Refused(`The catalog said: ${(error?.message ?? wrong?.content ?? wrong?.code ?? "something else").slice(0, 200)}`);
    const found = s.products.filter(p => p?.title).map(toListing);
    out.push(...found.filter(isIt));
    cursor = s.pagination?.cursor;
    if (!s.pagination?.has_next_page || !cursor || !isIt(found.at(-1))) break;
  }
  return out;
}
