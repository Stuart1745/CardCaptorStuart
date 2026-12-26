import { CollectionError } from "@/lib/collection";
import { appChanges, undoAppChange } from "@/lib/server/collectionHistory";
import { ownerFromIdToken } from "@/lib/server/oauth";

// What connected AI apps changed in the owner's collection. GET: the kept changes. POST { undo }: take one back.
const headers = { "Cache-Control": "private, no-store" };

async function answer(request: Request, run: (uid: string) => Promise<unknown>): Promise<Response> {
  const owner = await ownerFromIdToken(request.headers.get("authorization"));
  if (!owner) return Response.json({ error: "Sign in with the owner's account." }, { status: 403, headers });
  try {
    return Response.json(await run(owner.uid), { headers });
  } catch (e) {
    if (e instanceof CollectionError) return Response.json({ error: e.message }, { status: 409, headers });
    console.error("collection changes:", e instanceof Error ? e.message : e);
    return Response.json({ error: "That couldn't be done just now. Try again in a minute." }, { status: 502, headers });
  }
}

export async function GET(request: Request) {
  return answer(request, async uid => ({ changes: await appChanges(uid) }));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { undo?: unknown } | null;
  return answer(request, async uid => { const { changed, deleted, action } = await undoAppChange(uid, String(body?.undo ?? "")); return { changed, deleted, action }; });
}
