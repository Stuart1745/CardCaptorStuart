// Tells a store what this site can do as a shopping program (https://ucp.dev): look at its catalog.
// It can't fill a cart or buy anything.
const version = "2026-08-25";
export const dynamic = "force-static";
export const GET = () => Response.json({ ucp: { version, capabilities: { "dev.ucp.shopping.catalog.search": [{ version }], "dev.ucp.shopping.catalog.lookup": [{ version }] } } }, { headers: { "Cache-Control": "public, max-age=3600" } });
