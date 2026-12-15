import { json, listGrants, ownerFromIdToken, revokeGrant } from "@/lib/server/oauth";

// The connected apps on /connect: list them, or disconnect one. Owner only.
export async function GET(request: Request) {
  const owner = await ownerFromIdToken(request.headers.get("authorization"));
  if (!owner) return json({ error: "Only the site's owner can see this." }, 403);
  return json({ connections: await listGrants(owner.uid) });
}

export async function DELETE(request: Request) {
  const owner = await ownerFromIdToken(request.headers.get("authorization"));
  if (!owner) return json({ error: "Only the site's owner can do this." }, 403);
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!(await listGrants(owner.uid)).some(g => g.id === id)) return json({ error: "That app is already disconnected." }, 404);
  await revokeGrant(id);
  return json({});
}
