import { resourceMetadata } from "@/lib/server/oauth";

// RFC 9728: tells an app where to sign in for the MCP server. Served at the root and under /mcp.
export async function GET(_request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const path = (await params).path ?? [];
  if (path.length && path.join("/") !== "mcp") return new Response(null, { status: 404 });
  return Response.json(resourceMetadata, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" } });
}
