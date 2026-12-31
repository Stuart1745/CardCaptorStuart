// MCP tools for what the owner keeps track of: the want list, value over time, deck records, opened
// boxes and events. Other people's names and addresses never go to an app: the game log and events are
// answered in decks, counts and dates.
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import type { BoxEv } from "@/lib/boxEv";
import { costOf, fromDoc, newestOpening, packsOf, worthOf, type OpeningDoc, type Pull } from "@/lib/boxResults";
import { BOX_COSTS } from "@/lib/boxTypes";
import { askName, cardKey } from "@/lib/cardName";
import { eventDay, eventTime, isOver, dollars, spotsLine } from "@/lib/events";
import { byDeck, deckName, newestFirst, percent, type Game } from "@/lib/games";
import { dayBefore, movers, ownedCards, priceKey, readHistory, startIndex, withTotals, worthOver, type GridDoc, type IndexDoc, type Mover } from "@/lib/priceHistory";
import { MAX_WANTS, atTarget, byCloseness, oracleOf, priced, printsOf, utcDay, whichSays, type Want } from "@/lib/wants";
import { readCollection } from "../collection";
import { listEvents } from "../events";
import { commit, listDocs, type Write } from "../firestore";
import { SITE } from "../oauth";
import { search } from "../wants";
import { OVERWRITE, READ, WRITE, deckSummaries, money, plural, scryfallPrintings, siteApi, text, type Caller } from "./shared";

const wantsOf = async (uid: string) => (await listDocs<Omit<Want, "id">>(`users/${uid}/wants`)).map(d => ({ ...d.data, id: d.id }) as Want);
const inFinish = (f?: string) => (f === "etched" ? " etched foil" : f ? ` ${f}` : "");
const wantLine = (w: Want) => [
  `- ${w.q > 1 ? `${w.q} ` : ""}**${w.n}**${w.only ? `, only ${w.only.sn} (${w.only.s.toUpperCase()}) ${w.only.cn}` : w.some?.length || w.not?.length ? `, ${whichSays(w)}` : ""}${w.f ? `, ${w.f} only` : ""}`,
  w.now ? `now ${money(w.now.usd)} (${w.now.s.toUpperCase()} ${w.now.cn}${inFinish(w.now.f)})` : "no price",
  w.target !== undefined && `waiting for ${money(w.target)}${atTarget(w) ? ", AT THAT PRICE" : ""}`,
  w.low && `lowest ${money(w.low.usd)} on ${w.low.on}`,
].filter(Boolean).join(" · ");
const LOCAL = { ...READ, openWorldHint: false };

