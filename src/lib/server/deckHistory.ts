// The earlier versions of each Deck Hub deck, in decks/{id}/history, which browsers can't read
// (firestore.rules). A version is the deck as it was just before a change, whether that was made on the
// site (/api/deck-history keeps it first) or by a connected AI app (mcp/decks.ts, in the same commit).

import { deckChange, nothing, type DeckVersion } from "../deckHistory";
import { deckSize, type Deck } from "../decks";
import { commit, getDoc, listDocs, type Write } from "./firestore";

export interface Version extends Record<string, unknown> { savedAt: string; action: string; app: string; deck: string }
export const KEEP_VERSIONS = 30;
/** Who made a change on the site; an AI app goes by its own name */
export const SITE_APP = "the site";

const at = (deckId: string) => `decks/${deckId}/history`;
/** Keep the deck as it is now; goes in the same commit as the change. */
export const keepVersion = (deck: Deck, action: string, app: string): Write => ({
  create: `${at(deck.id)}/${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  data: { savedAt: new Date(), action, app, deck: JSON.stringify(deck) },
});
const newest = <T extends { id: string }>(l: T[]) => l.sort((a, b) => b.id.localeCompare(a.id));
/** The kept versions without their decks, newest first */
export const listVersions = async (deckId: string) => newest(await listDocs<Version>(at(deckId), ["savedAt", "action", "app"]));
/** Only the last KEEP_VERSIONS stay */
export async function tidyVersions(deckId: string) {
  await listVersions(deckId).then(l => commit(l.slice(KEEP_VERSIONS).map(v => ({ delete: `${at(deckId)}/${v.id}` })))).catch(() => { /* tidied next time */ });
}

const readDeck = async (id: string) => { const d = await getDoc<Omit<Deck, "id">>(`decks/${id}`); return d && { deck: { ...d.data, id } as Deck, updateTime: d.updateTime }; };
/** Keep a deck as it is, just before the site changes or deletes it. False when there is no such deck. */
export async function keepNow(deckId: string, action: string): Promise<boolean> {
  const now = await readDeck(deckId);
  if (!now) return false;
  await commit([keepVersion(now.deck, action, SITE_APP)]);
  await tidyVersions(deckId);
  return true;
}

/** What was done to a deck, newest first, each with what it changed. `gone`: the deck itself was deleted. */
export async function versionsOf(deckId: string): Promise<{ gone: boolean; name: string; versions: DeckVersion[] }> {
  const [now, docs] = await Promise.all([readDeck(deckId), listDocs<Version>(at(deckId))]), kept = newest(docs).map(d => ({ id: d.id, ...d.data, was: JSON.parse(d.data.deck) as Deck })), none: Deck = { id: deckId, name: "", format: "", thumbnail: "", colors: [], cards: [] };
  const versions = kept.flatMap((v, i): DeckVersion[] => {
    const after = i ? kept[i - 1].was : now?.deck, did = after ? deckChange(v.was, after) : { added: [], cut: [], reprinted: [], also: [] };
    // Saved without changing anything, or the save after it never came
    if (after && nothing(did)) return [];
    return [{ id: v.id, at: v.savedAt, action: v.action, app: v.app === SITE_APP ? "" : v.app, size: deckSize(v.was.cards ?? []), did, back: now ? deckChange(now.deck, v.was) : deckChange({ ...none, ...v.was, cards: [] }, v.was) }];
  });
  return { gone: !now, name: now?.deck.name ?? kept[0]?.was.name ?? "", versions };
}

/** Put a deck back to just before a change, or bring a deleted one back. How it is now is kept first. Null when there is no such version. */
export async function restoreVersion(deckId: string, version: string, app: string): Promise<{ deck: Deck; action: string } | null> {
  const saved = await getDoc<Version>(`${at(deckId)}/${version}`);
  if (!saved) return null;
  const { id, ...data } = JSON.parse(saved.data.deck) as Deck, now = await readDeck(deckId);
  data.updatedAt = new Date().toISOString();
  if (now) {
    // Whether it is taken apart is about the cards on the shelf, which going back doesn't change
    if (now.deck.apart) data.apart = now.deck.apart; else delete data.apart;
    // Fields added since then are removed, so it really is the earlier deck
    const cleared = Object.fromEntries(Object.keys(now.deck).filter(k => k !== "id" && !(k in data)).map(k => [k, undefined]));
    await commit([keepVersion(now.deck, "Restored an earlier version", app), { patch: `decks/${id}`, data: { ...cleared, ...data }, ifUpdateTime: now.updateTime }]);
    await tidyVersions(deckId);
  } else await commit([{ create: `decks/${id}`, data }]);
  return { deck: { ...data, id }, action: saved.data.action };
}
