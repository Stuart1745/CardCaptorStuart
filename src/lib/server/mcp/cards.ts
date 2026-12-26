// MCP tools for cards: Scryfall search, and reading the owner's collection (collection.ts has the ones that change it).
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { cardKey } from "@/lib/deckText";
import { CATEGORY_INFO, GAME_CHANGERS, GAME_CHANGERS_BY_CATEGORY, GAME_CHANGERS_UPDATED, isGameChanger, type GameChangerCategory } from "@/lib/gameChangers";
import { CONDITION_LABEL, isList, type CollectionCard } from "@/lib/collection";
import { listDocs } from "../firestore";
import { READ, day, money, plural, scryfallPrintings, scryfallSearch, text, type Caller, type ScryCard } from "./shared";

type Owned = CollectionCard & { binder: string; kind: string };
const KEEP_MS = 60_000;
const kept = new Map<string, { at: number; value: Promise<{ cards: Owned[]; importedAt?: string }> }>();

/** The whole collection, kept for a minute so a run of questions reads it once. */
function collection(uid: string) {
  const hit = kept.get(uid);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.value;
  const value = listDocs<{ binder: string; kind: string; cards?: string; importedAt?: string }>(`users/${uid}/collection`).then(docs => ({
    cards: docs.flatMap(d => (JSON.parse(d.data.cards ?? "[]") as CollectionCard[]).map(c => ({ ...c, binder: d.data.binder, kind: d.data.kind }))),
    importedAt: docs.map(d => d.data.importedAt ?? "").sort().at(-1) || undefined,
  }));
  kept.set(uid, { at: Date.now(), value });
  value.catch(() => kept.delete(uid));
  return value;
}

/** Read it afresh next time: it was just changed */
export const forgetCollection = (uid: string) => { kept.delete(uid); };

/** Card name -> the copies owned */
async function ownedByName(uid: string) {
  const byName = new Map<string, Owned[]>();
  // Cards on a list are wanted, not owned
  for (const c of (await collection(uid)).cards.filter(c => !isList(c))) byName.set(cardKey(c.n), [...(byName.get(cardKey(c.n)) ?? []), c]);
  return byName;
}
const copies = (list: Owned[] = []) => list.reduce((n, c) => n + c.q, 0);
/** "3 owned (2 in Rares, 1 in Sephiroth)" */
function where(list: Owned[]) {
  const byBinder = new Map<string, number>();
  for (const c of list) byBinder.set(c.binder, (byBinder.get(c.binder) ?? 0) + c.q);
  return `${copies(list)} owned (${[...byBinder].map(([b, n]) => `${n} in ${b}`).join(", ")})`;
}

const RARITY: Record<string, string> = { C: "common", U: "uncommon", R: "rare", M: "mythic", S: "special", B: "bonus" };
const priceOf = (p: ScryCard["prices"], finish?: string) => {
  const v = finish === "etched" ? p?.usd_etched ?? p?.usd_foil : finish === "foil" ? p?.usd_foil ?? p?.usd_etched : p?.usd ?? p?.usd_foil ?? p?.usd_etched;
  return v ? parseFloat(v) : null;
};

function describe(c: ScryCard, owned?: Owned[]) {
  const faces = c.card_faces?.length && !c.oracle_text ? c.card_faces : [c];
  const price = priceOf(c.prices);
  const stats = (f: { power?: string; toughness?: string }) => (f.power ? ` ${f.power}/${f.toughness}` : "");
  return [
    `**${c.name}** ${faces.map(f => f.mana_cost).filter(Boolean).join(" // ")} · ${c.set.toUpperCase()} ${c.collector_number}${price !== null ? ` · ${money(price)}` : ""}${isGameChanger(c.name) ? " · Game Changer" : ""}${owned?.length ? ` · ${where(owned)}` : ""}`,
    ...faces.map(f => `${f.type_line ?? c.type_line}${stats(f)}: ${(f.oracle_text ?? "").replace(/\n/g, " / ")}`),
  ].join("\n");
}

/** Scryfall pages (175 cards each) read while looking for owned cards */
const OWNED_PAGES = 8;

