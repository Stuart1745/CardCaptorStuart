// MCP tools for the Deck Hub: read decks, check brackets, and (with edit access) change them.
// Every change first keeps the deck as it was in decks/{id}/history, which browsers can't read.
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { bracketCuts, bracketStepsUp, replacementQueries, type NearCombo } from "@/lib/bracketEdges";
import { checkDeck, factsFor, type FactCard } from "@/lib/deckCheck";
import { cardKey, deckLine, editDecklistText, textFromCards, type AddLine } from "@/lib/deckText";
import {
  DECK_FORMATS, bracketLabel, bracketReasons, colorIdentityOf, coverArtFor, deckBracket, deckFromText, deckSize, fetchCardByName, gameChangersIn, groupDeck,
  groupDeckByRole, isCommanderDeck, newDeckId, parseDecklist, parsePods, requestBracketEstimate, resolveDecklist, type Deck, type DeckCardEntry,
} from "@/lib/decks";
import { gameChangerAlternatives, isGameChanger } from "@/lib/gameChangers";
import { notesForDeck } from "../contentNotes";
import { commit, getDoc, listDocs, type Write } from "../firestore";
import { SITE } from "../oauth";
import { OVERWRITE, READ, WRITE, day, deckSummaries, findDeck, plural, scryfallPrintings, siteApi, text, warningsText, type Caller } from "./shared";

const deckRef = z.string().min(1).max(100).describe("Deck ID from list_decks, or its exact name");
const deckUrl = (id: string) => `${SITE}/decks/${id}`;
const boards = (cards: DeckCardEntry[]) => {
  const pick = (b: string) => cards.filter(c => c.board === b).map(c => ({ card: c.name, quantity: c.qty }));
  return { commanders: pick("commander"), main: pick("main") };
};
const colorText = (colors: string[]) => colors.join("") || "colorless";

