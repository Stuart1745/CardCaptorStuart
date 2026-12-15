import { json, oauthFailure, tokenRequest } from "@/lib/server/oauth";

// Swap a one-time code, or a refresh token, for new tokens.
export async function POST(request: Request) {
  try {
    const form = new URLSearchParams(await request.text());
    // Some apps put the client ID in a Basic header even with no secret
    const basic = request.headers.get("authorization")?.match(/^Basic (.+)$/i)?.[1];
    if (basic && !form.has("client_id")) form.set("client_id", decodeURIComponent(Buffer.from(basic, "base64").toString().split(":")[0]));
    return json(await tokenRequest(form));
  } catch (e) { return oauthFailure(e); }
}
