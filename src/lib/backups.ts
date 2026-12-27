// Backups of the collection: which to keep, and how one differs from now. The server makes them
// (lib/server/backups.ts); the Collection page lists and restores them (components/collection/Backups.tsx).
import { countOf, rowKey, type CollectionCard, type FileBinder } from "@/lib/collection";

export interface Backup {
  /** "2026-12-27", or "2026-12-27-153012" for one made in the middle of a day */
  id: string;
  /** When it was made (ISO) */
  at: string;
  cards: number;
  binders: number;
  /** "day": the daily one. "asked": Back up now. "before": what was there when an earlier one was put back. */
  why: "day" | "asked" | "before";
}

/** How a binder in a backup differs from now. `then` or `now` is null when it wasn't there. */
export interface BinderDiff { id: string; name: string; then: number | null; now: number | null; /** Copies that putting it back brings back, and takes away */ back: number; away: number; renamed?: string }

const DAYS = 14, WEEKS = 8, MONTHS = 24;
/** Which backups to keep: all of the last two weeks, then the last of each week for two months, then of each month for two years. */
export function toKeep(ids: string[], today: string): Set<string> {
  const keep = new Set<string>(), seen = new Set<string>(), age = (id: string) => Math.round((Date.parse(today) - Date.parse(id.slice(0, 10))) / 86_400_000);
  for (const id of [...ids].sort().reverse()) {
    const days = age(id), week = `w${Math.floor(Date.parse(id.slice(0, 10)) / (7 * 86_400_000))}`, month = `m${id.slice(0, 7)}`;
    if (days < DAYS) { keep.add(id); continue; }
    for (const [slot, open] of [[week, days < WEEKS * 7], [month, days < MONTHS * 31]] as const) if (open && !seen.has(slot)) { seen.add(slot); keep.add(id); }
  }
  // Never without one
  const newest = [...ids].sort().at(-1);
  if (newest) keep.add(newest);
  return keep;
}

const tally = (cards: CollectionCard[]) => { const m = new Map<string, number>(); for (const c of cards) m.set(rowKey(c), (m.get(rowKey(c)) ?? 0) + c.q); return m; };
const less = (a: Map<string, number>, b: Map<string, number>) => [...a].reduce((n, [k, q]) => n + Math.max(0, q - (b.get(k) ?? 0)), 0);

/** The binders that are different now, those that differ most first. */
export function compare(then: FileBinder[], now: FileBinder[]): BinderDiff[] {
  const a = new Map(then.map(b => [b.id, b])), b = new Map(now.map(x => [x.id, x]));
  return [...new Set([...a.keys(), ...b.keys()])].flatMap((id): BinderDiff[] => {
    const was = a.get(id), is = b.get(id), x = tally(was?.cards ?? []), y = tally(is?.cards ?? []), back = less(x, y), away = less(y, x);
    const renamed = was && is && was.binder !== is.binder ? is.binder : undefined;
    if (was && is && !back && !away && !renamed && was.kind === is.kind) return [];
    return [{ id, name: (was ?? is)!.binder, then: was ? countOf(was.cards) : null, now: is ? countOf(is.cards) : null, back, away, ...(renamed ? { renamed } : {}) }];
  }).sort((p, q) => q.back + q.away - p.back - p.away || p.name.localeCompare(q.name));
}
