// Answers worked out ahead of time, by the job that records the day's prices (/api/prices/record), so
// that nobody waits for them: what each box sells for and what its packs are worth (each means reading a
// set's whole card file, about a second of work, and the Play Box page asks for every box at once), and
// the list of sets. Kept in `ready/{name}`, which browsers can't reach (firestore.rules). When an answer
// isn't there, or is over two days old, it is worked out on the spot as before.

import { boxEv, type BoxEv } from "@/lib/boxEv";
import { NotFound } from "@/lib/notFound";
import { marketPrice, type MarketPrice } from "@/lib/marketPrice";
import { commit, getDoc, listDocs } from "./firestore";

const HOUR = 3_600_000, OLD = 48 * HOUR, /** The job runs twice a day, six hours apart */ AGAIN = 5 * HOUR;

/** `none`: why there is no answer, which is an answer too */
type Told<T> = { is: T } | { none: string };
interface Box { price?: Told<MarketPrice>; ev?: Told<BoxEv> }
export interface ScrySet { code: string; name: string; set_type: string; released_at?: string; card_count: number; digital: boolean; parent_set_code?: string; icon_svg_uri?: string }

const memory = new Map<string, { until: number; got: Promise<{ at: number; is: unknown } | null> }>();
/** What was kept under a name. Asked for once in ten minutes. */
function kept<T>(name: string): Promise<{ at: number; is: T } | null> {
  const had = memory.get(name);
  if (had && had.until > Date.now()) return had.got as Promise<{ at: number; is: T } | null>;
  const got = getDoc<{ at: number; json: string }>(`ready/${name}`).then(d => (d && Date.now() - d.data.at < OLD ? { at: d.data.at, is: JSON.parse(d.data.json) as unknown } : null)).catch(() => null);
  memory.set(name, { until: Date.now() + 10 * 60_000, got });
  return got as Promise<{ at: number; is: T } | null>;
}
async function keep(name: string, is: unknown) {
  const at = Date.now();
  await commit([{ set: `ready/${name}`, data: { at, json: JSON.stringify(is) } }]);
  memory.set(name, { until: at + 10 * 60_000, got: Promise.resolve({ at, is }) });
}

const boxKey = (set: string, type: string) => `${set}|${type}`;
const tell = <T,>(t: Told<T>): T => { if ("none" in t) throw new NotFound(t.none); return t.is; };

export async function readyPrice(set: string, type: string): Promise<MarketPrice> {
  const had = (await kept<Record<string, Box>>("boxes"))?.is[boxKey(set, type)]?.price;
  return had ? tell(had) : marketPrice(set, type);
}
export async function readyEv(set: string, type: string): Promise<BoxEv> {
  const had = (await kept<Record<string, Box>>("boxes"))?.is[boxKey(set, type)]?.ev;
  return had ? tell(had) : boxEv(set, type);
}

async function askSets(): Promise<ScrySet[]> {
  const res = await fetch("https://api.scryfall.com/sets", { headers: { "User-Agent": "MTG-Collection-Tracker/1.0", Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Scryfall returned ${res.status}`);
  return ((await res.json()) as { data: ScrySet[] }).data.map(({ code, name, set_type, released_at, card_count, digital, parent_set_code, icon_svg_uri }) => ({ code, name, set_type, released_at, card_count, digital, parent_set_code, icon_svg_uri }));
}
let asked: { at: number; sets: Promise<ScrySet[]> } | null = null;
/** Every set Scryfall lists, with what the site uses of it */
export async function allSets(): Promise<ScrySet[]> {
  const had = await kept<ScrySet[]>("sets");
  if (had) return had.is;
  if (!asked || Date.now() - asked.at > 12 * HOUR) { const mine = asked = { at: Date.now(), sets: askSets() }; mine.sets.catch(() => { if (asked === mine) asked = null; }); }
  return asked.sets;
}

/** Work the answers out again, unless that was done in the last few hours. One box at a time, so the site can go on answering. */
export async function makeReady(): Promise<boolean> {
  const [boxes, sets] = await Promise.all([getDoc<{ at: number; json: string }>("ready/boxes"), getDoc<{ at: number }>("ready/sets")]), due = (d: { data: { at: number } } | null) => !d || Date.now() - d.data.at > AGAIN;
  let any = false;
  if (due(sets)) { await keep("sets", await askSets()); any = true; }
  if (due(boxes)) {
    const was = boxes ? JSON.parse(boxes.data.json) as Record<string, Box> : {}, now: Record<string, Box> = {};
    // A lookup that failed leaves the last answer; "there is none" is an answer
    const ask = async <T,>(run: () => Promise<T>, last?: Told<T>): Promise<Told<T> | undefined> => { try { return { is: await run() }; } catch (e) { return e instanceof NotFound ? { none: e.message } : last; } };
    for (const { data } of await listDocs<{ setCode?: string; type?: string }>("playBoxes")) {
      const set = (data.setCode ?? "").split(",")[0].trim().toUpperCase(), type = (data.type ?? "").slice(0, 40), key = boxKey(set, type);
      if (!/^[A-Z0-9]{2,6}$/.test(set) || !type || now[key]) continue;
      now[key] = { price: await ask(() => marketPrice(set, type), was[key]?.price), ev: await ask(() => boxEv(set, type), was[key]?.ev) };
    }
    await keep("boxes", now); any = true;
  }
  return any;
}
