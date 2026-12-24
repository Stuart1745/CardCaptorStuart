import { CollectionError } from "@/lib/collection";
import { changeCollection, readCollection } from "@/lib/server/collection";
import { ownerFromIdToken } from "@/lib/server/oauth";

// The owner's card collection. GET: every binder with its cards. POST { request, ops }: change it.
const headers = { "Cache-Control": "private, no-store" };

async function answer(request: Request, run: (uid: string) => Promise<unknown>): Promise<Response> {
  const owner = await ownerFromIdToken(request.headers.get("authorization"));
  if (!owner) return Response.json({ error: "Sign in with the owner's account." }, { status: 403, headers });
  try {
    return Response.json(await run(owner.uid), { headers });
  } catch (e) {
    if (e instanceof CollectionError) return Response.json({ error: e.message }, { status: 409, headers });
    console.error("collection:", e instanceof Error ? e.message : e);
    return Response.json({ error: "Your collection couldn't be reached just now. Try again in a minute." }, { status: 502, headers });
  }
}

export async function GET(request: Request) {
  return answer(request, async uid => ({ binders: await readCollection(uid) }));
}

export async function POST(request: Request) {
  return answer(request, async uid => changeCollection(uid, await request.json().catch(() => null)));
}
