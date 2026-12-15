import { createMcpHandler, requireBearerAuth } from "@modelcontextprotocol/server";
import { RESOURCE_METADATA_URL, MCP_URL, verifyAccessToken } from "@/lib/server/oauth";
import { createServer } from "@/lib/server/mcp";

// The MCP server: Claude, Gemini and Antigravity work with the site through it. Every request
// needs an access token from lib/server/oauth; without one the 401 tells the app where to sign in.

// Card lookups and bracket checks wait on Scryfall and Commander Spellbook
export const maxDuration = 120;

// No requiredScopes: apps ask for exactly what the 401 names, and would never be offered editing.
// Every token can read; createServer gives the changing tools only to tokens that can write.
const gate = requireBearerAuth({
  verifier: { verifyAccessToken },
  expectedResource: new URL(MCP_URL),
  resourceMetadataUrl: RESOURCE_METADATA_URL,
});
const handler = createMcpHandler(({ authInfo }) => createServer(authInfo), {
  onerror: e => console.error("MCP request failed:", e.message),
});

async function serve(request: Request): Promise<Response> {
  const auth = await gate(request);
  const res = auth instanceof Response ? auth : await handler.fetch(request, { authInfo: auth });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export { serve as GET, serve as POST, serve as DELETE };
