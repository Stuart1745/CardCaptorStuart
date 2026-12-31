import type { User } from "firebase/auth";
import type { DeckVersion } from "@/lib/deckHistory";
import type { Deck } from "@/lib/decks";

/** Something to show as it is */
export class HistoryError extends Error {}
async function ask<T>(user: User, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try { res = await fetch(url, { headers: { Authorization: `Bearer ${await user.getIdToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }); }
  catch { throw new HistoryError("Couldn't reach the site. Check your connection and try again."); }
  const data = await res.json().catch(() => null) as (T & { error?: string }) | null;
  if (!res.ok || !data) throw new HistoryError(data?.error ?? "Something went wrong. Try again in a minute.");
  return data;
}
/** Keep a deck of the Deck Hub as it is, before it is changed or deleted. When this fails, the change shouldn't be made. */
export async function keepDeck(user: User, deck: string, why: "edit" | "builder" | "delete"): Promise<void> {
  try { await ask(user, "/api/deck-history", { deck, keep: why }); }
  catch (e) { throw new HistoryError(`The deck as it was couldn't be kept, so nothing was changed. ${e instanceof Error ? e.message : ""}`.trim()); }
}
export const deckVersions = (user: User, deck: string) => ask<{ gone: boolean; name: string; versions: DeckVersion[] }>(user, `/api/deck-history?deck=${encodeURIComponent(deck)}`);
export const goBack = async (user: User, deck: string, version: string) => (await ask<{ deck: Deck }>(user, "/api/deck-history", { deck, back: version })).deck;
