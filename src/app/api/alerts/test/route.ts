import { ownerFromIdToken } from "@/lib/server/oauth";
import { getDoc } from "@/lib/server/firestore";
import { sendTo, type Device } from "@/lib/server/push";

// POST { device }: send the owner's device a notification, to see that they arrive.
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const no = (error: string, status: number) => Response.json({ error }, { status, headers });
  try {
    const owner = await ownerFromIdToken(request.headers.get("authorization") ?? "");
    if (!owner) return no("Sign in with the owner's account.", 403);
    const { device } = await request.json().catch(() => ({})) as { device?: unknown };
    const d = typeof device === "string" && /^[0-9a-f]{32}$/.test(device) ? await getDoc<Device>(`users/${owner.uid}/devices/${device}`) : null;
    const r = d ? await sendTo(d.data.token, { title: "Alerts are on", body: "You'll hear when a card on your want list gets to your price.", url: "/collection/wants", tag: "test" }) : "gone";
    if (r === "sent") return Response.json({ sent: true }, { headers });
    return r === "gone" ? no("Alerts have lapsed on this device. Turn them off, then on again.", 410) : no("Google's push service didn't take the alert. Try again in a minute.", 502);
  } catch (e) {
    console.error("alerts:", e instanceof Error ? e.message : e);
    return no("The test alert couldn't be sent just now.", 502);
  }
}
