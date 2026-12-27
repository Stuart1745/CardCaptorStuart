// Telling the owner when a card they have goes up a lot in a week: a good time to sell or trade it.
// The daily price record has what is needed; lib/server/jumps.ts looks after each day is recorded.

import type { CollectionCard } from "./collection";
import { dayBefore, movers, type Mover, type PriceHistory } from "./priceHistory";

/** users/{uid}/settings/jumps. There while the alerts are on. */
export interface JumpRule { /** Percent up in a week */ up: number; /** And dollars up, a copy */ least: number }
export const DEFAULT_RULE: JumpRule = { up: 25, least: 2 };
export const RULE_UP = [15, 25, 50, 100], RULE_LEAST = [1, 2, 5, 10];

/** By priceKey: the price that was last told about */
export type Told = Record<string, number>;
/** A jump, as it is kept until it has been said */
export interface Jump { n: string; q: number; from: number; to: number; f?: "foil" | "etched" }

/**
 * The cards that jumped in the week before the last recorded day, biggest gain first. A card is told
 * about once, and again only after going up as much again from there, or after falling back and rising anew.
 */
export function jumps(cards: CollectionCard[], h: PriceHistory, told: Told, rule: JumpRule): { news: Jump[]; told: Told } {
  const times = 1 + rule.up / 100, next: Told = {}, now = new Map<string, number>();
  for (const [k, row] of h.prices) now.set(k, row[row.length - 1]);
  for (const [k, price] of Object.entries(told)) if ((now.get(k) ?? 0) > price / times) next[k] = price;
  const up = movers(cards, h, dayBefore(h.dates.at(-1)!, 7), rule.least).up.filter((m: Mover) => m.from > 0 && m.to >= m.from * times && (!next[m.key] || m.to >= next[m.key] * times));
  for (const m of up) next[m.key] = Math.round(m.to * 100) / 100;
  return { news: up.map(m => ({ n: m.card.n, q: m.q, from: m.from, to: m.to, ...(m.card.f ? { f: m.card.f } : {}) })), told: next };
}

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** The notification for cards that jumped */
export function jumpAlert(news: Jump[]): { title: string; body: string } {
  const name = (j: Jump) => `${j.n.split(" // ")[0]}${j.f ? " (foil)" : ""}`;
  if (news.length === 1) { const [j] = news; return { title: `${name(j)} is up to ${money(j.to)}`, body: `It was ${money(j.from)} a week ago. You have ${j.q}.` }; }
  const more = news.length - 3;
  return { title: `${news.length} of your cards jumped this week`, body: `${news.slice(0, 3).map(j => `${name(j)} ${money(j.from)} to ${money(j.to)}`).join(", ")}${more > 0 ? `, and ${more} more` : ""}` };
}
