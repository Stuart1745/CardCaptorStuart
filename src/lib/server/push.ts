// Notifications to the owner's phone and computers, through Firebase Cloud Messaging. There is no key
// to look after: the site sends as its own service account, and Google signs the push.
// users/{uid}/devices/{id} holds the address of each browser where alerts were turned on
// (components/wants/usePush.ts); public/sw.js shows what arrives.
import { PROJECT, accessToken, commit, listDocs } from "./firestore";

export interface Device { token: string; name: string; at: string }
export interface Notice { title: string; body: string; /** Page to open, on this site */ url: string; /** A newer one with the same tag takes its place */ tag: string }
export type Sent = "sent" | "gone" | "failed";

/** Send to one browser. "gone" when it no longer takes them: uninstalled, or its data was cleared. */
export async function sendTo(token: string, n: Notice): Promise<Sent> {
  for (let tries = 0; ; tries++) {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${PROJECT}/messages:send`, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
      // Data only: sw.js words and shows it. Kept for two days if the phone is off.
      body: JSON.stringify({ message: { token, data: { ...n }, webpush: { headers: { TTL: "172800", Urgency: "high" } } } }),
    }).catch(() => null);
    if (res?.ok) return "sent";
    if (res?.status === 404) return "gone";
    if (res && res.status < 500 && res.status !== 429 || tries >= 2) { console.error("push:", res?.status ?? "no answer"); return "failed"; }
    await new Promise(r => setTimeout(r, 1500 * (tries + 1)));
  }
}

/** Send to every device of an account, forgetting those that are gone. */
export async function sendToAll(uid: string, n: Notice): Promise<Record<Sent, number>> {
  const count = { sent: 0, gone: 0, failed: 0 };
  for (const d of await listDocs<Device>(`users/${uid}/devices`)) {
    const r = await sendTo(d.data.token, n);
    count[r]++;
    if (r === "gone") await commit([{ delete: `users/${uid}/devices/${d.id}` }]);
  }
  return count;
}
