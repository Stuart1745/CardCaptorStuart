import * as z from "zod/v4";
import { kingdomShelf } from "@/lib/server/cardKingdom";
import { ownerFromIdToken } from "@/lib/server/oauth";

// What Card Kingdom has of these printings, in each finish and condition. POST { ids: Scryfall IDs }.
// With no IDs it only gets the list ready, so that it is there by the time the page knows what to ask.
const headers = { "Cache-Control": "private, no-store" };
const Body = z.strictObject({ ids: z.array(z.uuid()).max(30_000) });

export async function POST(request: Request) {
  if (!(await ownerFromIdToken(request.headers.get("authorization")))) return Response.json({ error: "Sign in with the owner's account." }, { status: 403, headers });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send the Scryfall IDs of the cards." }, { status: 400, headers });
  try {
    return Response.json(await kingdomShelf(body.data.ids), { headers });
  } catch (e) {
    console.error("card-kingdom stock:", e instanceof Error ? e.message : e);
    return Response.json({ error: "Card Kingdom's stock couldn't be reached just now." }, { status: 502, headers });
  }
}
