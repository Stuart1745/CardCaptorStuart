import { EventError, answer, bodyOf } from "@/lib/server/events";
import { ownerFromIdToken } from "@/lib/server/oauth";
import { listDeckShares, shareDeck, unshareDeck } from "@/lib/server/sharedDecks";

// The owner's shared decks. GET: which are shared, with how many comments. POST: share one. DELETE: stop.
async function owner(request: Request): Promise<string> {
  const o = await ownerFromIdToken(request.headers.get("authorization"));
  if (!o) throw new EventError("Sign in with the owner's account.", 403);
  return o.uid;
}

export async function GET(request: Request) {
  return answer(async () => ({ shares: await listDeckShares(await owner(request)) }));
}

export async function POST(request: Request) {
  return answer(async () => ({ share: await shareDeck(await owner(request), (await bodyOf(request)).brew) }));
}

export async function DELETE(request: Request) {
  return answer(async () => { await unshareDeck(await owner(request), new URL(request.url).searchParams.get("brew")); return {}; });
}