export function registerCardTools(server: McpServer, { uid }: Caller) {
  server.registerTool("search_cards", {
    title: "Search cards",
    description: `Search every Magic card with Scryfall's search syntax. Returns each card's cost, type, rules text and price, and how many copies the owner has.

Examples: "id<=wb t:creature otag:sacrifice-outlet mv<=3", "o:proliferate legal:commander usd<2", "!\\"Sol Ring\\"".
Useful keys: id<= (color identity), t: (type), o: (rules text), mv (mana value), otag: (job: removal, ramp, draw, sweeper, tutor, recursion...), legal:commander, -is:gamechanger, set:, usd<.
Set owned_only to find cards for a deck from what is already in the collection.`,
    inputSchema: z.strictObject({
      query: z.string().min(1).max(500).describe("Scryfall search query"),
      owned_only: z.boolean().default(false).describe("Only cards in the owner's collection"),
      order: z.enum(["edhrec", "name", "cmc", "usd", "released", "rarity", "color"]).default("edhrec").describe("edhrec = most played in Commander first"),
      limit: z.number().int().min(1).max(50).default(15),
      offset: z.number().int().min(0).max(1000).default(0).describe("Matches to skip, for the next page"),
    }),
    annotations: READ,
  }, async ({ query, owned_only, order, limit, offset }) => {
    const owned = await ownedByName(uid);
    const hits: ScryCard[] = [];
    let total = 0, more = true, page = 1;
    if (!owned_only) page = Math.floor(offset / 175) + 1;
    const skip = owned_only ? offset : offset % 175;
    for (let n = 0; more && hits.length < skip + limit && n < (owned_only ? OWNED_PAGES : 2); n++, page++) {
      if (n) await new Promise(r => setTimeout(r, 120));
      const r = await scryfallSearch(query, order, page);
      total = r.total; more = r.more;
      hits.push(...(owned_only ? r.cards.filter(c => owned.has(cardKey(c.name))) : r.cards));
    }
    const shown = hits.slice(skip, skip + limit);
    if (!shown.length) return text(total ? `${plural(total, "card")} match "${query}", but none ${offset ? "past that offset" : `is in the collection${more ? ` (checked the first ${OWNED_PAGES * 175})` : ""}`}.` : `No cards match "${query}".`);
    const another = hits.length > skip + limit || more;
    return text(
      owned_only ? `${plural(total, "card")} match; showing ones in the collection.` : `${plural(total, "card")} match.`, "",
      shown.map(c => describe(c, owned.get(cardKey(c.name)))).join("\n\n"),
      another && `\nMore: call again with offset=${offset + shown.length}.`,
    );
  });

  server.registerTool("check_collection", {
    title: "Check what's owned",
    description: "Check a list of card names against the owner's collection: which are owned, how many copies, and which binder or deck they are in, and which would have to be bought. Use before suggesting purchases.",
    inputSchema: z.strictObject({ names: z.array(z.string().min(1).max(200)).min(1).max(150).describe("Exact card names") }),
    annotations: { ...READ, openWorldHint: false },
  }, async ({ names }) => {
    const owned = await ownedByName(uid);
    const have = names.filter(n => owned.has(cardKey(n))), need = names.filter(n => !owned.has(cardKey(n)));
    return text(
      `Owned: ${have.length} of ${names.length}.`, "",
      ...have.map(n => `- ${n}: ${where(owned.get(cardKey(n))!)}`),
      need.length > 0 && `\nNot in the collection: ${need.join("; ")}`,
    );
  });

  server.registerTool("search_collection", {
    title: "Search the collection",
    description: "List printings in the owner's collection by name, set, binder, rarity or finish, with what was paid and today's price. To search by color, type or rules text, use search_cards with owned_only instead.",
    inputSchema: z.strictObject({
      name: z.string().max(200).optional().describe("Part of the card name"),
      set: z.string().max(60).optional().describe("Set code (FDN) or part of the set name"),
      binder: z.string().max(100).optional().describe("Part of the binder or deck name, as in collection_summary"),
      rarity: z.enum(["common", "uncommon", "rare", "mythic", "special", "bonus"]).optional(),
      finish: z.enum(["normal", "foil", "etched"]).optional(),
      sort: z.enum(["name", "paid", "quantity", "added"]).default("name").describe("paid, quantity and added put the highest or newest first"),
      limit: z.number().int().min(1).max(75).default(30),
      offset: z.number().int().min(0).default(0),
    }),
    annotations: READ,
  }, async a => {
    const has = (s: string, part?: string) => !part || s.toLowerCase().includes(part.trim().toLowerCase());
    const found = (await collection(uid)).cards.filter(c => has(c.n, a.name) && has(c.binder, a.binder)
      && (!a.set || c.s === a.set.trim().toLowerCase() || (a.set.trim().length > 3 && has(c.sn, a.set)))
      && (!a.rarity || RARITY[c.r] === a.rarity) && (!a.finish || (c.f ?? "normal") === a.finish));
    if (!found.length) return text("Nothing in the collection matches. Try fewer filters; collection_summary lists the binders.");
    found.sort((x, y) => (a.sort === "paid" ? (y.p ?? 0) - (x.p ?? 0) : a.sort === "quantity" ? y.q - x.q : a.sort === "added" ? y.a.localeCompare(x.a) : 0) || x.n.localeCompare(y.n));
    const shown = found.slice(a.offset, a.offset + a.limit);
    const now = await scryfallPrintings([...new Set(shown.map(c => c.id))]).catch(() => new Map<string, ScryCard>());
    return text(
      `${plural(copies(found), "card")} (${plural(found.length, "printing")}) match, ${money(found.reduce((n, c) => n + (c.p ?? 0) * c.q, 0))} paid.`, "",
      ...shown.map(c => {
        const price = priceOf(now.get(c.id)?.prices, c.f);
        return `- ${c.q} ${c.n} (${c.s.toUpperCase()}) ${c.cn}${c.f ? ` ${c.f}` : ""} · ${RARITY[c.r] ?? c.r} · ${c.binder}${c.p !== undefined ? ` · paid ${money(c.p)}` : ""}${price !== null ? ` · now ${money(price)}` : ""}${c.c ? ` · ${CONDITION_LABEL[c.c] ?? c.c}` : ""}`;
      }),
      a.offset + shown.length < found.length && `\nMore: call again with offset=${a.offset + shown.length}.`,
    );
  });

  server.registerTool("collection_summary", {
    title: "Collection summary",
    description: "The owner's collection at a glance: every binder and deck in it with its card count and what was paid.",
    inputSchema: z.strictObject({}),
    annotations: { ...READ, openWorldHint: false },
  }, async () => {
    const { cards, importedAt } = await collection(uid);
    if (!cards.length) return text("The collection is empty.");
    const byBinder = new Map<string, Owned[]>(), owned = cards.filter(c => !isList(c));
    for (const c of cards) byBinder.set(`${c.binder} (${c.kind})`, [...(byBinder.get(`${c.binder} (${c.kind})`) ?? []), c]);
    const paid = (l: Owned[]) => money(l.reduce((n, c) => n + (c.p ?? 0) * c.q, 0));
    return text(
      `${plural(copies(owned), "card")}, ${plural(owned.length, "printing")}, ${paid(owned)} paid.${owned.length < cards.length ? " Lists hold cards that are wanted, not owned, and aren't counted in that." : ""}${importedAt ? ` Last ManaBox import: ${day(importedAt)}.` : ""}`, "",
      ...[...byBinder].sort(([a], [b]) => a.localeCompare(b)).map(([b, l]) => `- ${b}: ${plural(copies(l), "card")}, ${paid(l)} paid`),
    );
  });

  server.registerTool("list_game_changers", {
    title: "List Game Changers",
    description: `Wizards' current Commander Game Changers list (${GAME_CHANGERS_UPDATED}) by category. Newer than most models' knowledge, so use this rather than memory.`,
    inputSchema: z.strictObject({}),
    annotations: { ...READ, openWorldHint: false },
  }, async () => text(
    `${GAME_CHANGERS.length} Game Changers, updated ${GAME_CHANGERS_UPDATED}.`,
    ...(Object.keys(GAME_CHANGERS_BY_CATEGORY) as GameChangerCategory[]).map(c => `\n**${c}** (${GAME_CHANGERS_BY_CATEGORY[c].length}): ${CATEGORY_INFO[c]}\n${GAME_CHANGERS_BY_CATEGORY[c].join("; ")}`),
  ));
}
