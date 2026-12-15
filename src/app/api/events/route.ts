import { answer, bodyOf, createEvent, listEvents, viewerOf } from "@/lib/server/events";

// GET: the host's events, or the ones this visitor signed up for. POST: a new event (host).
export async function GET(request: Request) {
  return answer(async () => ({ events: await listEvents(await viewerOf(request.headers)) }));
}

export async function POST(request: Request) {
  return answer(async () => ({ event: await createEvent(await viewerOf(request.headers), await bodyOf(request)) }));
}
