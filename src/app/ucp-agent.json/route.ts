import { directory, signingKey } from "@/lib/server/webBot";

// Tells a store what this site can do as a shopping program (https://ucp.dev): look at its catalog.
// It can't fill a cart or buy anything. The key is what the store checks our requests with: `keys` now,
// `signing_keys` until version 2026-08-25, and stores may still look there.
const version = "2026-08-25", spec = `https://ucp.dev/${version}`;
const ucp = {
  version,
  services: { "dev.ucp.shopping": [{ version, spec: `${spec}/specification/overview`, transport: "mcp", schema: `${spec}/services/shopping/mcp.openrpc.json` }] },
  capabilities: { "dev.ucp.shopping.catalog.search": [{ version }], "dev.ucp.shopping.catalog.lookup": [{ version }] },
  // Empty, but a profile without it is refused as malformed
  payment_handlers: {},
};
export async function GET() {
  const k = await signingKey().catch(() => null), { keys } = directory(k);
  return Response.json({ ucp, keys, signing_keys: keys }, { headers: { "Cache-Control": `public, max-age=${k ? 3600 : 60}` } });
}
