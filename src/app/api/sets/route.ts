import { NextResponse } from 'next/server';
import { browseSets } from '@/lib/cardSearch';
import { allSets } from '@/lib/server/ready';

// Draftable set list from Scryfall, so new sets appear in the Add Box picker the day after Scryfall
// lists them at the latest, with no code change. Fetched ahead of time (lib/server/ready.ts).
const HOUR = { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' };

const DRAFTABLE_TYPES = new Set(['expansion', 'core', 'masters', 'draft_innovation', 'funny']);
const UPCOMING_WINDOW_DAYS = 30;

export interface DraftSet {
  code: string;
  name: string;
  releasedAt: string;
  type: string;
  cardCount: number;
  iconUrl?: string;
  upcoming: boolean;
  /** Bonus-sheet sets found in play boosters (Scryfall "masterpiece" children, e.g. SOS → SOA). */
  bonusSets: string[];
}

/**
 * GET /api/sets: the draftable sets, newest first (the Add Box picker).
 * GET /api/sets?codes=FDN,J25: { releases: { FDN: "2024-11-15", ... } } for any set codes,
 * of any type (Jumpstart, Beginner Box and other sets the picker leaves out).
 * GET /api/sets?browse=1: { soon, out }, the sets to come and the latest ones (the Cards page).
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams, codes = params.get('codes');
  try {
    const data = await allSets();

    if (params.has('browse')) {
      // The day in the US, where the release dates are from
      const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
      return NextResponse.json(browseSets(data, day), { headers: HOUR });
    }

    if (codes !== null) {
      const wanted = new Set(codes.split(',').map(c => c.trim().toUpperCase()).filter(Boolean));
      const releases: Record<string, string> = {};
      for (const set of data) {
        const code = set.code.toUpperCase();
        if (wanted.has(code) && set.released_at) releases[code] = set.released_at;
      }
      return NextResponse.json({ releases }, { headers: HOUR });
    }

    const today = new Date();
    const horizon = new Date(today.getTime() + UPCOMING_WINDOW_DAYS * 86400_000).toISOString().slice(0, 10);
    const todayStr = today.toISOString().slice(0, 10);

    // Scryfall marks bonus sheets (Mystical Archive, Stardates, Breaking News...) as
    // "masterpiece" sets whose parent is the main set — matches every hand-entered sheet.
    const bonusByParent = new Map<string, string[]>();
    for (const s of data) {
      if (s.set_type !== 'masterpiece' || !s.parent_set_code) continue;
      const parent = s.parent_set_code.toUpperCase();
      bonusByParent.set(parent, [...(bonusByParent.get(parent) ?? []), s.code.toUpperCase()]);
    }

    const sets: DraftSet[] = data
      .filter(s =>
        DRAFTABLE_TYPES.has(s.set_type) &&
        !s.digital &&
        !s.parent_set_code &&          // skip art series, alchemy, promos, commander decks
        s.card_count >= 60 &&          // skip tiny teaser/preview sets
        !!s.released_at &&
        s.released_at <= horizon)
      .map(s => ({
        code: s.code.toUpperCase(),
        name: s.name,
        releasedAt: s.released_at!,
        type: s.set_type,
        cardCount: s.card_count,
        iconUrl: s.icon_svg_uri,
        upcoming: s.released_at! > todayStr,
        bonusSets: bonusByParent.get(s.code.toUpperCase()) ?? [],
      }))
      .sort((a, b) => b.releasedAt.localeCompare(a.releasedAt));

    return NextResponse.json({ sets }, { headers: HOUR });
  } catch {
    return NextResponse.json({ error: 'Could not reach Scryfall' }, { status: 502 });
  }
}
