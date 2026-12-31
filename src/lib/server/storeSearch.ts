// Searching the local store's online shelf, with the store's permission: a Storefront API token that the
// store makes for this site (https://shopify.dev/docs/api/storefront). Without one nothing is ever asked.
//
// The token is the Secret Manager secret `store-search-token`, read when first needed and kept in memory.
// The App Hosting service account needs roles/secretmanager.secretAccessor on it.
//
// Answers aren't saved: each search is one the owner asked for.
import type { Listing } from "@/lib/storeStock";
import { PROJECT, accessToken } from "./firestore";

const SECRET = "store-search-token", VERSION = "2026-10", AT_ONCE = 8, PAUSE = 600;

let kept: string | null = null, missingAt = -Infinity;
/** The store's token, or null when it hasn't given one */
export async function storeToken(): Promise<string | null> {
  if (kept || Date.now() - missingAt < 60_000) return kept;
  const res = await fetch(`https://secretmanager.googleapis.com/v1/projects/${PROJECT}/secrets/${SECRET}/versions/latest:access`, { headers: { Authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(10_000) });
  // Not made yet, or this site may not read it
  if (res.status === 404 || res.status === 403) { missingAt = Date.now(); return null; }
  if (!res.ok) throw new Error(`Secret Manager answered ${res.status}`);
  const { payload } = await res.json() as { payload: { data: string } };
  return (kept = Buffer.from(payload.data, "base64").toString("utf8").trim());
}

export class Refused extends Error {}

interface Product { title: string; handle: string; onlineStoreUrl?: string | null; variants: { nodes: { id: string; title: string; availableForSale: boolean; quantityAvailable?: number | null; price: { amount: string; currencyCode: string } }[] } }
/** Several searches in one request: a, b, c… */
export const queryFor = (n: number) => {
  const names = Array.from({ length: n }, (_, i) => `q${i}`);
  return `query(${names.map(v => `$${v}: String!`).join(", ")}) { ${names.map(v => `${v}: search(query: $${v}, first: 25, types: PRODUCT, unavailableProducts: HIDE) { nodes { ... on Product { title handle onlineStoreUrl variants(first: 12) { nodes { id title availableForSale quantityAvailable price { amount currencyCode } } } } } }`).join(" ")} }`;
};
export const toListing = (p: Product): Listing => ({
  title: p.title, handle: p.handle, ...(p.onlineStoreUrl ? { url: p.onlineStoreUrl } : {}),
  variants: p.variants.nodes.map(v => ({
    id: v.id.split("/").at(-1), title: v.title, price: { amount: Math.round(Number(v.price.amount) * 100), currency: v.price.currencyCode }, availability: { available: v.availableForSale },
    ...(typeof v.quantityAvailable === "number" ? { q: v.quantityAvailable } : {}),
  })),
});

/** What the store has under each name. Stops at the first refusal. */
export async function searchStore(domain: string, names: string[], token: string): Promise<Record<string, Listing[]>> {
  const out: Record<string, Listing[]> = {};
  for (let i = 0; i < names.length; i += AT_ONCE) {
    if (i) await new Promise(r => setTimeout(r, PAUSE));
    const part = names.slice(i, i + AT_ONCE);
    const res = await fetch(`https://${domain}/api/${VERSION}/graphql.json`, {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000),
      headers: { "Content-Type": "application/json", Accept: "application/json", "X-Shopify-Storefront-Access-Token": token, "User-Agent": "CardcaptorStuart/1.0 (+https://ccs.stuartrampy.me)" },
      body: JSON.stringify({ query: queryFor(part.length), variables: Object.fromEntries(part.map((n, k) => [`q${k}`, n])) }),
    });
    if (!res.ok) throw new Refused(`The store answered ${res.status}`);
    const { data, errors } = await res.json() as { data?: Record<string, { nodes: Product[] } | null>; errors?: { message?: string }[] };
    if (!data) throw new Refused(`The store's search said: ${(errors?.[0]?.message ?? "no").slice(0, 200)}`);
    part.forEach((n, k) => { out[n] = (data[`q${k}`]?.nodes ?? []).filter(p => p?.title && p.variants).map(toListing); });
  }
  return out;
}
