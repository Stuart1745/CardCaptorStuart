import { calendarFile, readEvent, viewEvent, viewerOf } from "@/lib/server/events";

// "Add to calendar". The address is in it only for someone with a spot, as on the page.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const doc = await readEvent((await params).id);
  if (!doc) return new Response("This event isn't here anymore.", { status: 404 });
  return new Response(calendarFile(viewEvent(doc, await viewerOf(request.headers))), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="event.ics"', "Cache-Control": "private, no-store" },
  });
}
