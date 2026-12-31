import { ownerFromIdToken } from "@/lib/server/oauth";
import { makeReady } from "@/lib/server/ready";
import { keepPrices, recordDue } from "@/lib/server/priceHistory";

// POST: record today's card prices, if that hasn't been done yet. Once a day, from
// .github/workflows/prices.yml. From the owner's own page it also starts the record.
// It takes about a minute for 6,000 printings. The same visit works out what pages would otherwise wait for.
const headers = { "Cache-Control": "private, no-store" };

let running: Promise<boolean> | null = null;
/** One at a time */
const preparing = () => (running ??= makeReady().finally(() => { running = null; }));

export async function POST(request: Request) {
  try {
    const sent = request.headers.get("authorization");
    if (sent) {
      const owner = await ownerFromIdToken(sent);
      if (!owner) return Response.json({ error: "Sign in with the owner's account." }, { status: 403, headers });
      await keepPrices(owner.uid);
    }
    // Whichever fails, the other is still done
    const [prices, ready] = await Promise.allSettled([recordDue(), preparing()]);
    for (const r of [prices, ready]) if (r.status === "rejected") throw r.reason;
    return Response.json({ recorded: (prices as PromiseFulfilledResult<boolean>).value, ready: (ready as PromiseFulfilledResult<boolean>).value }, { headers });
  } catch (e) {
    console.error("prices:", e instanceof Error ? e.message : e);
    return Response.json({ error: "Today's prices couldn't be recorded just now." }, { status: 502, headers });
  }
}
