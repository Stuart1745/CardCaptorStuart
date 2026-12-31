import { ConflictError } from "@/lib/server/firestore";
import { SITE_APP, keepNow, restoreVersion, versionsOf } from "@/lib/server/deckHistory";
import { ownerFromIdToken } from "@/lib/server/oauth";

// The earlier versions of a deck, for the owner. GET ?deck=: what was changed, newest first.
// POST { deck, keep }: keep it as it is now, before it is changed; `keep` says what is about to be done.
// POST { deck, back }: put it back to just before a change.
const headers = { "Cache-Control": "private, no-store" };
const ID = /^[\w-]{1,80}$/;
/** What the site does to a deck. Nothing else can be written into its history from here. */
const DONE: Record<string, string> = { edit: "Edited", builder: "Saved from the builder", delete: "Deleted" };

const say = (error: string, status: number) => Response.json({ error }, { status, headers });
async function answer(request: Request, deck: unknown, run: (id: string) => Promise<Response>): Promise<Response> {
  if (!(await ownerFromIdToken(request.headers.get("authorization")))) return say("Sign in with the owner's account.", 403);
  if (typeof deck !== "string" || !ID.test(deck)) return say("Which deck?", 400);
  try { return await run(deck); } catch (e) {
    if (e instanceof ConflictError) return say("The deck changed while this was running. Reload and try again.", 409);
    console.error("deck history:", e instanceof Error ? e.message : e);
    return say("That couldn't be done just now. Try again in a minute.", 502);
  }
}

export async function GET(request: Request) {
  return answer(request, new URL(request.url).searchParams.get("deck"), async id => Response.json(await versionsOf(id), { headers }));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { deck?: unknown; keep?: unknown; back?: unknown } | null;
  return answer(request, body?.deck, async id => {
    if (typeof body?.keep === "string" && Object.hasOwn(DONE, body.keep)) return Response.json({ kept: await keepNow(id, DONE[body.keep]) }, { headers });
    if (typeof body?.back !== "string" || !/^[\w-]{1,40}$/.test(body.back)) return say("Which version?", 400);
    const r = await restoreVersion(id, body.back, SITE_APP);
    return r ? Response.json({ deck: r.deck }, { headers }) : say("That version isn't kept anymore.", 404);
  });
}
