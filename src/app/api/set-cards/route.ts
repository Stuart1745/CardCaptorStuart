import { NextRequest, NextResponse } from "next/server";
import { setCardsFrom } from "@/lib/setCards";
import { scryfall } from "@/lib/server/scryfall";

/**
 * GET /api/set-cards?set=HOB
 *
 * Every card of a set as short as it goes, with its text: what the other players at a prerelease or a draft may
 * hold. From Scryfall, kept for a day.
 */
type Page = { data?: Parameters<typeof setCardsFrom>[0]; has_more?: boolean; next_page?: string };
export async function GET(req: NextRequest) {
  const set = (req.nextUrl.searchParams.get("set") ?? "").toLowerCase();
  if (!/^[a-z0-9]{2,6}$/.test(set)) return NextResponse.json({ error: "Give a set, like ?set=HOB" }, { status: 400 });
  const all: NonNullable<Page["data"]> = [];
  let url: string | undefined = `https://api.scryfall.com/cards/search?${new URLSearchParams({ q: `set:${set} -type:basic`, unique: "cards", order: "set" })}`;
  try {
    for (let page = 0; url && page < 6; page++) {
      const res: Response = await scryfall(url, { headers: { "User-Agent": "MTG-Collection-Tracker/1.0", Accept: "application/json" }, next: { revalidate: 86400 } });
      if (res.status === 404) return NextResponse.json({ error: "There are no cards for that set." }, { status: 404 });
      if (!res.ok) throw new Error(String(res.status));
      const d = await res.json() as Page; all.push(...d.data ?? []);
      // Only on to where it was asked before
      url = d.has_more && d.next_page?.startsWith("https://api.scryfall.com/") ? d.next_page : undefined;
    }
  } catch { return NextResponse.json({ error: "The set's cards couldn't be looked up. Try again in a minute." }, { status: 502 }); }
  return NextResponse.json({ set: set.toUpperCase(), cards: setCardsFrom(all) }, { headers: { "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800" } });
}
