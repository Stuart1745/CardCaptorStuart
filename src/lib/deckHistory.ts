// A deck's earlier versions: what each change did, and what going back would do. Kept by
// lib/server/deckHistory.ts, for changes made on the site and by connected AI apps alike.

import { cardKey } from "./cardName";
import type { Deck, DeckCardEntry } from "./decks";

export interface Lines { qty: number; name: string }
/** From one version of a deck to another */
export interface DeckChange { added: Lines[]; cut: Lines[]; /** Cards that are in both as another printing or finish */ reprinted: string[]; /** What else is different, in words */ also: string[] }
/** One change that was made: how the deck was before it is what is kept */
export interface DeckVersion {
  id: string; at: string;
  /** What was done, as in "Edited" or "Cut 1 Farewell" */
  action: string; /** The AI app that did it; "" for the owner on the site */ app: string;
  /** Cards it had before */
  size: number;
  /** What the change did */
  did: DeckChange;
  /** What going back to just before it would do to the deck as it is now */
  back: DeckChange;
}

const count = (cards: DeckCardEntry[]) => { const m = new Map<string, Lines>(); for (const c of cards) { const k = cardKey(c.name), h = m.get(k); if (h) h.qty += c.qty; else m.set(k, { qty: c.qty, name: c.name }); } return m; };
const prints = (cards: DeckCardEntry[]) => { const m = new Map<string, string>(); for (const c of cards) if (c.printing) m.set(cardKey(c.name), `${m.get(cardKey(c.name)) ?? ""}|${c.printing}${c.foil ? "*" : ""}`); return m; };
const bosses = (d: Deck) => (d.cards ?? []).filter(c => c.board === "commander").map(c => c.name).sort().join(" and ") || d.commander || "";
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? "") === JSON.stringify(b ?? "");
const marks = (d: Deck, of: (c: DeckCardEntry) => string) => { const m: Record<string, string> = {}; for (const c of [...(d.cards ?? [])].sort((a, b) => a.name.localeCompare(b.name))) m[cardKey(c.name)] = of(c); return m; };
/** Whether a mark differs on a card both have: cards that came or went say enough by themselves */
const remarked = (a: Record<string, string>, b: Record<string, string>) => Object.keys(a).some(k => k in b && a[k] !== b[k]);

export function deckChange(from: Deck, to: Deck): DeckChange {
  const a = count(from.cards ?? []), b = count(to.cards ?? []), pa = prints(from.cards ?? []), pb = prints(to.cards ?? []), by = (x: Lines, y: Lines) => x.name.localeCompare(y.name);
  const more = (x: Map<string, Lines>, y: Map<string, Lines>) => [...y].flatMap(([k, l]) => { const n = l.qty - (x.get(k)?.qty ?? 0); return n > 0 ? [{ qty: n, name: l.name }] : []; }).sort(by);
  const text: [keyof Deck, string][] = [["description", "description"], ["playGuide", "how to play it"], ["primer", "primer"], ["link", "link"], ["precon", "precon"], ["pods", "pods"], ["bracket", "bracket you set"]];
  return {
    added: more(a, b), cut: more(b, a),
    reprinted: [...b].filter(([k]) => a.has(k) && pa.has(k) && pb.has(k) && pa.get(k) !== pb.get(k)).map(([, l]) => l.name).sort(),
    also: [
      ...(from.name.trim() !== to.name.trim() ? [`name (${to.name.trim()})`] : []), ...(from.format !== to.format ? [`format (${to.format})`] : []), ...(bosses(from) !== bosses(to) ? [`commander (${bosses(to) || "none"})`] : []),
      ...text.filter(([k]) => !same(from[k], to[k])).map(([, l]) => l),
      ...(remarked(marks(from, c => (c.tags ?? []).join()), marks(to, c => (c.tags ?? []).join())) ? ["categories"] : []), ...(remarked(marks(from, c => (c.key ? "key" : "")), marks(to, c => (c.key ? "key" : ""))) ? ["key cards"] : []),
    ],
  };
}
export const nothing = (c: DeckChange) => !c.added.length && !c.cut.length && !c.reprinted.length && !c.also.length;
export const sizeOf = (l: Lines[]) => l.reduce((n, x) => n + x.qty, 0);
