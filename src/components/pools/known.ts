// What Scryfall says of a pool's cards, looked up once and shared by the pool page and its deck suggestions

import { useEffect, useState } from "react";
import { collectionCall } from "@/lib/cardPrices";
import type { Card } from "@/lib/cardSearch";
import type { BrewCard } from "@/lib/brew";
import type { Archetype, Texts } from "@/lib/poolWhy";
import type { SetCard } from "@/lib/setCards";

export const known = new Map<string, Card>();
export async function learn(ids: string[]) { const ask = [...new Set(ids)].filter(id => !known.has(id)); for (let i = 0; i < ask.length; i += 75) for (const c of await collectionCall<Card>(ask.slice(i, i + 75).map(id => ({ id })))) known.set(c.id, c); }

const both = (c: Card, of: "type_line" | "oracle_text", by: string) => c[of] || (c.card_faces ?? []).map(f => f[of] ?? "").join(by);
const textsOf = (ids: string[]): Texts => new Map(ids.flatMap(id => { const c = known.get(id); return c ? [[id, { type: both(c, "type_line", " // "), text: both(c, "oracle_text", "\n"), toughness: c.toughness ?? c.card_faces?.[0]?.toughness }] as const] : []; }));
/** What the pool's cards say. null while it is being looked up; whatever there is after eight seconds, as shops have poor signal. */
export function useTexts(cards: BrewCard[]): Texts | null {
  const ids = [...new Set(cards.map(c => c.printing))].sort().join(), [got, setGot] = useState<{ ids: string; texts: Texts } | null>(null);
  useEffect(() => {
    if (!ids) return;
    const l = ids.split(","); let gone = false;
    const done = () => { if (!gone) setGot({ ids, texts: textsOf(l) }); }, late = setTimeout(done, 8000);
    learn(l).catch(() => { /* goes without */ }).then(() => { clearTimeout(late); done(); });
    return () => { gone = true; clearTimeout(late); };
  }, [ids]);
  return got?.ids === ids ? got.texts : null;
}

const LETTER: Record<string, string> = { White: "W", Blue: "U", Black: "B", Red: "R", Green: "G" };
/** The decks a set was made for, as Wizards describes them. Empty until they're there, or when nobody has said. */
export function useArchetypes(set: string): Archetype[] {
  const [got, setGot] = useState<{ set: string; all: Archetype[] }>({ set: "", all: [] });
  useEffect(() => {
    if (!set) return;
    const stop = new AbortController();
    fetch(`/api/archetypes?set=${encodeURIComponent(set)}&from=wizards`, { signal: stop.signal }).then(async r => {
      const d = r.ok ? await r.json() as { archetypes: { name: string; colors: string[]; desc: string; source?: string }[] } : { archetypes: [] };
      // Made-up names for two colors ("White-Blue Strategy") say nothing
      if (!stop.signal.aborted) setGot({ set, all: d.archetypes.filter(a => a.source !== "scryfall").map(a => ({ name: a.name.replace(/^(White|Blue|Black|Red|Green)-(White|Blue|Black|Red|Green)[\s:—-]+/, ""), colors: a.colors.map(c => LETTER[c] ?? "").join(""), desc: a.desc })) });
    }).catch(() => { /* suggestions do without */ });
    return () => stop.abort();
  }, [set]);
  return got.set === set ? got.all : [];
}

const sets = new Map<string, SetCard[]>();
/** A set's cards, to know what the others may hold. null while they're looked up, "failed" when they couldn't be. */
export function useSetCards(set: string): { cards: SetCard[] | "failed" | null; again: () => void } {
  const [got, setGot] = useState<{ set: string; cards: SetCard[] | "failed" }>({ set: "", cards: [] }), [tries, setTries] = useState(0);
  useEffect(() => {
    if (!set || sets.has(set)) return;
    let gone = false;
    fetch(`/api/set-cards?set=${encodeURIComponent(set)}`).then(async r => {
      // A set nobody knows has no cards to show
      if (!r.ok && r.status !== 404) throw new Error();
      const l = r.ok ? ((await r.json()) as { cards: SetCard[] }).cards : []; sets.set(set, l); if (!gone) setGot({ set, cards: l });
    }).catch(() => { if (!gone) setGot({ set, cards: "failed" }); });
    return () => { gone = true; };
  }, [set, tries]);
  return { cards: sets.get(set) ?? (got.set === set ? got.cards : null), again: () => { setGot({ set: "", cards: [] }); setTries(t => t + 1); } };
}
