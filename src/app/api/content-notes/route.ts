import { NextRequest, NextResponse } from "next/server";
import { contentNotes } from "@/lib/server/contentNotes";

/**
 * GET /api/content-notes?box=ID  or  ?deck=ID&v=2026-12-15T...
 *
 * Content warnings for the cards in a play box's packs or a deck (both are public to read).
 * Cached at the CDN for an hour; `v` is the deck's last change, so an edited deck is looked up anew.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const kind = q.has("deck") ? "deck" : "box", id = q.get(kind) ?? "";
  if (!/^[\w-]{1,80}$/.test(id)) return NextResponse.json({ error: "Give a box or a deck, like ?box=ID" }, { status: 400 });
  try {
    const notes = await contentNotes(kind, id);
    if (!notes) return NextResponse.json({ error: `There is no such ${kind}.` }, { status: 404 });
    return NextResponse.json(notes, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
  } catch (e) {
    console.error("content-notes", e);
    return NextResponse.json({ error: "The content warnings couldn't be looked up." }, { status: 502 });
  }
}
