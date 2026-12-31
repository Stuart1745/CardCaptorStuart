import * as z from "zod/v4";
import { kingdomNames, kingdomRows } from "@/lib/server/cardKingdom";
import { ownerFromIdToken } from "@/lib/server/oauth";

// Card Kingdom's prices for the owner's printings. POST { ids: Scryfall IDs }, with { names: true } for what it calls them instead.
const headers = { "Cache-Control": "private, no-store" };
const Body = z.strictObject({ ids: z.array(z.uuid()).min(1).max(30_000), names: z.literal(true).optional() });

export async function POST(request: Request) {
  if (!(await ownerFromIdToken(request.headers.get("authorization")))) return Response.json({ error: "Sign in with the owner's account." }, { status: 403, headers });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send the Scryfall IDs of the cards." }, { status: 400, headers });
  try {
    if (body.data.names) return Response.json({ names: await kingdomNames(body.data.ids) }, { headers });
    return Response.json({ rows: await kingdomRows(body.data.ids) }, { headers });
  } catch (e) {
    console.error("card-kingdom:", e instanceof Error ? e.message : e);
    return Response.json({ error: "Card Kingdom's prices couldn't be reached just now." }, { status: 502, headers });
  }
}
