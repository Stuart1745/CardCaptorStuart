// Asking Scryfall from the server. It allows about two card lookups a second and then turns
// everything away for a minute, so every lookup on this server waits for its turn.

const GAP = 600;
let next = 0;

/** `fetch`, in turn */
export async function scryfall(url: string, init?: RequestInit): Promise<Response> {
  const now = Date.now(), at = Math.max(now, next);
  next = at + GAP;
  if (at > now) await new Promise(r => setTimeout(r, at - now));
  // The time limit counts from when it is sent, not from when it got in line
  return fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
}
