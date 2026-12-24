// The card collection. Stored in users/{uid}/collection as one document per binder or deck, with
// the cards as a JSON string in `cards` (one Firestore index entry per doc, and the whole
// collection loads in a few dozen reads).
// The site is in charge of it: once anything has been changed here, a ManaBox import only adds cards
// that aren't here yet. Every change is one of the operations below, applied on the server
// (lib/server/collection.ts), all or nothing.

/** A printing in a binder, with its finish, condition and what was paid. */
export interface CollectionCard {
  /** Name */
  n: string;
  /** Set code (lower case) */
  s: string;
  /** Set name */
  sn: string;
  /** Collector number */
  cn: string;
  /** Rarity: C U R M S B */
  r: string;
  /** Quantity */
  q: number;
  /** Scryfall ID of the printing */
  id: string;
  /** Finish when not normal: "foil" or "etched" */
  f?: "foil" | "etched";
  /** Purchase price per copy, USD */
  p?: number;
  /** Condition when not near mint (excellent, good, light_played...) */
  c?: string;
  /** Language when not English, as ManaBox writes it: es, fr, de, it, pt, ja, ko, ru, zhs, zht */
  l?: string;
  /** Date added, YYYY-MM-DD */
  a: string;
  misprint?: boolean; altered?: boolean; signed?: boolean; proxy?: boolean;
}

export interface CollectionBinder {
  id: string;
  binder: string;
  /** ManaBox binder type: binder, deck, or list (cards wanted, not owned) */
  kind: string;
  cards: CollectionCard[];
  importedAt?: string;
  /** Goes up by one with every change, so an undo can tell whether anything changed since */
  rev: number;
  /** Changed on the site since it last came from ManaBox */
  edited?: boolean;
}

/** A binder as a ManaBox file holds it */
export type FileBinder = Pick<CollectionBinder, "id" | "binder" | "kind" | "cards">;

const RARITY: Record<string, string> = { common: "C", uncommon: "U", rare: "R", mythic: "M", special: "S", bonus: "B" };

export const binderSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "unnamed";

export const MANABOX_COLUMNS = ["Binder Name", "Name", "Set code", "Collector number", "Foil", "Quantity", "Scryfall ID"];

/** Group ManaBox CSV rows (as parsed with header: true) into binders. */
export function binderFromManaBox(rows: Record<string, string>[]): FileBinder[] {
  const byName = new Map<string, { kind: string; cards: CollectionCard[] }>();
  for (const r of rows) {
    if (!r["Name"] || !r["Scryfall ID"]) continue;
    const name = (r["Binder Name"] ?? "").trim() || "Unsorted";
    const b = byName.get(name) ?? { kind: r["Binder Type"] || "binder", cards: [] };
    byName.set(name, b);
    const price = r["Purchase price"] ? parseFloat(r["Purchase price"]) : NaN;
    const card: CollectionCard = {
      n: r["Name"], s: (r["Set code"] ?? "").toLowerCase(), sn: r["Set name"] ?? "", cn: r["Collector number"] ?? "",
      r: RARITY[r["Rarity"]] ?? (r["Rarity"] ?? "").slice(0, 1).toUpperCase(), q: parseInt(r["Quantity"], 10) || 1,
      id: r["Scryfall ID"], a: (r["Added"] ?? "").slice(0, 10),
    };
    if (r["Foil"] === "foil" || r["Foil"] === "etched") card.f = r["Foil"];
    if (!Number.isNaN(price)) card.p = price;
    if (r["Condition"] && r["Condition"] !== "near_mint") card.c = r["Condition"];
    if (r["Language"] && r["Language"] !== "en") card.l = r["Language"].slice(0, 10);
    if (r["Misprint"] === "true") card.misprint = true;
    if (r["Altered"] === "true") card.altered = true;
    if (r["Signed"] === "true") card.signed = true;
    if (r["Proxy"] === "true") card.proxy = true;
    b.cards.push(card);
  }
  const used = new Set<string>();
  return [...byName].map(([binder, b]) => {
    let id = binderSlug(binder);
    for (let i = 2; used.has(id); i++) id = `${binderSlug(binder)}-${i}`;
    used.add(id);
    return { id, binder, kind: b.kind, cards: b.cards };
  });
}