export function registerTrackingTools(server: McpServer, { uid }: Caller) {
  server.registerTool("list_wants", {
    title: "Want list",
    description: "The cards the owner is looking to buy: today's cheapest price for each, the price they are waiting for, and whether their local store has it. Those at their price come first.",
    inputSchema: z.strictObject({}), annotations: LOCAL,
  }, async () => {
    const wants = await wantsOf(uid);
    if (!wants.length) return text("The want list is empty.");
    return text(`${plural(wants.length, "card")} wanted, ${wants.filter(atTarget).length} at their price. ${money(wants.reduce((n, w) => n + (w.now?.usd ?? 0) * w.q, 0))} for everything at today's cheapest.`, "", ...[...wants].sort(byCloseness).map(wantLine));
  });

  server.registerTool("collection_value", {
    title: "Collection value over time",
    description: "What the collection is worth, how that changed over some days, and the cards whose prices moved it most.",
    inputSchema: z.strictObject({ days: z.number().int().min(1).max(1100).default(30).describe("How far back to look"), movers: z.number().int().min(0).max(40).default(10).describe("How many cards that went up, and down, to list") }),
    annotations: LOCAL,
  }, async a => {
    const at = `users/${uid}/prices`, [docs, binders] = await Promise.all([listDocs<IndexDoc | GridDoc>(at), readCollection(uid)]);
    const index = docs.find(d => d.id === "index")?.data as IndexDoc | undefined, days = docs.find(d => d.id === "days")?.data as GridDoc | undefined, cards = ownedCards(binders);
    if (!index || !days || !cards.length) return text("No prices have been recorded yet. They start the day after the Value page is first opened.");
    const grids = docs.filter(d => d.id !== "index" && d.id !== "days").sort((x, y) => x.id.localeCompare(y.id)).map(d => d.data as GridDoc);
    const h = await readHistory(index, [...grids, days], new Set(cards.map(priceKey))), last = h.dates.at(-1)!, from = startIndex(h.dates, dayBefore(last, a.days)), since = h.dates[from];
    const all = withTotals(worthOver(cards, h, "grew", () => null), h.totals), same = worthOver(cards, h, "same", () => null, from), now = all.at(-1)!, then = all[from], moved = movers(cards, h, since);
    const change = (x: number, y: number) => `${y >= x ? "+" : "-"}${money(Math.abs(y - x))}${x ? ` (${y >= x ? "+" : "-"}${percent(Math.abs(y - x), x)})` : ""}`;
    const line = (m: Mover) => `- ${m.q > 1 ? `${m.q} ` : ""}${m.card.n} (${m.card.s.toUpperCase()}) ${m.card.cn}${inFinish(m.card.f)}: ${money(m.from)} -> ${money(m.to)}`;
    return text(
      `Worth ${money(now.worth)} on ${last}, at market prices. ${money(now.paid)} was paid for it, so ${change(now.paid, now.worth)}.`,
      `Since ${since}: ${change(then.worth, now.worth)}, new cards included. Prices alone, on cards that had one then: ${change(same[from].worth, same.at(-1)!.worth)}.`,
      a.movers > 0 && moved.up.length > 0 && `\nUp:\n${moved.up.slice(0, a.movers).map(line).join("\n")}`,
      a.movers > 0 && moved.down.length > 0 && `\nDown:\n${moved.down.slice(0, a.movers).map(line).join("\n")}`,
    );
  });

  server.registerTool("deck_records", {
    title: "Deck records",
    description: "Wins and games for each deck from the owner's game log, with the last games played. Compare a win rate with the even share: what it would be if everyone at the table were as likely to win. Players' names aren't included.",
    inputSchema: z.strictObject({ deck: z.string().max(100).optional().describe("Part of a deck's name"), recent: z.number().int().min(0).max(50).default(10).describe("How many of the last games to list") }),
    annotations: LOCAL,
  }, async a => {
    const [docs, decks] = await Promise.all([listDocs<Omit<Game, "id">>(`users/${uid}/games`), deckSummaries()]), games = newestFirst(docs.map(d => ({ ...d.data, id: d.id }) as Game));
    if (!games.length) return text("No games have been logged yet.");
    const has = (s: string) => s.toLowerCase().includes((a.deck ?? "").trim().toLowerCase()), named = (g: Game, i: number) => deckName(g.players[i], decks) || "a deck that wasn't noted";
    const tallies = byDeck(games, decks).filter(t => has(t.label)), shown = games.filter(g => !a.deck || g.players.some(p => has(deckName(p, decks)))).slice(0, a.recent);
    if (!tallies.length) return text(`No logged game has a deck like "${a.deck}".`);
    return text(
      `${plural(games.length, "game")} logged.`, "",
      ...tallies.map(t => `- ${t.label}: won ${t.wins} of ${t.games} (${percent(t.wins, t.games)}, even share ${percent(t.even, t.games)})${t.deckId ? ` · ${t.deckId}` : ""}`),
      shown.length > 0 && "\nLast games:",
      // Notes are left out: they are where names get written
      ...shown.map(g => `- ${g.on}: ${g.players.map((_, i) => named(g, i)).join(" vs ")}. ${g.winner === null ? "A draw" : `${named(g, g.winner)} won`}${g.turns ? ` on turn ${g.turns}` : ""}.`),
    );
  });

  server.registerTool("box_results", {
    title: "Opened box results",
    description: "For each play box the owner has recorded opening: what the packs cost, what the cards that came out are worth today, how that compares with an average pack, and the best cards.",
    inputSchema: z.strictObject({ box: z.string().max(100).optional().describe("Part of a box's name") }), annotations: READ,
  }, async a => {
    const [boxes, costs, docs] = await Promise.all([listDocs<{ name: string; type?: string; setCode?: string; total?: number }>("playBoxes", ["name", "type", "setCode", "total"]), listDocs<{ cost?: number }>(BOX_COSTS), listDocs<OpeningDoc>(`users/${uid}/openings`)]);
    const all = newestOpening(docs.map(d => fromDoc(d.id, d.data))), found = boxes.filter(b => all.some(o => o.boxId === b.id) && (!a.box || b.data.name.toLowerCase().includes(a.box.trim().toLowerCase())));
    if (!found.length) return text(all.length ? `No opened box is called "${a.box}".` : "No opened packs have been recorded yet.");
    const shown = found.slice(0, 12), of = (id: string) => all.filter(o => o.boxId === id), prices = await scryfallPrintings([...new Set(shown.flatMap(b => of(b.id).flatMap(o => o.cards.map(c => c.id))))]).catch(() => new Map() as Awaited<ReturnType<typeof scryfallPrintings>>);
    const now = (c: Pull) => { const p = prices.get(c.id)?.prices, v = c.f === "etched" ? p?.usd_etched ?? p?.usd_foil : c.f ? p?.usd_foil ?? p?.usd_etched : p?.usd; return v ? parseFloat(v) : null; };
    const lines = await Promise.all(shown.map(async b => {
      const o = of(b.id), w = worthOf(o, now), packs = packsOf(o), set = (b.data.setCode ?? "").split(",")[0].trim().toUpperCase();
      const { cost } = costOf(o, { total: b.data.total ?? 0, cost: Number(costs.find(c => c.id === b.id)?.data.cost) || undefined });
      const ev = set ? await siteApi<BoxEv>(`/api/box-ev?${new URLSearchParams({ set, type: b.data.type || "Play Booster Box" })}`).catch(() => null) : null;
      return [
        `**${b.data.name.trim()}**: ${plural(packs, "pack")}, last opened ${o[0].on}`,
        `- Cards worth ${money(w.worth)} today, counting those over $1 (${money(w.all)} with bulk)`,
        `- ${cost === null ? "What the packs cost isn't filled in" : `The packs cost ${money(cost)}`}${ev ? `; ${plural(packs, "average pack")} would hold ${money(ev.perPack * packs)}` : ""}`,
        w.best.length > 0 && `- Best: ${w.best.slice(0, 5).map(c => `${c.n}${inFinish(c.f)} ${money(c.now)}`).join(", ")}`,
      ].filter(Boolean).join("\n");
    }));
    return text(lines.join("\n\n"), found.length > shown.length && `\nAnd ${found.length - shown.length} more; name one to see it.`);
  });

  server.registerTool("list_events", {
    title: "List events",
    description: "The owner's upcoming play nights: when, what is played, how many are coming and how many have paid. Guests' names and the address aren't included.",
    inputSchema: z.strictObject({ past: z.boolean().default(false).describe("Also list events that are over") }), annotations: LOCAL,
  }, async a => {
    const events = (await listEvents({ isHost: true, guest: null })).filter(e => a.past || !isOver(e));
    if (!events.length) return text(a.past ? "There are no events." : "Nothing is coming up.");
    return text(...events.map(e => {
      const decks = e.people?.flatMap(p => (p.deck?.id ? [p.deck.name] : [])) ?? [], paid = e.people?.filter(p => p.payment === "paid").length ?? 0;
      return `- **${e.title}** (${e.kind}${e.box ? `, ${e.box.name}` : ""}): ${eventDay(e)}, ${eventTime(e)}. ${e.cancelled ? "CANCELLED" : spotsLine(e)}. ${e.price ? `${dollars(e.price)} a person, ${paid} paid` : "Free"}. ${decks.length ? `Decks picked: ${decks.join(", ")}. ` : ""}${SITE}/events/${e.id}`;
    }));
  });
}

