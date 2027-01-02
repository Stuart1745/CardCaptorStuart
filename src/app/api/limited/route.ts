import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { ratingsFrom, type Ratings } from "@/lib/poolAdvice";

/**
 * GET /api/limited?set=HOB  (&kind=draft)
 *
 * How strong a set's cards are in sealed (or draft), by name. From 17Lands' public datasets, built weekly into
 * data/limited-stats; for a set they don't have yet, guesses from what the cards say (data/limited-guess).
 */
interface Stats { games: number; colorPairs?: Record<string, { games: number }>; cards: Record<string, { gihWr: number | null; gihGames: number }>; sealed?: { games: number; cards: Record<string, [number, number]>; pairs?: Ratings["pairs"] } }
const read = async <T,>(folder: string, set: string): Promise<T | null> => { try { return JSON.parse(await readFile(path.join(process.cwd(), "data", folder, `${set}.json`), "utf8")) as T; } catch { return null; } };

export async function GET(req: NextRequest) {
  const set = (req.nextUrl.searchParams.get("set") ?? "").toUpperCase(), draft = req.nextUrl.searchParams.get("kind") === "draft";
  // The code is used in a file's path
  if (!/^[A-Z0-9]{2,6}$/.test(set)) return NextResponse.json({ error: "Give a set, like ?set=HOB" }, { status: 400 });
  const headers = { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" };
  const s = set === "MANIFEST" ? null : await read<Stats>("limited-stats", set);
  if (s) {
    const sealed = s.sealed && s.sealed.games >= 2000 ? s.sealed : null;
    const r: Ratings = sealed && !draft ? { set, from: "sealed", games: sealed.games, cards: ratingsFrom(sealed.cards), ...(sealed.pairs ? { pairs: sealed.pairs, met: Object.fromEntries(Object.entries(sealed.pairs).map(([k, [, n]]) => [k, n])) } : {}) }
      : { set, from: "draft", games: s.games, cards: ratingsFrom(Object.fromEntries(Object.entries(s.cards).flatMap(([n, c]) => (c.gihWr === null ? [] : [[n, [c.gihWr, c.gihGames] as [number, number]]])))), ...(s.colorPairs ? { met: Object.fromEntries(Object.entries(s.colorPairs).flatMap(([k, v]) => (k.length === 2 ? [[k, v.games]] : []))) } : {}) };
    return NextResponse.json(r, { headers });
  }
  const g = await read<{ cards: Record<string, number> }>("limited-guess", set);
  if (!g) return NextResponse.json({ error: "There are no numbers for that set." }, { status: 404, headers });
  return NextResponse.json({ set, from: "guess", games: 0, cards: Object.fromEntries(Object.entries(g.cards).map(([n, p]) => [n, [p, 0]])) } satisfies Ratings, { headers });
}
