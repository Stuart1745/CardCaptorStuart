// How a card's name is written. A split or two-faced card is "Fire // Ice" in full, but lists often
// have only the front ("Fire") or one slash ("Fire/Ice"). SP//dr is one name, not two.

/** The name to ask Scryfall's /cards/collection for: it knows "Fire", not "Fire // Ice". */
export const askName = (name: string) => name.split(/\s+\/\/?\s+|(?<=[^/\s])\/(?=[^/\s])/)[0].trim();
/** "Front // Back" and "Front" are the same card. */
export const cardKey = (name: string) => askName(name).toLowerCase();
