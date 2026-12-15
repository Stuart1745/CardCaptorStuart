import { EventError, answer, bodyOf, deleteEvent, readEvent, updateEvent, viewEvent, viewerOf } from "@/lib/server/events";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  return answer(async () => {
    const doc = await readEvent((await params).id);
    if (!doc) throw new EventError("This event isn't here anymore.", 404);
    return { event: viewEvent(doc, await viewerOf(request.headers)) };
  });
}

// Changes from the host
export async function PATCH(request: Request, { params }: Context) {
  return answer(async () => ({ event: await updateEvent(await viewerOf(request.headers), (await params).id, await bodyOf(request)) }));
}

export async function DELETE(request: Request, { params }: Context) {
  return answer(async () => { await deleteEvent(await viewerOf(request.headers), (await params).id); return {}; });
}