export const CONDITION_LABEL: Record<string, string> = {
  near_mint: "Near mint", mint: "Mint", excellent: "Excellent", good: "Good", light_played: "Lightly played", played: "Played", poor: "Poor",
};
export const CONDITIONS = ["near_mint", "mint", "excellent", "good", "light_played", "played", "poor"] as const;

// --- Changes ---

/** Copies of one row of a binder: which binder, which row, how many. */
export interface CardPick { from: string; key: string; q: number }

export type CollectionOp =
  | { op: "create"; id: string; name: string; kind?: "binder" | "deck" | "list" }
  | { op: "rename"; id: string; name: string }
  /** Delete a binder: its cards go to `moveTo`, or are deleted with it when that is null */
  | { op: "delete"; id: string; moveTo: string | null }
  | { op: "add"; to: string; cards: CollectionCard[] }
  | { op: "move"; picks: CardPick[]; to: string }
  | { op: "remove"; picks: CardPick[] }
  /** Change copies of a row: finish, condition, price paid, or the printing itself */
  | { op: "edit"; pick: CardPick; card: CollectionCard }
  /** Change the same things about many cards */
  | { op: "change"; picks: CardPick[]; set: CardChange }
  /** Make the collection match a ManaBox file. Offered only while nothing has been changed on the site. */
  | { op: "replaceAll"; binders: FileBinder[] }
  /** Undo: put binders back as they were, if nothing has changed them since (`rev`; null = it doesn't exist now) */
  | { op: "restore"; binders: { id: string; rev: number | null; was: FileBinder | null }[] };

/** What to change about cards: left out stays as it is, null goes back to normal (not foil, near mint, English, no price) */
export interface CardChange { f?: "foil" | "etched" | null; c?: string | null; l?: string | null; p?: number | null; misprint?: boolean; altered?: boolean; signed?: boolean; proxy?: boolean }

/** A list holds cards that are wanted. Everything else is owned. */
export const isList = (b: { kind: string }) => b.kind === "list";

/** Something wrong with the change itself, worded for the person making it. */
export class CollectionError extends Error {}

/** What makes two copies the same row: printing, finish, condition, price paid, date and marks. */
export const rowKey = (c: CollectionCard) =>
  [c.id, c.f ?? "", c.c ?? "", c.p ?? "", c.a, c.misprint ? "m" : "", c.altered ? "a" : "", c.signed ? "s" : "", c.proxy ? "p" : "", c.l ?? ""].join("|");

export const countOf = (cards: { q: number }[]) => cards.reduce((n, c) => n + c.q, 0);
export const paidOf = (cards: CollectionCard[]) => Math.round(cards.reduce((n, c) => n + (c.p ?? 0) * c.q, 0) * 100) / 100;

/** Cards put into a pile: identical rows become one. */
export function addTo(cards: CollectionCard[], more: CollectionCard[]): CollectionCard[] {
  const rows = new Map<string, CollectionCard>();
  for (const c of [...cards, ...more]) {
    const have = rows.get(rowKey(c));
    rows.set(rowKey(c), have ? { ...have, q: have.q + c.q } : c);
  }
  return [...rows.values()];
}

