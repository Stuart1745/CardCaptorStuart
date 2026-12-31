import { NextRequest, NextResponse } from "next/server";
import { NotFound } from "@/lib/notFound";
import { readyEv } from "@/lib/server/ready";

/**
 * GET /api/box-ev?set=FDN&type=Play%20Booster%20Box
 *
 * Expected market value of one pack of a sealed box (lib/boxEv.ts). The page multiplies by the box's
 * pack count. Worked out ahead for the boxes on the site (lib/server/ready.ts), and cached like the
 * market price it sits next to.
 */
const headers = { "Cache-Control": "public, s-maxage=43200, stale-while-revalidate=86400" };
export async function GET(req: NextRequest) {
  const set = (req.nextUrl.searchParams.get("set") ?? "").split(",")[0].trim().toUpperCase();
  const type = (req.nextUrl.searchParams.get("type") ?? "Play Booster Box").slice(0, 40);
  if (!/^[A-Z0-9]{2,6}$/.test(set)) {
    return NextResponse.json({ error: "Give a set code, like ?set=FDN" }, { status: 400 });
  }
  try {
    return NextResponse.json(await readyEv(set, type), { headers });
  } catch (e) {
    if (e instanceof NotFound) return NextResponse.json({ error: e.message }, { status: 404, headers });
    return NextResponse.json({ error: `Expected value lookup failed: ${(e as Error).message}` }, { status: 502 });
  }
}
