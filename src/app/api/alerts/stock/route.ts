import { ownerFromIdToken } from "@/lib/server/oauth";
import { checkStock, stockDue } from "@/lib/server/storeWatch";

// POST: look for wanted cards on the local store's online shelf. From .github/workflows/stock.yml a few
// times a day; it says only whether anything was looked for. From the owner's page it looks right away,
// at most every ten minutes and for under a minute.
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const no = (error: string, status: number) => Response.json({ error }, { status, headers });
  try {
    const sent = request.headers.get("authorization");
    if (!sent) return Response.json({ looked: await stockDue() }, { headers });
    const owner = await ownerFromIdToken(sent);
    if (!owner) return no("Sign in with the owner's account.", 403);
    const r = await checkStock(owner.uid, { gap: 1 / 6, seconds: 40 });
    if (r === "off") return no("This store can't be searched from here yet: it hasn't given this site a key. Look cards up from Order cards.", 409);
    if (r === "early") return no("The store was checked in the last ten minutes. Try again a little later.", 429);
    return Response.json(r, { headers });
  } catch (e) {
    console.error("stock:", e instanceof Error ? e.message : e);
    return no("The store didn't answer. Its cards will be looked for again later today.", 502);
  }
}
