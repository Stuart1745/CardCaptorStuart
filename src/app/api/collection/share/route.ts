import { CollectionError } from "@/lib/collection";
import { ownerFromIdToken } from "@/lib/server/oauth";
import { readShare, saveShare, stopShare } from "@/lib/server/tradeBinder";

// The owner's shared trade binder. GET: how it is set up. POST: share, or change what is shared. DELETE: stop.
const headers = { "Cache-Control": "private, no-store" };

async function answer(request: Request, run: (uid: string) => Promise<unknown>): Promise<Response> {
  const owner = await ownerFromIdToken(request.headers.get("authorization"));
  if (!owner) return Response.json({ error: "Sign in with the owner's account." }, { status: 403, headers });
  try {
    return Response.json(await run(owner.uid), { headers });
  } catch (e) {
    if (e instanceof CollectionError) return Response.json({ error: e.message }, { status: 409, headers });
    console.error("trade binder:", e instanceof Error ? e.message : e);
    return Response.json({ error: "That couldn't be done just now. Try again in a minute." }, { status: 502, headers });
  }
}

export async function GET(request: Request) {
  return answer(request, async uid => ({ share: await readShare(uid) }));
}

export async function POST(request: Request) {
  return answer(request, async uid => ({ share: await saveShare(uid, await request.json().catch(() => null)) }));
}

export async function DELETE(request: Request) {
  return answer(request, async uid => { await stopShare(uid); return { share: null }; });
}
