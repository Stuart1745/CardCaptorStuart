// MCP tools for sealed play boxes and draft prep.
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import type { BoxEv } from "@/lib/boxEv";
import { BOX_COSTS, DRAFT_PACKS, SEALED_PACKS, isReusableBox, newBoxData, seatCost, type BoxCost } from "@/lib/boxTypes";
import type { MarketPrice } from "@/app/api/market-price/route";
import { notesForBox } from "../contentNotes";
import { commit, getDoc, listDocs } from "../firestore";
import { SITE } from "../oauth";
import { OVERWRITE, READ, WRITE, day, money, plural, siteApi, text, warningLabels, warningsText } from "./shared";

interface Box { id: string; name: string; type: string; format?: string; capacity?: string; remaining: number; total: number; cost?: number; marketPrice?: string; setCode?: string }
const FIELDS = ["name", "type", "format", "capacity", "remaining", "total", "marketPrice", "setCode"];
const firstSet = (b: Pick<Box, "setCode">) => (b.setCode ?? "").split(",")[0].trim().toUpperCase();
const toBox = (d: { id: string; data: Omit<Box, "id"> }): Box => ({ ...d.data, id: d.id, name: d.data.name.trim() });

// What was paid is kept apart from the public box (see BOX_COSTS); only these owner-only tools read it
const costOf = async (id: string) => Number((await getDoc<BoxCost>(`${BOX_COSTS}/${id}`))?.data.cost) || undefined;
const allCosts = async () => new Map((await listDocs<BoxCost>(BOX_COSTS)).map(d => [d.id, Number(d.data.cost) || undefined]));

async function findBox(idOrName: string): Promise<{ box: Box; updateTime: string }> {
  const wanted = idOrName.trim();
  const direct = /^[\w-]{1,80}$/.test(wanted) ? await getDoc<Omit<Box, "id">>(`playBoxes/${wanted}`) : null;
  if (direct) return { box: { ...toBox(direct), cost: await costOf(direct.id) }, updateTime: direct.updateTime };
  const named = (await listDocs<Omit<Box, "id">>("playBoxes", FIELDS)).filter(d => d.data.name.trim().toLowerCase() === wanted.toLowerCase());
  if (named.length === 1) return { box: { ...toBox(named[0]), cost: await costOf(named[0].id) }, updateTime: named[0].updateTime };
  throw new Error(named.length ? `${named.length} boxes are named "${wanted}". Use the ID: ${named.map(d => d.id).join(", ")}.` : `No play box "${wanted}". list_play_boxes shows every box and its ID.`);
}

const lookup = (kind: "box-ev" | "market-price", b: Box) => `/api/${kind}?${new URLSearchParams({ set: firstSet(b), type: b.type })}`;
const evOf = (b: Box) => (isReusableBox(b.type) || !firstSet(b) ? Promise.resolve(null) : siteApi<BoxEv>(lookup("box-ev", b)).catch(() => null));
const marketOf = (b: Box) => (firstSet(b) ? siteApi<MarketPrice>(lookup("market-price", b)).catch(() => null) : Promise.resolve(null));
const releaseDates = (codes: string[]) => siteApi<{ releases: Record<string, string> }>(`/api/sets?codes=${encodeURIComponent(codes.join(","))}`).then(r => r.releases).catch(() => ({} as Record<string, string>));

const evLine = (ev: BoxEv, total: number) =>
  `EV ${money(ev.perPack)} a pack, ${money(ev.perPack * DRAFT_PACKS)} for ${DRAFT_PACKS} (draft), ${money(ev.perPack * SEALED_PACKS)} for ${SEALED_PACKS} (sealed), ${money(ev.perPack * total)} for a full box`;

function draftSeat(b: Box, ev: BoxEv | null): string[] {
  const seat = seatCost(b, ev?.perPack);
  return seat ? [`  Draft cost per person $${seat.cost} (higher of paid ${money(seat.paid)} and EV ${money(seat.worth)}, to the nearest $5)`] : [];
}

