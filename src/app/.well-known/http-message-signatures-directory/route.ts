import { directory, signingKey } from "@/lib/server/webBot";

// The public key that this site signs its requests to other sites with (lib/server/webBot.ts)
export async function GET() {
  const k = await signingKey().catch(() => null);
  return new Response(JSON.stringify(directory(k)), { headers: { "Content-Type": "application/http-message-signatures-directory+json", "Cache-Control": `public, max-age=${k ? 3600 : 60}` } });
}