const cardName = z.string().min(1).max(200).describe("Exact card name");

export function registerTrackingEdits(server: McpServer, { uid }: Caller) {
  server.registerTool("set_wants", {
    title: "Add or change wanted cards",
    description: "Put cards on the owner's want list, or change ones that are there: how many, and the price to wait for. The site checks prices daily and alerts the owner's phone when one is met. Any printing will do unless a set and collector number are given. Check what is owned first with check_collection.",
    inputSchema: z.strictObject({ cards: z.array(z.strictObject({
      name: cardName, set: z.string().regex(/^[A-Za-z0-9]{2,6}$/).optional().describe("Only this printing: its set code"), collector_number: z.string().regex(/^[A-Za-z0-9★†-]{1,12}$/).optional().describe("Only this printing: its number. Needed with set"),
      finish: z.enum(["normal", "foil"]).optional().describe("Leave out when either will do"), quantity: z.number().int().min(1).max(99).optional(),
      target_price: z.number().min(0.01).max(100_000).nullable().optional().describe("Alert at this price or less, in dollars. null waits for none"),
    })).min(1).max(40) }),
    annotations: WRITE,
  }, async ({ cards }) => {
    const half = cards.find(c => !c.set !== !c.collector_number);
    if (half) throw new Error(`Give both the set and the collector number for ${half.name}, or neither. Nothing was changed.`);
    const [have, ids] = await Promise.all([wantsOf(uid), lookUp(cards.map(c => (c.set ? { set: c.set.toLowerCase(), collector_number: c.collector_number! } : { name: c.name })))]);
    const wrong = cards.filter((c, i) => !ids[i] || cardKey(ids[i].name) !== cardKey(c.name));
    if (wrong.length) throw new Error(`Not found: ${wrong.map(c => `${c.name}${c.set ? ` (${c.set.toUpperCase()}) ${c.collector_number}` : ""}`).join("; ")}. Nothing was changed; check the names and numbers.`);
    const prints = await printsOf(ids.map(p => oracleOf(p!)), search), today = utcDay(), said: string[] = [], next = new Map<string, Want>();
    cards.forEach((c, i) => {
      const p = ids[i]!, o = oracleOf(p), list = [...have.filter(w => !next.has(w.id)), ...next.values()];
      const was = list.find(w => w.o === o && (c.set ? w.only?.id === p.id : !w.only && !w.some?.length)), target = c.target_price === undefined ? was?.target : c.target_price ?? undefined, f = c.finish ?? was?.f;
      // A new price or finish starts over: what was said about the old one no longer counts
      const { hit, low, ...kept } = was ?? { id: crypto.randomUUID(), a: today, n: p.name, o, img: p.id, q: 1, ...(c.set ? { only: { id: p.id, s: p.set, sn: p.set_name, cn: p.collector_number } } : {}) } as Want;
      const w = priced({ ...kept, q: c.quantity ?? kept.q, f, target, ...(f === was?.f ? { low, ...(target === was?.target ? { hit } : {}) } : {}) }, prints.get(o) ?? [], today).want;
      next.set(w.id, w); said.push(`${was ? "Changed" : "Added"}:\n${wantLine(w)}`);
    });
    const total = new Set([...have.map(w => w.id), ...next.keys()]).size;
    if (total > MAX_WANTS) throw new Error(`The want list holds ${MAX_WANTS} cards, and this would make ${total}. Nothing was changed.`);
    await commit([...next.values()].map(({ id, ...w }): Write => ({ set: `users/${uid}/wants/${id}`, data: JSON.parse(JSON.stringify(w)) as Record<string, unknown> })));
    return text(...said);
  });

  server.registerTool("remove_wants", {
    title: "Take cards off the want list",
    description: "Take cards off the owner's want list by name, every entry of each. Use when they bought them or no longer want them. It doesn't add them to the collection.",
    inputSchema: z.strictObject({ names: z.array(cardName).min(1).max(40) }), annotations: OVERWRITE,
  }, async ({ names }) => {
    const have = await wantsOf(uid), keys = new Set(names.map(cardKey)), gone = have.filter(w => keys.has(cardKey(w.n))), none = names.filter(n => !have.some(w => cardKey(w.n) === cardKey(n)));
    if (none.length) throw new Error(`Not on the want list: ${none.join("; ")}. Nothing was changed; list_wants shows what is there.`);
    await commit(gone.map((w): Write => ({ delete: `users/${uid}/wants/${w.id}` })));
    return text("Taken off the want list:", ...gone.map(wantLine));
  });
}