/** Take copies out of a pile. Refuses to take more than are there, so nothing is ever made up. */
function takeFrom(b: FileBinder, picks: CardPick[]): { left: CollectionCard[]; taken: CollectionCard[] } {
  const rows = new Map(addTo(b.cards, []).map(c => [rowKey(c), c]));
  const taken: CollectionCard[] = [];
  for (const p of picks) {
    const row = rows.get(p.key);
    if (!row || row.q < p.q) throw new CollectionError(`${row ? `${row.n}: only ${row.q} left` : "A card is no longer"} in ${b.binder}. Nothing was changed; reload to see it as it is now.`);
    taken.push({ ...row, q: p.q });
    if (row.q === p.q) rows.delete(p.key); else rows.set(p.key, { ...row, q: row.q - p.q });
  }
  return { left: [...rows.values()], taken };
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The collection after some changes. Throws, changing nothing, if any of them can't be done. */
export function applyOps(before: CollectionBinder[], ops: CollectionOp[]): Map<string, CollectionBinder> {
  const now = new Map(before.map(b => [b.id, b]));
  const get = (id: string) => { const b = now.get(id); if (!b) throw new CollectionError("That binder isn't here anymore. Reload to see your binders."); return b; };
  const set = (b: CollectionBinder) => now.set(b.id, b);
  const free = (name: string, except?: string) => {
    if (!name.trim()) throw new CollectionError("Give the binder a name.");
    if ([...now.values()].some(b => b.id !== except && sameName(b.binder, name))) throw new CollectionError(`You already have a binder called "${name.trim()}".`);
  };
  /** Take copies from any number of binders */
  const take = (picks: CardPick[]) => [...new Set(picks.map(p => p.from))].flatMap(id => {
    const b = get(id), { left, taken } = takeFrom(b, picks.filter(p => p.from === id));
    set({ ...b, cards: left });
    return taken;
  });
  for (const o of ops) {
    if (o.op === "create") {
      free(o.name);
      if (now.has(o.id)) throw new CollectionError("That binder already exists.");
      set({ id: o.id, binder: o.name.trim(), kind: o.kind ?? "binder", cards: [], rev: 0 });
    } else if (o.op === "rename") {
      free(o.name, o.id);
      set({ ...get(o.id), binder: o.name.trim() });
    } else if (o.op === "delete") {
      if (!o.moveTo && !now.has(o.id)) continue; // already gone, as wanted
      const b = get(o.id);
      if (o.moveTo === o.id) throw new CollectionError("Pick a different binder for its cards.");
      if (o.moveTo) { const to = get(o.moveTo); set({ ...to, cards: addTo(to.cards, b.cards) }); }
      now.delete(o.id);
    } else if (o.op === "add") {
      const to = get(o.to);
      set({ ...to, cards: addTo(to.cards, o.cards) });
    } else if (o.op === "move") {
      get(o.to);
      const taken = take(o.picks), to = get(o.to);
      set({ ...to, cards: addTo(to.cards, taken) });
    } else if (o.op === "remove") {
      take(o.picks);
    } else if (o.op === "edit") {
      take([o.pick]);
      const b = get(o.pick.from);
      set({ ...b, cards: addTo(b.cards, [o.card]) });
    } else if (o.op === "change") {
      for (const id of new Set(o.picks.map(p => p.from))) {
        const b = get(id), { left, taken } = takeFrom(b, o.picks.filter(p => p.from === id));
        set({ ...b, cards: addTo(left, taken.map(c => Object.fromEntries(Object.entries({ ...c, ...o.set }).filter(([, v]) => v !== null && v !== false && v !== undefined)) as unknown as CollectionCard)) });
      }
    } else if (o.op === "replaceAll") {
      const old = new Map(now);
      now.clear();
      for (const b of o.binders) set({ ...b, rev: old.get(b.id)?.rev ?? 0 });
    } else {
      for (const r of o.binders) {
        if (!r.was && !now.has(r.id)) continue;
        if ((now.get(r.id)?.rev ?? null) !== r.rev) throw new CollectionError("Something changed since then, so it can't be undone.");
        if (r.was) set({ ...r.was, rev: r.rev ?? 0 }); else now.delete(r.id);
      }
    }
  }
  return now;
}

/** Whether nothing has been changed on the site since the last ManaBox import, so a file can replace it all. */
export const untouched = (binders: CollectionBinder[]) => binders.every(b => !b.edited);

/** The changes that put a file's cards in binders of the same name, making the ones that are missing. */
export function addFileOps(have: CollectionBinder[], file: FileBinder[]): CollectionOp[] {
  const ids = new Set(have.map(b => b.id));
  return file.flatMap((f): CollectionOp[] => {
    const same = have.find(b => sameName(b.binder, f.binder));
    if (same) return [{ op: "add", to: same.id, cards: f.cards }];
    const id = newBinderId(f.binder, ids);
    ids.add(id);
    return [{ op: "create", id, name: f.binder, ...(f.kind === "deck" || f.kind === "list" ? { kind: f.kind } : {}) }, { op: "add", to: id, cards: f.cards }];
  });
}

/** An ID for a new binder: readable, and not taken. */
export function newBinderId(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let id = binderSlug(name);
  for (let i = 2; used.has(id); i++) id = `${binderSlug(name)}-${i}`;
  return id;
}

/**
 * What a ManaBox file has that the collection doesn't, by printing and finish across every binder,
 * so cards moved here since don't count as new. Rows that match exactly are taken as already here
 * first, then the oldest, which leaves the most recently added copies as the new ones.
 */
export function newInFile(have: Pick<CollectionBinder, "cards" | "kind">[], file: FileBinder[]): FileBinder[] {
  // A card on a list isn't owned, so lists are only compared with lists
  const kindOf = (list: boolean, c: CollectionCard) => `${list ? "wanted " : ""}${c.id}|${c.f ?? ""}`;
  const owned = new Map<string, number>(), exact = new Set<string>();
  for (const b of have) for (const c of b.cards) { const k = kindOf(isList(b), c); owned.set(k, (owned.get(k) ?? 0) + c.q); exact.add(rowKey(c)); }
  const rows = file.flatMap(b => b.cards.map(c => ({ b: b.id, c, k: kindOf(isList(b), c) })))
    .sort((x, y) => Number(exact.has(rowKey(y.c))) - Number(exact.has(rowKey(x.c))) || x.c.a.localeCompare(y.c.a));
  const fresh = new Map<string, CollectionCard[]>();
  for (const { b, c, k } of rows) {
    const here = Math.min(c.q, owned.get(k) ?? 0);
    owned.set(k, (owned.get(k) ?? 0) - here);
    if (c.q > here) fresh.set(b, [...(fresh.get(b) ?? []), { ...c, q: c.q - here }]);
  }
  return file.filter(b => fresh.has(b.id)).map(b => ({ ...b, cards: fresh.get(b.id)! }));
}

const LONG_RARITY = Object.fromEntries(Object.entries(RARITY).map(([long, short]) => [short, long]));

/** Rows for a CSV in ManaBox's own columns, so the collection can always leave again. */
export const toManaBoxRows = (binders: FileBinder[]): Record<string, string | number>[] => binders.flatMap(b => b.cards.map(c => ({
  "Binder Name": b.binder, "Binder Type": b.kind, "Name": c.n, "Set code": c.s.toUpperCase(), "Set name": c.sn, "Collector number": c.cn,
  "Foil": c.f ?? "normal", "Rarity": LONG_RARITY[c.r] ?? c.r, "Quantity": c.q, "Scryfall ID": c.id, "Purchase price": c.p ?? "",
  "Misprint": String(!!c.misprint), "Altered": String(!!c.altered), "Condition": c.c ?? "near_mint", "Language": c.l ?? "en",
  "Purchase price currency": c.p === undefined ? "" : "USD", "Signed": String(!!c.signed), "Proxy": String(!!c.proxy), "Added": c.a,
})));

/** Languages by ManaBox's code */
export const LANGUAGES: Record<string, string> = {
  en: "English", es: "Spanish", fr: "French", de: "German", it: "Italian", pt: "Portuguese", ja: "Japanese", ko: "Korean", ru: "Russian",
  zhs: "Chinese (Simplified)", zht: "Chinese (Traditional)", ph: "Phyrexian",
};

/** Cards as lines other tools read: "2 Sol Ring (C21) 263 *F*" */
export const toLines = (cards: Pick<CollectionCard, "q" | "n" | "s" | "cn" | "f">[]) =>
  cards.map(c => `${c.q} ${c.n} (${c.s.toUpperCase()}) ${c.cn}${c.f ? (c.f === "etched" ? " *E*" : " *F*") : ""}`).join("\n");
