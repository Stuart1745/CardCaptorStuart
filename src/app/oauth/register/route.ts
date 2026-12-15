import { json, oauthFailure, registerClient } from "@/lib/server/oauth";

// RFC 7591: an app registers itself. Open to anyone, stores nothing, and grants nothing.
export async function POST(request: Request) {
  try {
    return json(registerClient(await request.json().catch(() => null)), 201);
  } catch (e) { return oauthFailure(e); }
}