interface Found { id: string; name: string; oracle_id?: string; card_faces?: { oracle_id?: string }[]; set: string; set_name: string; collector_number: string }
/** Each card asked for, in the same order; undefined for one that isn't there */
async function lookUp(ask: ({ name: string } | { set: string; collector_number: string })[]): Promise<(Found | undefined)[]> {
  let res: Response | null = null;
  // It takes about two of these a second, and turns away the rest for a moment
  for (let tries = 0; tries < 3 && !res?.ok; tries++) {
    if (tries) await new Promise(r => setTimeout(r, 2500 * tries));
    res = await fetch("https://api.scryfall.com/cards/collection", {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(20_000), body: JSON.stringify({ identifiers: ask.map(a => ("name" in a ? { name: askName(a.name) } : a)) }),
      headers: { "User-Agent": "CardcaptorStuart/1.0 (+https://ccs.stuartrampy.me)", Accept: "application/json", "Content-Type": "application/json" },
    }).catch(() => null);
  }
  if (!res?.ok) throw new Error("Scryfall couldn't be reached to look the cards up. Nothing was changed; try again in a minute.");
  const { data } = await res.json() as { data: Found[] };
  return ask.map(a => data.find(c => ("name" in a ? cardKey(c.name) === cardKey(a.name) : c.set === a.set && c.collector_number.toLowerCase() === a.collector_number.toLowerCase())));
}
