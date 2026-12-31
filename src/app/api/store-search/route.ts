import * as z from "zod/v4";
import { getDoc } from "@/lib/server/firestore";
import { ownerFromIdToken } from "@/lib/server/oauth";
import { Refused, searchStore } from "@/lib/server/storeSearch";
import { hostOf, type Listing, type Shop } from "@/lib/storeStock";

// What the owner's local store has of the cards they are about to order. POST { names }, a few at a time.
// Only ever because the owner pressed the button, and nothing is kept.
const headers = { "Cache-Control": "private, no-store" };
const Body = z.strictObject({ names: z.array(z.string().min(1).max(150)).min(1).max(5) });

export async function POST(request: Request) {
  try {
    const owner = await ownerFromIdToken(request.headers.get("authorization"));
    if (!owner) return Response.json({ error: "Sign in with the owner's account." }, { status: 403, headers });
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) return Response.json({ error: "Send up to 5 card names." }, { status: 400, headers });
    const shop = (await getDoc<Shop>(`users/${owner.uid}/settings/shop`))?.data;
    if (!shop?.domain || hostOf(shop.domain) !== shop.domain) return Response.json({ error: "Add your local store first." }, { status: 409, headers });
    const found: Record<string, Listing[]> = {};
    for (const n of new Set(body.data.names)) found[n] = await searchStore(shop.domain, n);
    return Response.json({ found }, { headers });
  } catch (e) {
    console.error("store-search:", e instanceof Error ? e.message : e);
    return Response.json({ error: e instanceof Refused && /429/.test(e.message) ? "That was a lot of searching at once. Wait a few minutes and try again." : "The store's shelf couldn't be searched. Look the cards up on its site, or try again later." }, { status: 502, headers });
  }
}
