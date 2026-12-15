import { json, oauthFailure, revokeToken } from "@/lib/server/oauth";

// RFC 7009: an app hands back its token when it is disconnected. Unknown tokens answer 200 too.
export async function POST(request: Request) {
  try {
    const token = new URLSearchParams(await request.text()).get("token");
    if (token) await revokeToken(token);
    return json({});
  } catch (e) { return oauthFailure(e); }
}
