import { NextRequest, NextResponse } from "next/server";
import { tcgRanges } from "@/lib/tcgcsv";

// GET /api/tcg-prices?set=blb: what TCGplayer's sellers ask for each card of a set, lowest, middle
// and highest, from tcgcsv.com. By TCGplayer product; see TcgRanges for the numbers.
export async function GET(req: NextRequest) {
  const set = (req.nextUrl.searchParams.get("set") ?? "").toLowerCase();
  if (!/^[a-z0-9]{2,6}$/.test(set)) return NextResponse.json({ error: "Give a set code, like ?set=fdn" }, { status: 400 });
  try {
    return NextResponse.json({ set, prices: await tcgRanges(set) }, { headers: { "Cache-Control": "public, s-maxage=43200, stale-while-revalidate=86400" } });
  } catch (e) {
    console.error("tcg-prices:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "TCGplayer's prices couldn't be reached just now." }, { status: 502 });
  }
}
