import * as z from "zod/v4";
import { getDoc } from "@/lib/server/firestore";
import { ownerFromIdToken } from "@/lib/server/oauth";
import { searchStore, storeToken } from "@/lib/server/storeSearch";
import { hostOf, type Shop } from "@/lib/storeStock";

// The local store's online shelf, searched for the cards the owner is about to order.
// GET: whether the store lets this site search. POST { names }: what it has. Nothing is kept.
const headers = { "Cache-Control": "private, no-store" };
const Body = z.strictObject({ names: z.array(z.string().min(1).max(150)).min(1).max(150) });

async function shopOf(request: Request): Promise<{ shop?: Shop; no?: Response }> {
  const owner = await ownerFromIdToken(request.headers.get("authorization"));
  if (!owner) return { no: Response.json({ error: "Sign in with the owner's account." }, { status: 403, headers }) };
  const shop = (await getDoc<Shop>(`users/${owner.uid}/settings/shop`))?.data;
  return { shop: shop && hostOf(shop.domain) === shop.domain ? shop : undefined };
}

export async function GET(request: Request) {
  try {
    const { shop, no } = await shopOf(request);
    return no ?? Response.json({ ready: !!shop?.domain && !!(await storeToken()) }, { headers });
  } catch (e) {
    console.error("store-search:", e instanceof Error ? e.message : e);
    return Response.json({ ready: false }, { headers });
  }
}

export async function POST(request: Request) {
  try {
    const { shop, no } = await shopOf(request);
    if (no) return no;
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) return Response.json({ error: "Send up to 150 card names." }, { status: 400, headers });
    const token = await storeToken();
    if (!shop?.domain || !token) return Response.json({ error: "Your store hasn't given this site a key to search with yet." }, { status: 409, headers });
    return Response.json({ found: await searchStore(shop.domain, [...new Set(body.data.names)], token) }, { headers });
  } catch (e) {
    console.error("store-search:", e instanceof Error ? e.message : e);
    return Response.json({ error: "The store's search didn't answer. Look the cards up on its site, or try again later." }, { status: 502, headers });
  }
}
