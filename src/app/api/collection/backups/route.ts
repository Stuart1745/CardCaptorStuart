import { CollectionError } from "@/lib/collection";
import { backUp, backups, compareBackup, putBack } from "@/lib/server/backups";
import { ownerFromIdToken } from "@/lib/server/oauth";

// Backups of the owner's collection. GET: which there are, or with ?id= how one differs from now.
// POST { back: id, binder? }: put it back, whole or one binder. POST {}: back up now.
const headers = { "Cache-Control": "private, no-store" };

async function answer(request: Request, run: (uid: string) => Promise<unknown>): Promise<Response> {
  const owner = await ownerFromIdToken(request.headers.get("authorization"));
  if (!owner) return Response.json({ error: "Sign in with the owner's account." }, { status: 403, headers });
  try {
    return Response.json(await run(owner.uid), { headers });
  } catch (e) {
    if (e instanceof CollectionError) return Response.json({ error: e.message }, { status: 409, headers });
    console.error("backups:", e instanceof Error ? e.message : e);
    return Response.json({ error: "That couldn't be done just now. Try again in a minute." }, { status: 502, headers });
  }
}

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  return answer(request, async uid => (id === null ? { backups: await backups(uid) } : { diffs: await compareBackup(uid, id) }));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { back?: unknown; binder?: unknown } | null;
  return answer(request, async uid => {
    if (body?.back === undefined) return { made: await backUp(uid, "asked"), backups: await backups(uid) };
    const { changed, deleted } = await putBack(uid, String(body.back), body.binder === undefined ? undefined : String(body.binder));
    return { changed: changed.length, deleted: deleted.length };
  });
}
