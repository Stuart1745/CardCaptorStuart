import type { Brew } from "@/lib/brew";
import { newDeckId, type Deck } from "@/lib/decks";
import { fromHub } from "./cardsByName";
import { keepBrew } from "./useBrew";
import type { BrewApi } from "./useBrewApi";

/** The builder's copy of a deck on the hub: the one there is, or a new one. Returns its ID. */
export async function openInBuilder(api: BrewApi, deck: Deck): Promise<string> {
  // Left as it is: what was changed here since isn't on the hub yet. The builder says when the hub's is newer.
  const had = (await api.brews.load()).find(b => b.deckId === deck.id);
  if (had) return had.id;
  const { cards, missed } = await fromHub(deck), at = new Date().toISOString();
  const brew: Brew = { id: `brew-${newDeckId(deck.name)}`, name: deck.name, format: deck.format, cards, deckId: deck.id, ...(deck.updatedAt ? { synced: deck.updatedAt } : {}), ...(deck.bracket ? { aim: deck.bracket } : {}), made: at, at };
  await api.brews.save(brew); keepBrew(brew);
  if (missed.length) try { sessionStorage.setItem("ccs-brew-missed", JSON.stringify(missed)); } catch { /* it opens without saying so */ }
  return brew.id;
}
