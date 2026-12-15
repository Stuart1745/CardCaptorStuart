import { authorizeParams, checkAuthorize, issueCode, json, ownerFromIdToken, redirectBack } from "@/lib/server/oauth";

// The Allow button on /oauth/authorize. Needs the owner's Firebase ID token in the header, which
// another site can't send, so a link or form elsewhere can't approve an app.
export async function POST(request: Request) {
  const owner = await ownerFromIdToken(request.headers.get("authorization"));
  if (!owner) return json({ error: "Only the site's owner can connect an app." }, 403);
  const body = await request.json().catch(() => ({})) as { params?: Record<string, unknown>; access?: unknown };
  const r = checkAuthorize(authorizeParams(f => body.params?.[f]));
  if ("error" in r) return json(r, 400);
  try {
    return json({ redirect: redirectBack(r, { code: await issueCode(owner, r, body.access === "write" ? "write" : "read") }) });
  } catch (e) {
    console.error("Approving an app failed:", e instanceof Error ? e.message : "unknown error");
    return json({ error: "Couldn't save the connection. Try again." }, 500);
  }
}
