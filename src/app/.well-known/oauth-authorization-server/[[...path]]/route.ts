import { oauthMetadata } from "@/lib/server/oauth";

// RFC 8414: the sign-in server's addresses. Some apps ask under /mcp, so that works too.
export async function GET(_request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const path = (await params).path ?? [];
  if (path.length && path.join("/") !== "mcp") return new Response(null, { status: 404 });
  return Response.json(oauthMetadata, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" } });
}
