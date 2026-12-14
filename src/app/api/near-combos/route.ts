import { NextResponse } from 'next/server';
import type { NearCombo } from '@/lib/bracketEdges';

// Two-card combos a deck is one card away from, by Commander Spellbook's find-my-combos
// (https://commanderspellbook.com). Only true two-card combos with nothing else required,
// in the deck's colors, most played first. Called server-side: Spellbook doesn't allow
// browser calls from other sites. Answers are kept for 12 hours per decklist.

const UA = 'CardcaptorStuart/1.0 (+https://ccs.stuartrampy.me)';
const TTL_MS = 12 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; combos: NearCombo[] }>();

interface SpellbookVariant {
  uses?: { card: { name: string } }[];
  requires?: unknown[];
  produces?: { feature: { name: string } }[];
  popularity?: number | null;
}

const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

export async function POST(request: Request) {
  let body: { commanders?: unknown; main?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail(400, 'Send JSON: { commanders: [{ card, quantity }], main: [{ card, quantity }] }.');
  }
  const clean = (list: unknown) => (Array.isArray(list) ? list : [])
    .filter((c): c is { card: string; quantity?: number } => !!c && typeof c.card === 'string' && c.card.length <= 256)
    .map(c => ({ card: c.card, quantity: Math.max(1, Math.min(99, Number(c.quantity) || 1)) }));
  const commanders = clean(body.commanders).slice(0, 12);
  const main = clean(body.main).slice(0, 600);
  if (!commanders.length && !main.length) return fail(400, 'The deck has no cards.');

  const key = JSON.stringify([commanders.map(c => c.card).sort(), main.map(c => c.card).sort()]);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return NextResponse.json({ combos: hit.combos });

  let variants: SpellbookVariant[];
  try {
    const res = await fetch('https://backend.commanderspellbook.com/find-my-combos', {
      method: 'POST',
      headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ commanders, main }),
      cache: 'no-store',
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) return fail(502, `Commander Spellbook returned an error (HTTP ${res.status}).`);
    variants = ((await res.json()) as { results?: { almostIncluded?: SpellbookVariant[] } }).results?.almostIncluded ?? [];
  } catch {
    return fail(502, 'Couldn’t reach Commander Spellbook.');
  }

  const inDeck = new Set([...commanders, ...main].map(c => c.card.split(' // ')[0]));
  const seen = new Set<string>();
  const combos: NearCombo[] = variants
    .filter(v => (v.uses?.length ?? 0) === 2 && !(v.requires?.length))
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .flatMap(v => {
      const names = (v.uses ?? []).map(u => u.card.name);
      const have = names.find(n => inDeck.has(n.split(' // ')[0]));
      const add = names.find(n => !inDeck.has(n.split(' // ')[0]));
      if (!have || !add || seen.has(add)) return [];
      seen.add(add);
      return [{ have, add, produces: (v.produces ?? []).map(p => p.feature.name).slice(0, 3) }];
    })
    .slice(0, 6);
  cache.set(key, { at: Date.now(), combos });
  return NextResponse.json({ combos });
}