export function registerDeckTools(server: McpServer) {
  server.registerTool("list_decks", {
    title: "List decks",
    description: "Every deck in the Deck Hub: its ID, commander, colors, format, Commander bracket, pods and description.",
    inputSchema: z.strictObject({}),
    annotations: { ...READ, openWorldHint: false },
  }, async () => {
    const decks = (await deckSummaries()).sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
    return text(`${plural(decks.length, "deck")}, most recently changed first.`, "", decks.map(d => [
      `**${d.name}** (${d.id}) · ${d.format}${d.commander ? ` · ${d.commander}` : ""} · ${colorText(d.colors ?? [])}${d.bracket || d.bracketEstimate ? ` · ${deckBracket(d)?.label ?? ""}${d.bracket ? "" : " (estimated)"}` : ""}${d.precon ? ` · precon: ${d.precon}` : ""}${d.apart ? ` · taken apart on ${d.apart}` : ""}${d.pods?.length ? ` · pods: ${d.pods.join(", ")}` : ""}`,
      ...(d.description ? [`  ${d.description}`] : []),
    ].join("\n")).join("\n"));
  });

  server.registerTool("get_deck", {
    title: "Get a deck",
    description: "One deck in full: content warnings (the cards whose art shows spiders, blood, guns and so on, by name), description, how to play it, bracket and every card. View 'roles' groups cards by job, 'types' by card type, and 'decklist' returns the plain text with exact printings, ready to paste or edit.",
    inputSchema: z.strictObject({
      deck: deckRef,
      view: z.enum(["roles", "types", "decklist"]).default("roles"),
      include_primer: z.boolean().default(false).describe("Include the long primer"),
    }),
    annotations: { ...READ, openWorldHint: false },
  }, async ({ deck: ref, view, include_primer }) => {
    const { deck: d } = await findDeck(ref);
    const bracket = deckBracket(d), warnings = await warningsText(notesForDeck(d.cards), "deck");
    const line = (c: DeckCardEntry) => {
      const marks = [c.key && "key card", isGameChanger(c.name) && "Game Changer", c.foil && "foil", view === "roles" && (c.tags?.length ?? 0) > 1 && `also ${c.tags!.slice(1).join(", ")}`, view === "types" && c.tags?.length && c.tags.join(", ")].filter(Boolean);
      return `- ${c.qty} ${c.name}${/\bLand\b/.test(c.type) ? "" : ` [${c.cmc}]`}${marks.length ? ` (${marks.join("; ")})` : ""}`;
    };
    return text(
      `# ${d.name} (${d.id})`, deckUrl(d.id),
      [d.format, d.commander, colorText(d.colors), plural(deckSize(d.cards), "card"), bracket && `${bracket.label}${bracket.estimated ? " (estimated)" : ""}`, d.precon && `precon: ${d.precon}`].filter(Boolean).join(" · "),
      !!d.pods?.length && `Pods: ${d.pods.join(", ")}`, d.link && `Link: ${d.link}`, `Changed ${day(d.updatedAt)}`,
      `\n${warnings}`,
      d.description && `\n## Description\n${d.description}`,
      d.playGuide && `\n## How to play\n${d.playGuide}`,
      d.primer && (include_primer ? `\n## Primer\n${d.primer}` : `\nIt has a primer (${plural(d.primer.split(/\s+/).length, "word")}); set include_primer to read it.`),
      "\n## Cards",
      view === "decklist" ? d.decklistText || textFromCards(d.cards)
        : `Number in [brackets] is mana value.\n${(view === "types" ? groupDeck : groupDeckByRole)(d.cards).map(g => `\n**${g.label}** (${g.count})\n${g.cards.map(line).join("\n")}`).join("\n")}`,
    );
  });

  server.registerTool("check_deck", {
    title: "Check a deck is ready to play",
    description: "What is wrong with a deck, if anything: its size, cards that are banned or not legal in its format, too many copies, cards outside the commander's colors, and commanders that can't be. Also the tokens, emblems and counters to bring for it. Worth running after changing a deck's cards.",
    inputSchema: z.strictObject({ deck: deckRef }),
    annotations: READ,
  }, async ({ deck: ref }) => {
    const { deck: d } = await findDeck(ref);
    if (!d.cards.length) return text(`${d.name} has no cards yet.`);
    const facts = await factsFor(d.cards, async ids => await scryfallPrintings(ids) as Map<string, FactCard>);
    if (!facts.size) throw new Error("Scryfall couldn't be reached, so the deck wasn't checked. Try again in a minute.");
    const r = checkDeck(d, facts, new Date().toISOString().slice(0, 10));
    return text(
      `# ${d.name} (${d.id}): ${r.problems.length ? `${plural(r.problems.length, "thing")} to fix` : r.fine.length ? "ready to play" : `no rules to check for ${d.format}`}`, deckUrl(d.id),
      ...r.problems.map(p => `\n**${p.title}**\n${p.detail}${p.cards.map(c => `\n- ${c.name}${c.note ? ` (${c.note})` : ""}`).join("")}`),
      r.fine.length > 0 && `\nIn order: ${r.fine.join(", ")}.`,
      ...r.notes.map(n => `Note: ${n}`),
      r.tokens.length > 0 && `\n## Tokens to bring (${r.tokens.length})\n${r.tokens.map(t => `- ${t.name}${t.about ? `, ${t.about}` : ""}: from ${t.from.join("; ")}`).join("\n")}`,
      r.extras.length > 0 && `\nAlso handy: ${r.extras.map(e => `${e.name} (${plural(e.cards, "card")})`).join(", ")}.`,
    );
  });

  server.registerTool("check_bracket", {
    title: "Check a deck's bracket",
    description: "Why a Commander deck is in its bracket and how close it is to another (Wizards' December 14, 2026 rules): its Game Changers and combos, which one or two cuts would move it down with replacement ideas, and which one card would push it up.",
    inputSchema: z.strictObject({ deck: deckRef }),
    annotations: READ,
  }, async ({ deck: ref }) => {
    const { deck: d } = await findDeck(ref);
    const bracket = deckBracket(d);
    if (!bracket) return text(`${d.name} is a ${d.format} deck${d.cards.length ? "" : " with no cards"}; brackets are for Commander decks.`);
    const { floor, cuts } = bracketCuts(d);
    const near = floor <= 3 ? await siteApi<{ combos: NearCombo[] }>("/api/near-combos", boards(d.cards)).then(r => r.combos).catch(() => null) : [];
    const up = bracketStepsUp(d, floor, near ?? []).filter(s => s.to > bracket.value);
    const reasons = bracketReasons(d.bracketEstimate ?? { combos: [], extraTurns: [], massLandDenial: [] }, gameChangersIn(d.cards));
    const inDeck = new Set(d.cards.map(c => c.name));
    const swap = (name: string) => {
      if (isGameChanger(name)) { const alt = gameChangerAlternatives(name, d.colors, inDeck); return alt.length ? `try ${alt.join(", ")}` : ""; }
      const card = d.cards.find(c => c.name === name);
      return card ? `find one with search_cards: ${replacementQueries(card, d.colors)[0]}` : "";
    };
    return text(
      `# ${d.name}: ${bracket.label}${bracket.estimated ? " (estimated)" : " (set by the owner)"}`,
      floor !== bracket.value && `By the card rules alone it reads as ${bracketLabel(floor)}.`,
      reasons.length ? `\nWhat raises it:\n${reasons.map(r => `- ${r}`).join("\n")}` : "\nNo Game Changers, two-card combos, extra turns or mass land denial found.",
      cuts.length > 0 && `\nOne or two cuts from a lower bracket:\n${cuts.map(c => `- To ${bracketLabel(c.to)}: cut ${c.cards.map(k => `${k.name} (${k.reasons.join("; ")}${swap(k.name) ? `; ${swap(k.name)}` : ""})`).join(" and ")}`).join("\n")}`,
      up.length > 0 && `\nOne card from a higher bracket:\n${up.map(s => `- ${s.text}`).join("\n")}`,
      near === null && "\nCommander Spellbook couldn't be reached, so near-miss combos weren't checked.",
      !d.bracketEstimate && "\nThis deck has never been checked for combos. Any card edit runs that check.",
    );
  });
}

