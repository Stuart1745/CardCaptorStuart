// Tells Shopify's catalog what this site can do as a shopping program (https://ucp.dev): search it and
// show what it finds (lib/server/storeSearch.ts). It can't fill a cart or buy anything.
const version = "2026-08-25", spec = `https://ucp.dev/${version}`, search = "dev.ucp.shopping.catalog.search", lookup = "dev.ucp.shopping.catalog.lookup";
const ucp = {
  version,
  services: { "dev.ucp.shopping": [{ version, spec: `${spec}/specification/overview`, transport: "mcp", schema: `${spec}/services/shopping/mcp.openrpc.json` }] },
  capabilities: { [search]: [{ version }], [lookup]: [{ version }], "dev.shopify.catalog.global": [{ version, extends: [search, lookup] }] },
  // Empty, but a profile without it is refused as malformed
  payment_handlers: {},
};
export const GET = () => Response.json({ ucp }, { headers: { "Cache-Control": "public, max-age=3600" } });