const boxRef = z.string().min(1).max(100).describe("Box ID from list_play_boxes, or its exact name");
const dollars = z.number().min(0).max(100000);

interface Guide {
  archetypes: { name: string; colors: string[]; desc: string; tier?: string }[];
  mechanics: { name: string; desc: string }[];
  cardRatings: { name: string; winRate: number; gihGames: number; iwd?: number; ata?: number }[];
  packContents: { cardsPerPack: number; mythicsPerPack: number; slots: { label: string; perPack: number; chance: number }[] } | null;
  statsSource: { name: string; url: string; license: string; games: number } | null;
}

export function registerBoxTools(server: McpServer) {
  server.registerTool("list_play_boxes", {
    title: "List play boxes",
    description: "Every sealed box the owner has, newest set first: packs left, what it cost, today's TCGplayer price, and the expected value (EV) of a pack, a draft (3 packs), a sealed pool (6 packs) and a box, plus a draft cost per person (the higher of paid and EV) and the content warnings in its card art. EV counts cards worth $1 or more. Cubes, Jumpstart and Beginner boxes are replayed, not opened, so they have no EV.",
    inputSchema: z.strictObject({ with_values: z.boolean().default(true).describe("Include market price and EV; false is faster") }),
    annotations: READ,
  }, async ({ with_values }) => {
    const [docs, costs] = await Promise.all([listDocs<Omit<Box, "id">>("playBoxes", FIELDS), allCosts()]);
    const boxes = docs.map(d => ({ ...toBox(d), cost: costs.get(d.id) }));
    const dates = await releaseDates([...new Set(boxes.map(firstSet).filter(Boolean))]);
    boxes.sort((a, b) => (dates[firstSet(b)] ?? "").localeCompare(dates[firstSet(a)] ?? "") || a.name.localeCompare(b.name));
    const lines: string[] = [];
    // Two boxes at a time: an uncached EV reads a whole set file
    for (let i = 0; i < boxes.length; i += 2) {
      lines.push(...await Promise.all(boxes.slice(i, i + 2).map(async b => {
        const [ev, market] = with_values ? await Promise.all([evOf(b), marketOf(b)]) : [null, null];
        return [
          `**${b.name}** (${b.id}) · ${firstSet(b)} · ${b.type} · released ${day(dates[firstSet(b)] && `${dates[firstSet(b)]}T12:00:00Z`)}`,
          `  ${isReusableBox(b.type) ? `${plural(b.total, "pack")}, replayed` : `${b.remaining} of ${b.total} packs left`}${Number(b.cost) ? ` · cost ${money(Number(b.cost))}` : ""}${market ? ` · market ${money(market.marketPrice)}` : b.marketPrice ? ` · market $${b.marketPrice} (entered by hand)` : ""}`,
          ...(ev ? [`  ${evLine(ev, b.total)}`] : []),
          ...(with_values ? draftSeat(b, ev) : []),
          `  Content warnings: ${await notesForBox(b).then(warningLabels, () => "couldn't be loaded")}`,
        ].join("\n");
      })));
    }
    return text(`${plural(boxes.length, "play box", "play boxes")}.`, "", lines.join("\n"));
  });

  server.registerTool("get_play_box", {
    title: "Get a play box",
    description: "One sealed box in detail: content warnings (the cards whose art shows spiders, blood, guns and so on, by name), packs left, cost, today's price, expected value by rarity and the cards that add the most to it. For how to draft the set, use get_draft_guide.",
    inputSchema: z.strictObject({ box: boxRef }),
    annotations: READ,
  }, async ({ box: ref }) => {
    const { box: b } = await findBox(ref);
    const [ev, market, warnings] = await Promise.all([evOf(b), marketOf(b), warningsText(notesForBox(b), "box")]);
    return text(
      `# ${b.name} (${b.id})`, `${SITE}/play-box/${b.id}`,
      `${b.setCode} · ${b.type}${b.capacity ? ` · ${b.capacity}` : ""}`,
      isReusableBox(b.type) ? `${plural(b.total, "pack")}, replayed rather than opened` : `${b.remaining} of ${b.total} packs left`,
      Number(b.cost) > 0 && `Cost ${money(Number(b.cost))} (${money(Number(b.cost) / b.total)} a pack)`,
      market && `Market price ${money(market.marketPrice)} (${market.source})`,
      `\n${warnings}`,
      ev && `\n${evLine(ev, b.total)}. Counts cards worth ${money(ev.bulkFloor)} or more; with bulk it is ${money(ev.allCardsPerPack)} a pack. An average: one box can land well above or below.`,
      ev && `By rarity, per pack: ${ev.byRarity.map(r => `${r.label} ${money(r.perPack)}`).join(", ")}`,
      ev && `\nCards that add the most:\n${ev.top.map(c => `- ${c.name}${c.foil ? " (foil)" : ""}: ${money(c.price)}, one in ${Math.round(1 / c.perPack).toLocaleString("en-US")} packs`).join("\n")}`,
      ev && `\n${ev.source}`,
    );
  });

  server.registerTool("get_draft_guide", {
    title: "Get a draft guide",
    description: "How to draft a set: its archetypes with win-rate tiers, mechanics, the best cards by win rate and what is in a pack. Works for any draftable set code, not just boxes the owner has.",
    inputSchema: z.strictObject({
      set: z.string().regex(/^[A-Za-z0-9]{2,6}$/).describe("Set code, such as TDM"),
      top_cards: z.number().int().min(0).max(100).default(25).describe("How many of the best cards to list"),
    }),
    annotations: READ,
  }, async ({ set, top_cards }) => {
    const g = await siteApi<Guide>(`/api/archetypes?set=${set.toUpperCase()}`);
    const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
    const best = g.cardRatings.filter(c => c.gihGames >= 200).sort((a, b) => b.winRate - a.winRate).slice(0, top_cards);
    return text(
      `# Drafting ${set.toUpperCase()}`, "\n## Archetypes",
      ...g.archetypes.map(a => `- **${a.name}** (${a.colors.join("/")})${a.tier ? `, tier ${a.tier}` : ""}: ${a.desc}`),
      g.mechanics.length > 0 && `\n## Mechanics\n${g.mechanics.map(m => `- **${m.name}**: ${m.desc}`).join("\n")}`,
      best.length > 0 && `\n## Best cards (win rate when drawn)\n${best.map(c => `- ${c.name}: ${pct(c.winRate)}${c.ata ? `, usually taken pick ${c.ata.toFixed(1)}` : ""}`).join("\n")}`,
      g.packContents && `\n## In a pack (${g.packContents.cardsPerPack} cards)\n${g.packContents.slots.map(s => `- ${s.label}: ${s.perPack.toFixed(2)} a pack`).join("\n")}`,
      g.statsSource ? `\nStats: ${g.statsSource.name} (${g.statsSource.url}), ${g.statsSource.license}, ${plural(g.statsSource.games, "game")}.` : "\nNo win-rate data for this set yet, so no tiers or card ratings.",
    );
  });
}

