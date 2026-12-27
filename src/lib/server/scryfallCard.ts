// One card for its page, asked of Scryfall once a half day however many people open it.

import { cache } from "react";
import { CARD_ID, type Card } from "@/lib/cardSearch";

/** The card, null when there is no such printing, or undefined when Scryfall didn't answer */
export const scryfallCard = cache(async (id: string): Promise<Card | null | undefined> => {
  if (!CARD_ID.test(id)) return null;
  try {
    const res = await fetch(`https://api.scryfall.com/cards/${id}`, {
      next: { revalidate: 43_200 }, signal: AbortSignal.timeout(8000),
      headers: { "User-Agent": "CardcaptorStuart/1.0 (+https://ccs.stuartrampy.me)", Accept: "application/json" },
    });
    if (res.status === 404) return null;
    return res.ok ? await res.json() as Card : undefined;
  } catch { return undefined; }
});
