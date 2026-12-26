import { ownerFromIdToken } from "@/lib/server/oauth";
import { keepPrices, recordDue } from "@/lib/server/priceHistory";

// POST: record today's card prices, if that hasn't been done yet. Once a day, from
// .github/workflows/prices.yml. From the owner's own page it also starts the record.
// It takes about a minute for 6,000 printings.
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  try {
    const sent = request.headers.get("authorization");
    if (sent) {
      const owner = await ownerFromIdToken(sent);
      if (!owner) return Response.json({ error: "Sign in with the owner's account." }, { status: 403, headers });
      await keepPrices(owner.uid);
    }
    return Response.json({ recorded: await recordDue() }, { headers });
  } catch (e) {
    console.error("prices:", e instanceof Error ? e.message : e);
    return Response.json({ error: "Today's prices couldn't be recorded just now." }, { status: 502, headers });
  }
}