export function registerBoxEdits(server: McpServer) {
  server.registerTool("open_packs", {
    title: "Open packs",
    description: "Take packs out of a box's count after opening them, or put some back with a negative number to fix a mistake.",
    inputSchema: z.strictObject({ box: boxRef, packs: z.number().int().min(-100).max(100).default(1).describe("Packs opened; negative puts packs back") }),
    annotations: WRITE,
  }, async ({ box: ref, packs }) => {
    const { box: b, updateTime } = await findBox(ref);
    if (isReusableBox(b.type)) throw new Error(`${b.name} is replayed, not opened, so it has no packs-left count.`);
    const after = b.remaining - packs;
    if (!packs || after < 0 || after > b.total) throw new Error(`${b.name} has ${b.remaining} of ${b.total} packs left, so that isn't possible. Nothing was changed.`);
    await commit([{ patch: `playBoxes/${b.id}`, data: { remaining: after }, ifUpdateTime: updateTime }]);
    return text(`${b.name}: ${b.remaining} -> ${after} of ${b.total} packs left.`);
  });

  server.registerTool("add_play_box", {
    title: "Add a play box",
    description: "Add a sealed box to the owner's list.",
    inputSchema: z.strictObject({
      set: z.string().regex(/^[A-Za-z0-9]{2,6}$/).describe("Set code, such as FIN"),
      name: z.string().min(1).max(80).describe("Usually the set's name"),
      type: z.enum(["Play Booster Box", "Draft Booster Box", "Set Booster Box", "Collector Booster Box", "Jumpstart Cube", "Beginner Box"]).default("Play Booster Box"),
      packs: z.number().int().min(1).max(500).describe("Packs in the box: 30 or 36 for most play boosters"),
      cost: dollars.optional().describe("What it cost, in dollars"),
    }),
    annotations: WRITE,
  }, async a => {
    const set = a.set.toUpperCase();
    const known = await siteApi<{ releases: Record<string, string> }>(`/api/sets?codes=${set}`);
    if (!known.releases[set]) throw new Error(`Scryfall has no set ${set}. Check the code.`);
    const id = `${set.toLowerCase()}-${Math.random().toString(36).slice(2, 10)}`;
    const data = newBoxData({ name: a.name.trim(), setCode: set, type: a.type, total: a.packs, marketPrice: "", imageUrl: "" });
    await commit([{ create: `playBoxes/${id}`, data }, ...(a.cost !== undefined ? [{ set: `${BOX_COSTS}/${id}`, data: { cost: a.cost } }] : [])]);
    return text(`Added ${data.name} (${id}): ${data.type}, ${plural(a.packs, "pack")}.`, `${SITE}/play-box/${id}`);
  });

  server.registerTool("update_play_box", {
    title: "Update a play box",
    description: "Change a box's name, set, cost or pack counts. Only the fields given change. After opening packs, use open_packs instead.",
    inputSchema: z.strictObject({
      box: boxRef,
      name: z.string().min(1).max(80).optional(),
      set: z.string().regex(/^[A-Za-z0-9]{2,6}$/).optional(),
      cost: dollars.optional(),
      packs_left: z.number().int().min(0).max(500).optional(),
      packs_total: z.number().int().min(1).max(500).optional(),
    }),
    annotations: OVERWRITE,
  }, async a => {
    const { box: b, updateTime } = await findBox(a.box);
    const total = a.packs_total ?? b.total, left = a.packs_left ?? Math.min(b.remaining, total);
    if (left > total) throw new Error(`A box of ${total} can't have ${left} packs left. Nothing was changed.`);
    const next: Partial<Box> = {
      ...(a.name ? { name: a.name.trim() } : {}), ...(a.set ? { setCode: a.set.toUpperCase() } : {}),
      ...(left !== b.remaining ? { remaining: left } : {}), ...(total !== b.total ? { total } : {}),
    };
    const keys = Object.keys(next) as (keyof Box)[];
    const newCost = a.cost !== undefined && a.cost !== b.cost;
    if (!keys.length && !newCost) return text("Nothing to change.");
    await commit([
      ...(keys.length ? [{ patch: `playBoxes/${b.id}`, data: next as Record<string, unknown>, ifUpdateTime: updateTime }] : []),
      ...(newCost ? [{ set: `${BOX_COSTS}/${b.id}`, data: { cost: a.cost } }] : []),
    ]);
    return text(`Updated ${b.name} (${b.id}):`, ...keys.map(k => `- ${k}: ${b[k] ?? "(none)"} -> ${next[k]}`),
      newCost && `- cost: ${b.cost ? money(b.cost) : "(none)"} -> ${money(a.cost!)}`);
  });
}