// --- Changing decks ---

interface Version extends Record<string, unknown> { savedAt: string; action: string; app: string; deck: string }
const KEEP_VERSIONS = 30;

/** Keep the deck as it is now; goes in the same commit as the change. */
const keepVersion = (deck: Deck, action: string, app: string): Write => ({
  create: `decks/${deck.id}/history/${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  data: { savedAt: new Date(), action, app, deck: JSON.stringify(deck) },
});

async function saveDeck(before: Deck, updateTime: string, changes: Partial<Deck>, action: string, app: string) {
  await commit([
    keepVersion(before, action, app),
    { patch: `decks/${before.id}`, data: { ...changes, updatedAt: new Date().toISOString() }, ifUpdateTime: updateTime },
  ]);
  const old = (await listDocs(`decks/${before.id}/history`, ["savedAt"]).catch(() => [])).sort((a, b) => b.id.localeCompare(a.id)).slice(KEEP_VERSIONS);
  await commit(old.map(v => ({ delete: `decks/${before.id}/history/${v.id}` }))).catch(() => { /* tidied next time */ });
}

/** The new bracket check for changed cards; undefined (no stale estimate kept) if Spellbook can't be reached. */
const estimate = async (format: string, cards: DeckCardEntry[]) =>
  isCommanderDeck({ format }) && cards.length ? await requestBracketEstimate(cards, SITE) ?? undefined : undefined;

/** What the caller should know about the deck as saved. */
function afterNotes(d: Deck): string[] {
  const size = deckSize(d.cards), out = [`It now has ${plural(size, "card")}.`];
  if (d.format === "Commander" && size !== 100) out.push(`A Commander deck needs exactly 100, so it is ${Math.abs(100 - size)} ${size > 100 ? "over" : "short"}.`);
  const b = deckBracket(d);
  if (b) {
    const { floor } = bracketCuts(d);
    out.push(`${b.label}${b.estimated ? " (estimated)" : ""}.${!b.estimated && floor > b.value ? ` But by the card rules it now reads as ${bracketLabel(floor)}; run check_bracket for why.` : ""}`);
    if (!d.bracketEstimate) out.push("Commander Spellbook couldn't be reached, so combos weren't checked.");
  }
  return out;
}

const missing = (names: string[]) => new Error(`Scryfall couldn't find: ${names.join("; ")}. Nothing was saved. Fix the spelling and try again.`);

/** The same limits as a Firestore document, less room for the cards. */
const details = {
  description: z.string().max(5000).describe("Short description (plain text), shown on the deck's card"),
  how_to_play: z.string().max(20000).describe("How to play it: paragraphs split by blank lines; lines starting '- ' are bullets"),
  primer: z.string().max(100000).describe("Long primer, in Markdown. [[Card Name]] links a card"),
  link: z.url({ protocol: /^https?$/ }).or(z.literal("")).describe("Link to the deck elsewhere"),
  precon: z.string().max(120).describe("Official precon name, e.g. 'Counter Blitz (FINAL FANTASY X)'; only for unmodified or lightly changed precons"),
  pods: z.array(z.string().max(40)).max(12).describe("Groups of decks that play well together"),
  key_cards: z.array(z.string().max(200)).max(30).describe("The cards the deck is built around"),
};
const decklistHelp = "One card per line: '1 Sol Ring' or, for an exact printing, '1 Sol Ring (CMM) 395 *F*' (*F* = foil). Put the commander under a 'Commander' line and the rest under 'Deck'. Add jobs as tags: '1 Sol Ring #Ramp'";

interface Imported { name: string; format?: string; bracket?: number; commander?: string; description?: string; primer?: string; keyCards?: string[]; decklistText: string; link: string }

export function registerDeckEdits(server: McpServer, { app }: Caller) {
  server.registerTool("create_deck", {
    title: "Create a deck",
    description: "Add a new deck to the Deck Hub from a decklist, or from a public Archidekt link. Card data, colors, cover art, job tags and the bracket are filled in. It is public as soon as it is saved. (Moxfield blocks other sites: use its Export text as the decklist.)",
    inputSchema: z.strictObject({
      name: z.string().min(1).max(80).optional().describe("Required unless importing from Archidekt"),
      decklist: z.string().max(60000).optional().describe(decklistHelp),
      archidekt_url: z.url().optional().describe("Import this deck instead of giving a decklist"),
      format: z.enum(DECK_FORMATS as [string, ...string[]]).default("Commander"),
      commander: z.string().max(200).optional().describe("Commander, or the cover card in other formats, if the decklist doesn't mark one"),
      bracket: z.number().int().min(1).max(5).optional().describe("Leave out to estimate it from the cards"),
      ...Object.fromEntries(Object.entries(details).map(([k, v]) => [k, v.optional()])) as { [K in keyof typeof details]: z.ZodOptional<(typeof details)[K]> },
    }),
    annotations: WRITE,
  }, async a => {
    if (!a.decklist === !a.archidekt_url) throw new Error("Give either a decklist or an archidekt_url.");
    const from = a.archidekt_url ? await siteApi<Imported>(`/api/import-deck?url=${encodeURIComponent(a.archidekt_url)}`) : null;
    const name = (a.name ?? from?.name ?? "").trim();
    if (!name) throw new Error("Give the deck a name.");
    const format = from?.format ?? a.format;
    const decklist = from?.decklistText ?? a.decklist!;
    const r = await deckFromText(decklist, { format, commander: a.commander ?? from?.commander, keyCards: a.key_cards ?? from?.keyCards });
    if (r.notFound.length) throw missing(r.notFound);
    if (!r.cards.length) throw new Error("The decklist has no cards.");
    if (isCommanderDeck({ format }) && !r.cards.some(c => c.board === "commander")) throw new Error("Say which card is the commander: put it under a 'Commander' line, or give `commander`. Nothing was saved.");
    const now = new Date().toISOString();
    const pods = parsePods((a.pods ?? []).join(","));
    const bracket = a.bracket ?? from?.bracket;
    const description = (a.description ?? from?.description)?.trim(), primer = (a.primer ?? from?.primer)?.trim();
    const deck: Deck = {
      id: newDeckId(name), name, format, thumbnail: r.thumbnail ?? "", colors: r.colors, cards: r.cards, decklistText: decklist,
      createdAt: now, updatedAt: now, bracketEstimate: await estimate(format, r.cards),
      ...(r.commander ? { commander: r.commander } : {}),
      ...(a.link || from?.link ? { link: a.link || from?.link } : {}),
      ...(isCommanderDeck({ format }) && bracket ? { bracket } : {}),
      ...(pods.length ? { pods } : {}), ...(a.precon?.trim() ? { precon: a.precon.trim() } : {}),
      ...(description ? { description } : {}), ...(primer ? { primer } : {}), ...(a.how_to_play?.trim() ? { playGuide: a.how_to_play.trim() } : {}),
    };
    const { id, ...data } = deck;
    await commit([{ create: `decks/${id}`, data }]);
    return text(`Created ${name} (${id}).`, deckUrl(id), ...afterNotes(deck));
  });

  server.registerTool("update_deck", {
    title: "Update a deck",
    description: "Change a deck's details, or replace its whole decklist. Only the fields given change; an empty string (or empty list) clears one. To swap a few cards, use edit_deck_cards instead. The version before is kept.",
    inputSchema: z.strictObject({
      deck: deckRef,
      name: z.string().min(1).max(80).optional(),
      bracket: z.number().int().min(0).max(5).optional().describe("1-5 as the owner intends it; 0 goes back to estimating from the cards"),
      decklist: z.string().max(60000).optional().describe(`The complete new decklist, replacing the old one. ${decklistHelp}`),
      commander: z.string().max(200).optional().describe("New commander: needs a decklist that includes it. In other formats, the cover card"),
      roles: z.array(z.strictObject({ card: z.string().max(200), roles: z.array(z.string().min(1).max(30)).max(6) })).max(150).optional().describe("Set cards' jobs in the deck (Ramp, Removal, Finisher...), main job first"),
      ...Object.fromEntries(Object.entries(details).map(([k, v]) => [k, v.optional()])) as { [K in keyof typeof details]: z.ZodOptional<(typeof details)[K]> },
    }),
    annotations: OVERWRITE,
  }, async a => {
    const { deck: d, updateTime } = await findDeck(a.deck);
    const next: Partial<Deck> = {};
    const done: string[] = [];
    const set = <K extends keyof Deck>(key: K, label: string, value: Deck[K] | undefined) => { next[key] = value; done.push(value === undefined ? `${label} cleared` : label); };
    const words = (v: string) => v.trim() || undefined;

    if (a.name) set("name", "name", a.name.trim());
    if (a.description !== undefined) set("description", "description", words(a.description));
    if (a.how_to_play !== undefined) set("playGuide", "how to play", words(a.how_to_play));
    if (a.primer !== undefined) set("primer", "primer", words(a.primer));
    if (a.link !== undefined) set("link", "link", words(a.link));
    if (a.precon !== undefined) set("precon", "precon", words(a.precon));
    if (a.pods) { const pods = parsePods(a.pods.join(",")); set("pods", "pods", pods.length ? pods : undefined); }
    if (a.bracket !== undefined) {
      if (!isCommanderDeck(d)) throw new Error(`${d.name} is a ${d.format} deck; brackets are for Commander decks.`);
      set("bracket", "bracket", a.bracket || undefined);
    }
    if (a.decklist !== undefined) {
      const r = await deckFromText(a.decklist, { format: d.format, commander: a.commander ?? (isCommanderDeck(d) && parseDecklist(a.decklist).some(l => l.board === "commander") ? undefined : d.commander), previous: d.cards });
      if (r.notFound.length) throw missing(r.notFound);
      if (!r.cards.length) throw new Error("That decklist has no cards. To remove the deck, use delete_deck.");
      if (isCommanderDeck(d) && !r.cards.some(c => c.board === "commander")) throw new Error("That decklist doesn't include a commander. Put it under a 'Commander' line. Nothing was saved.");
      set("cards", "decklist", r.cards);
      Object.assign(next, { decklistText: a.decklist, colors: r.colors, thumbnail: r.thumbnail ?? d.thumbnail, commander: r.commander ?? d.commander, bracketEstimate: await estimate(d.format, r.cards) });
    } else if (a.commander) {
      if (isCommanderDeck(d)) throw new Error("Changing the commander needs the whole decklist too, so the old one isn't left out. Get it with get_deck view 'decklist', edit it and send it here.");
      const card = await fetchCardByName(a.commander);
      if (!card) throw missing([a.commander]);
      set("commander", "cover card", card.name);
      Object.assign(next, { thumbnail: coverArtFor(card) ?? d.thumbnail, ...(d.cards.length ? {} : { colors: colorIdentityOf(card) }) });
    }
    const named = (names: string[], cards: DeckCardEntry[]) => {
      const gone = names.filter(n => !cards.some(c => cardKey(c.name) === cardKey(n)));
      if (gone.length) throw new Error(`Not in the deck: ${gone.join("; ")}. Nothing was saved.`);
    };
    if (a.roles?.length) {
      const cards = next.cards ?? d.cards;
      named(a.roles.map(r => r.card), cards);
      const want = new Map(a.roles.map(r => [cardKey(r.card), r.roles]));
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      set("cards", "roles", cards.map(c => { const w = want.get(cardKey(c.name)); if (!w) return c; const { tags: _old, ...rest } = c; return w.length ? { ...rest, tags: w } : rest; }));
    }
    if (a.key_cards) {
      const cards = next.cards ?? d.cards;
      named(a.key_cards, cards);
      const keys = new Set(a.key_cards.map(cardKey));
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      set("cards", "key cards", cards.map(c => { const { key: _old, ...rest } = c; return keys.has(cardKey(c.name)) ? { ...rest, key: true } : rest; }));
    }
    if (!done.length) return text("Nothing to change: give at least one field.");
    await saveDeck(d, updateTime, next, `Changed ${done.join(", ")}`, app);
    return text(`Updated ${next.name ?? d.name} (${d.id}): ${done.join(", ")}.`, deckUrl(d.id), ...(a.decklist !== undefined || a.bracket !== undefined ? afterNotes({ ...d, ...next }) : []));
  });

  server.registerTool("edit_deck_cards", {
    title: "Add, cut or swap cards",
    description: "Add and cut cards in a deck in one step, leaving every other card and its printing as it is. Then it checks the size and bracket again. Give both add and cut to swap. The version before is kept.",
    inputSchema: z.strictObject({
      deck: deckRef,
      cut: z.array(z.strictObject({ name: z.string().min(1).max(200), quantity: z.number().int().min(1).max(99).default(1) })).max(60).default([]),
      add: z.array(z.strictObject({
        name: z.string().min(1).max(200).describe("Exact card name"),
        quantity: z.number().int().min(1).max(99).default(1),
        set: z.string().regex(/^[A-Za-z0-9]{2,6}$/).optional().describe("Set code, with collector_number, for an exact printing"),
        collector_number: z.string().regex(/^[A-Za-z0-9★-]{1,10}$/).optional(),
        foil: z.boolean().default(false),
        roles: z.array(z.string().regex(/^[^#[\]^\n]{1,30}$/)).max(6).default([]).describe("Its job in the deck; read from its rules text if left out"),
        sideboard: z.boolean().default(false).describe("Not for Commander decks"),
      })).max(60).default([]),
    }),
    annotations: OVERWRITE,
  }, async a => {
    if (!a.cut.length && !a.add.length) throw new Error("Give at least one card to add or cut.");
    const half = a.add.find(c => !c.set !== !c.collector_number);
    if (half) throw new Error(`For an exact printing of ${half.name}, give both set and collector_number.`);
    const { deck: d, updateTime } = await findDeck(a.deck);
    if (isCommanderDeck(d) && a.add.some(c => c.sideboard)) throw new Error("Commander decks have no sideboard. Nothing was saved.");

    let cards = d.cards.map(c => ({ ...c }));
    const problems: string[] = [];
    for (const c of a.cut) {
      const held = cards.filter(x => x.board !== "commander" && cardKey(x.name) === cardKey(c.name));
      const n = held.reduce((s, x) => s + x.qty, 0);
      if (n < c.quantity) {
        problems.push(cards.some(x => x.board === "commander" && cardKey(x.name) === cardKey(c.name)) ? `${c.name} is the commander (use update_deck to change it)` : n ? `only ${n} ${c.name} in the deck` : `${c.name} isn't in the deck`);
        continue;
      }
      let left = c.quantity;
      for (const x of held) { const take = Math.min(left, x.qty); x.qty -= take; left -= take; }
    }
    if (problems.length) throw new Error(`${problems.join("; ")}. Nothing was saved.`);
    cards = cards.filter(c => c.qty > 0);

    const lines: AddLine[] = a.add.map(c => ({ qty: c.quantity, name: c.name.trim(), board: c.sideboard ? "sideboard" : "main", set: c.set, number: c.collector_number, foil: c.foil, roles: c.roles }));
    const warnings: string[] = [];
    let colors = d.colors;
    if (lines.length) {
      const parsed = lines.flatMap(l => parseDecklist(deckLine(l)).map(p => ({ ...p, board: l.board })));
      const r = await resolveDecklist(parsed);
      if (r.notFound.length || parsed.length !== lines.length) throw missing(r.notFound.length ? r.notFound : lines.map(l => l.name));
      for (const c of r.cards) {
        const same = cards.find(x => x.board === c.board && x.name === c.name);
        if (same) same.qty += c.qty;
        else cards.push({ ...c, tags: c.tags?.length ? c.tags : r.autoTags[c.name] ?? ["Utility"] });
      }
      // The text gets Scryfall's spelling, so the two never disagree
      for (const l of lines) l.name = r.cards.find(c => cardKey(c.name) === cardKey(l.name) || c.name.toLowerCase().endsWith(` // ${l.name.toLowerCase()}`))?.name ?? l.name;
      const outside = r.colors.filter(c => !d.colors.includes(c));
      if (outside.length && isCommanderDeck(d)) warnings.push(`At least one added card has ${outside.join("")} in its color identity, outside the deck's ${colorText(d.colors)}.`);
      else if (outside.length) colors = ["W", "U", "B", "R", "G"].filter(c => d.colors.includes(c) || outside.includes(c));
      const basics = /\bBasic\b/;
      const doubled = isCommanderDeck(d) ? cards.filter(c => c.qty > 1 && !basics.test(c.type) && r.cards.some(x => x.name === c.name)).map(c => c.name) : [];
      if (doubled.length) warnings.push(`More than one copy of ${doubled.join(", ")}: only allowed in Commander if the card says so.`);
    }

    const next: Partial<Deck> = {
      cards, colors,
      decklistText: editDecklistText(d.decklistText?.trim() ? d.decklistText : textFromCards(d.cards), a.cut.map(c => ({ name: c.name, qty: c.quantity })), lines),
      bracketEstimate: await estimate(d.format, cards),
    };
    const list = (l: { qty: number; name: string }[]) => l.map(c => `${c.qty} ${c.name}`).join(", ");
    const what = [a.cut.length && `cut ${list(a.cut.map(c => ({ qty: c.quantity, name: c.name })))}`, lines.length && `added ${list(lines)}`].filter(Boolean).join("; ");
    await saveDeck(d, updateTime, next, what[0].toUpperCase() + what.slice(1), app);
    return text(`${d.name}: ${what}.`, deckUrl(d.id), ...warnings.map(w => `Warning: ${w}`), ...afterNotes({ ...d, ...next }));
  });

  server.registerTool("delete_deck", {
    title: "Delete a deck",
    description: "Remove a deck from the Deck Hub. Only when the owner asked for exactly this deck to be deleted. restore_deck can bring it back.",
    inputSchema: z.strictObject({ deck_id: z.string().regex(/^[\w-]{1,80}$/), confirm_name: z.string().describe("The deck's exact name, as a check") }),
    annotations: OVERWRITE,
  }, async ({ deck_id, confirm_name }) => {
    const { deck: d, updateTime } = await findDeck(deck_id);
    if (confirm_name.trim().toLowerCase() !== d.name.trim().toLowerCase()) throw new Error(`That ID is "${d.name}", not "${confirm_name}". Nothing was deleted.`);
    await commit([keepVersion(d, "Deleted", app), { delete: `decks/${d.id}`, ifUpdateTime: updateTime }]);
    return text(`Deleted ${d.name} (${d.id}). restore_deck with that ID brings it back.`);
  });

  server.registerTool("restore_deck", {
    title: "Restore an earlier version",
    description: `Undo changes to a deck, or bring back a deleted one. Without a version it lists the ones kept (the last ${KEEP_VERSIONS} changes made through this connection; edits made on the site itself aren't kept). Each version is the deck as it was just before that change.`,
    inputSchema: z.strictObject({ deck_id: z.string().regex(/^[\w-]{1,80}$/).describe("Deck ID; a deleted deck keeps its ID"), version: z.string().regex(/^[\w-]{1,40}$/).optional() }),
    annotations: OVERWRITE,
  }, async ({ deck_id, version }): Promise<CallToolResult> => {
    if (!version) {
      const kept = (await listDocs<Version>(`decks/${deck_id}/history`, ["savedAt", "action", "app"])).sort((a, b) => b.id.localeCompare(a.id));
      if (!kept.length) return text(`No earlier versions of "${deck_id}" are kept.`);
      return text("Newest first. Restoring one puts the deck back to just before that change.", "",
        ...kept.map(v => `- ${v.id}: before "${v.data.action}" (${v.data.app}, ${new Date(v.data.savedAt).toLocaleString("en-US", { timeZone: "America/Chicago", dateStyle: "medium", timeStyle: "short" })} Central)`));
    }
    const saved = await getDoc<Version>(`decks/${deck_id}/history/${version}`);
    if (!saved) throw new Error(`No version "${version}" of "${deck_id}". Call restore_deck without a version to list them.`);
    const { id, ...data } = JSON.parse(saved.data.deck) as Deck;
    const now = await getDoc<Omit<Deck, "id">>(`decks/${deck_id}`);
    data.updatedAt = new Date().toISOString();
    if (now) {
      // Fields added since then are removed, so it really is the earlier deck
      const cleared = Object.fromEntries(Object.keys(now.data).filter(k => !(k in data)).map(k => [k, undefined]));
      await commit([keepVersion({ ...now.data, id }, "Restored an earlier version", app), { patch: `decks/${id}`, data: { ...cleared, ...data }, ifUpdateTime: now.updateTime }]);
    } else await commit([{ create: `decks/${id}`, data }]);
    return text(`Restored ${data.name} (${id}) to just before "${saved.data.action}".`, deckUrl(id), ...afterNotes({ ...data, id }));
  });
}
