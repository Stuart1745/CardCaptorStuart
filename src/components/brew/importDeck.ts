"use client";

import { type Brew, type BrewCard, type Shelf } from "@/lib/brew";
import { cardKey } from "@/lib/cardName";
import { MOST_LINES, aloneIn, asList, linkHelp, linkIn, nameIn, type Incoming } from "@/lib/deckImport";
import { isCommanderDeck, newDeckId, parseDecklist } from "@/lib/decks";
import type { ImportedDeck } from "@/app/api/import-deck/route";
import { fromLines } from "./cardsByName";
import { keepBrew } from "./useBrew";
import { frontOf } from "./parts";
import type { BrewApi } from "./useBrewApi";

/** Something the owner can do something about */
export class ImportError extends Error {}
/** What goes for every deck that is brought in, unless the deck says otherwise itself */
export interface ImportAs { name?: string; format: string; themes: string[]; aim?: number }

/** A list, a file or a link as a deck in the builder, saved. `missed`: lines no card was found for. */
export async function importDeck(api: BrewApi, from: Incoming, as: ImportAs, shelf: Shelf | null): Promise<{ brew: Brew; missed: string[] }> {
  let { name, text } = from, { format, aim } = as, keys: string[] = [];
  const link = linkIn(text), help = link && linkHelp(link);
  if (help) throw new ImportError(help);
  if (link) {
    const r = await fetch(`/api/import-deck?url=${encodeURIComponent(link)}`), d = await r.json() as ImportedDeck & { error?: string };
    if (!r.ok) throw new ImportError(d.error ?? "That deck couldn't be read.");
    name = d.name.slice(0, 80); text = d.decklistText; format = d.format ?? format; aim ??= d.bracket; keys = d.keyCards?.map(cardKey) ?? [];
  }
  const list = asList(text), lines = parseDecklist(list);
  if (!lines.length) throw new ImportError("There are no cards in that. It takes a decklist, one card a line, or an Archidekt link.");
  if (lines.length > MOST_LINES) throw new ImportError(`That has ${lines.length} different cards, too many for a deck. A whole collection goes in under Collection, with Import.`);
  const found = await fromLines(lines, shelf);
  if (!found.cards.length) throw new ImportError("None of those are cards Scryfall knows.");
  let cards: BrewCard[] = keys.length ? found.cards.map(c => (keys.includes(cardKey(c.name)) ? { ...c, key: true } : c)) : found.cards;
  if (isCommanderDeck({ format })) {
    const alone = aloneIn(lines).map(cardKey), boss = cards.find(c => alone.includes(cardKey(c.name)) && /Legendary/.test(c.type) && /Creature|Vehicle|Spacecraft|Planeswalker/.test(c.type));
    if (boss) cards = [{ ...boss, board: "commander" }, ...cards.filter(c => c !== boss)];
  }
  const called = as.name || name || nameIn(text) || frontOf(cards.find(c => c.board === "commander")?.name ?? "New deck").split(",")[0], at = new Date().toISOString();
  const brew: Brew = { id: `brew-${newDeckId(called)}`, name: called, format, cards, ...(as.themes.length ? { themes: as.themes } : {}), ...(aim ? { aim } : {}), made: at, at };
  await api.brews.save(brew); keepBrew(brew);
  return { brew, missed: found.missed };
}
