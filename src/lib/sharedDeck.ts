// A deck being built, shared by link (/decks/shared/{id}): what visitors get to see, and their comments.

import type { Brew, BrewCard } from "./brew";

export const MOST_WORDS = 500, MOST_COMMENTS = 300, MOST_EACH = 30;
/** What the owner's own comments are signed with */
export const OWNER_NAME = "Stuart";

export interface DeckComment {
  id: string; name: string; text: string; at: string;
  /** A card of the deck it is about */
  card?: string;
  /** A card they think should go in */
  add?: string;
  /** Written by the owner of the deck */
  owner?: true;
  /** Written from this browser, which can take it back */
  mine?: true;
}
export type SharedBrew = Pick<Brew, "name" | "format" | "cards" | "at">;
export interface SharedDeck extends SharedBrew { id: string; comments: DeckComment[]; isOwner: boolean }
/** The owner's view of a link. `said`: when each comment by someone else was written. */
export interface DeckShare { id: string; brew: string; comments: number; said: string[] }

/** What a visitor may see of a deck. Every field is named here, so what the owner has, paid, keeps or turned down stays private. */
export const openBrew = (b: Brew): SharedBrew => ({
  name: b.name, format: b.format, at: b.at,
  cards: b.cards.map(({ qty, name, board, type, cmc, tags, key, printing, o, ci, cost, set, cn, image, scryfallUri, gameChanger }): BrewCard =>
    ({ qty, name, board, type, cmc, printing, o, ci, set, cn, image, scryfallUri, ...(cost ? { cost } : {}), ...(tags?.length ? { tags } : {}), ...(key ? { key } : {}), ...(gameChanger ? { gameChanger } : {}) })),
});

/** How many comments came in since the owner last looked */
export const unread = (s: DeckShare, seen: string | null) => s.said.filter(at => !seen || at > seen).length;
