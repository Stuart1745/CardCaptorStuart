import { EventError, answer, bodyOf, newGuest, viewerOf } from "@/lib/server/events";
import { addComment, openDeck, removeComment } from "@/lib/server/sharedDecks";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  return answer(async () => {
    const deck = await openDeck((await params).id, await viewerOf(request.headers));
    if (!deck) throw new EventError("This deck isn't shared anymore.", 404);
    return { deck };
  });
}

// Leave a comment. The first time in a browser, the answer carries the cookie that lets them take it back later.
export async function POST(request: Request, { params }: Context) {
  const viewer = await viewerOf(request.headers), fresh = viewer.isHost || viewer.guest ? null : newGuest();
  const body = await bodyOf(request), { id } = await params;
  return answer(async () => ({ comments: await addComment(fresh ? { ...viewer, guest: fresh.guest } : viewer, id, body) }), fresh ? { "Set-Cookie": fresh.cookie } : {});
}

export async function DELETE(request: Request, { params }: Context) {
  return answer(async () => ({ comments: await removeComment(await viewerOf(request.headers), (await params).id, new URL(request.url).searchParams.get("comment")) }));
}
