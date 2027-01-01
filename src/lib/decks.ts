// Deck Hub data model, decklist parsing and Scryfall lookups.
import { askName, cardKey } from "./cardName";
import { autoRoles } from "./cardRoles";
import { gameChangerCategory, isGameChanger, isStillBanned } from "./gameChangers";
// Decks live in Firestore `decks/{id}` (public read, admin write — see firestore.rules).

export type Board = "commander" | "main" | "sideboard";

export interface DeckCardEntry {
  qty: number;
  name: string;
  board: Board;
  /** Front-face type line, used for grouping */
  type: string;
  cmc: number;
  image?: string;
  scryfallUri?: string;
  /** On Wizards' Commander Game Changers list when last saved (gameChangersIn reads the current list) */
  gameChanger?: boolean;
  /** Marked by the owner as one of the deck's key cards */
  key?: boolean;
  /** What the card does in the deck's strategy (Moxfield tags / Archidekt categories).
   *  The first is its primary role, which the category view groups by. */
  tags?: string[];
  /** Scryfall ID of the exact printing in the deck, used for its price */
  printing?: string;
  /** The deck's copy is foil (or etched) */
  foil?: boolean;
}

export interface Deck {
  id: string;
  name: string;
  format: string;
  /** Commander (or cover card) name */
  commander?: string;
  thumbnail: string;
  link?: string;
  colors: string[];
  cards: DeckCardEntry[];
  /** The decklist exactly as pasted, so Edit shows it back */
  decklistText?: string;
  /** Commander bracket 1-5 set by hand or imported; unset = estimated */
  bracket?: number;
  /** Commander Spellbook's bracket check, refreshed whenever the decklist is saved */
  bracketEstimate?: BracketEstimate;
  /** Pods / battle boxes this deck belongs to (decks that play well together) */
  pods?: string[];
  /** Official preconstructed product name, e.g. "Revival Trance (FINAL FANTASY VI)"; set = it's a precon */
  precon?: string;
  /** Day it was taken apart. The list stays; its cards are free for other decks. */
  apart?: string;
  /** A short description of the deck (plain text) */
  description?: string;
  /** How to play it: paragraphs split by blank lines; lines starting "- " are bullets */
  playGuide?: string;
  /** Long-form primer (Markdown subset, as Moxfield and Archidekt primers are written) */
  primer?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** Commander Spellbook's bracket estimate for a deck (https://commanderspellbook.com). */
export interface BracketEstimate {
  /** Exhibition, Core, Oddball, Powerful, Spicy, Ruthless, Banned */
  tag: "E" | "C" | "O" | "P" | "S" | "R" | "B";
  gameChangers: string[];
  massLandDenial: string[];
  extraTurns: string[];
  banned: string[];
  /** Combos that matter (infinite or game-winning); twoCard = needs only two cards */
  combos: { cards: string[]; twoCard: boolean; id?: string }[];
  checkedAt: string;
}

export const DECK_FORMATS = ["Commander", "Brawl", "Standard", "Pioneer", "Modern", "Legacy", "Pauper", "Limited", "Other"];

// The original hard-coded Deck Hub decks, seeded into Firestore on the first admin visit.
export const DEFAULT_DECKS: Deck[] = [
  { id: "fin-ffvi", name: "Revival Trance", precon: "Revival Trance (FINAL FANTASY VI)", pods: ["Final Fantasy Precons"], format: "Commander", commander: "Celes, Rune Knight",
    thumbnail: "https://cards.scryfall.io/art_crop/front/3/0/30584c53-533b-4dc7-b07c-8600164a99b3.jpg?1752052917",
    link: "https://edhrec.com/route/?cc=Celes%2C+Rune+Knight", colors: ["W", "B", "R"], cards: [] },
  { id: "fin-ffvii", name: "Limit Break", precon: "Limit Break (FINAL FANTASY VII)", pods: ["Final Fantasy Precons"], format: "Commander", commander: "Cloud, Ex-SOLDIER",
    thumbnail: "https://cards.scryfall.io/art_crop/front/0/7/07b4e4f8-6a31-4533-be51-668ce3ddc84f.jpg?1752052926",
    link: "https://edhrec.com/route/?cc=Cloud%2C+Ex-SOLDIER", colors: ["G", "R", "W"], cards: [] },
  { id: "fin-ffxiv", name: "Scions & Spellcraft", precon: "Scions & Spellcraft (FINAL FANTASY XIV)", pods: ["Final Fantasy Precons"], format: "Commander", commander: "G'raha Tia, Scion Reborn",
    thumbnail: "https://cards.scryfall.io/art_crop/front/f/9/f90eb8ef-ad70-4d6c-9958-e6153f8599bc.jpg?1752052927",
    link: "https://edhrec.com/route/?cc=G%27raha+Tia%2C+Scion+Reborn", colors: ["W", "U", "B"], cards: [] },
  { id: "fin-ffx", name: "Counter Blitz", precon: "Counter Blitz (FINAL FANTASY X)", pods: ["Final Fantasy Precons"], format: "Commander", commander: "Tidus, Yuna's Guardian",
    thumbnail: "https://cards.scryfall.io/art_crop/front/2/c/2cfd4494-346c-4cbc-8072-e267254cefcc.jpg?1752052930",
    link: "https://edhrec.com/route/?cc=Tidus%2C+Yuna%27s+Guardian", colors: ["G", "U", "W"], cards: [] },
  { id: "eoc-worldshaper", name: "World Shaper", precon: "World Shaper (Edge of Eternities Commander)", format: "Commander", commander: "Hearthhull, the Worldseed",
    thumbnail: "https://cards.scryfall.io/art_crop/front/6/b/6b913e79-a9f6-44d4-bb37-c4f6f66b8151.jpg?1754673442",
    link: "https://edhrec.com/route/?cc=Hearthhull%2C+the+Worldseed", colors: ["B", "G", "R"], cards: [] },
];

export interface ParsedLine {
  qty: number;
  name: string;
  board: Board;
  set?: string;
  number?: string;
  /** Tagged as a key card in the pasted export (Moxfield #tag, Archidekt [category] or ^label^) */
  key?: boolean;
  /** Role tags from the pasted export: Moxfield #tags and Archidekt custom [categories] */
  tags?: string[];
  /** Marked *F* (foil) or *E* (etched) in the export */
  foil?: boolean;
  /** Which line of the pasted text it came from (0 = first) */
  row: number;
}

/** Archidekt's built-in categories are card types or boards, not roles. */
export const NOT_A_ROLE = new Set(["commander", "creature", "instant", "sorcery", "artifact", "enchantment", "planeswalker", "land",
  "battle", "maybeboard", "sideboard", "considering", "companion", "token", "tokens", "card", "upgrade", "cuts"]);

/** A deck-site tag, category or label that marks a key card: "Key", "Key Cards", "Win Con", "Wincons"… */
export const KEY_TAG = /(^|[^a-z])key([^a-z]|$)|win ?cons?([^a-z]|$)|win conditions?/i;

/** Pull deck-site extras off a pasted line: Moxfield "#Ramp #!Key Card" tags, Archidekt
 *  "[Ramp,Commander{top}]" categories and "^Key,#ff0000^" labels. Returns the bare line. */
function splitExtras(line: string): { rest: string; tags: string[]; categories: string[] } {
  let rest = line;
  const tags: string[] = [];
  const categories: string[] = [];
  const caretA = rest.indexOf("^");
  const caretB = caretA >= 0 ? rest.indexOf("^", caretA + 1) : -1;
  if (caretB > caretA) {
    tags.push(rest.slice(caretA + 1, caretB).split(",")[0].trim());
    rest = `${rest.slice(0, caretA)} ${rest.slice(caretB + 1)}`;
  }
  const open = rest.indexOf("[");
  const close = open >= 0 ? rest.indexOf("]", open + 1) : -1;
  if (close > open) {
    for (const c of rest.slice(open + 1, close).split(",")) if (c.trim()) categories.push(c.trim());
    rest = `${rest.slice(0, open)} ${rest.slice(close + 1)}`;
  }
  const hash = rest.search(/[ ]#/);
  if (hash >= 0) {
    for (const t of rest.slice(hash).split(/[ ]#/)) {
      const tag = t.replace(/^!/, "").trim();
      if (tag) tags.push(tag);
    }
    rest = rest.slice(0, hash);
  }
  return { rest: rest.split(" ").filter(Boolean).join(" "), tags, categories };
}

const SECTION_HEADERS: Record<string, Board> = {
  commander: "commander", commanders: "commander",
  deck: "main", main: "main", mainboard: "main", "main deck": "main",
  sideboard: "sideboard", maybeboard: "sideboard", considering: "sideboard", companion: "sideboard",
};

/** Headings that group a deck's cards by type, as some apps write them. They don't name a board. */
const TYPE_HEADER = /^((non-?)?basic )?(creatures?|lands?|instants?|sorcer(y|ies)|artifacts?|enchantments?|planeswalkers?|battles?|spells?|other( spells)?)$/;

// "1 Sol Ring", "1x Sol Ring", "Sol Ring", "1 Sol Ring (CMM) 395 *F*", "1 Atraxa (ONC) 2 *CMDR*".
// ManaBox marked foils with a bare F until 2024: "1 Sol Ring (CMM) 395 F"
const LINE_RE = /^(?:(\d+)\s*x?\s+)?(.+?)(?:\s+\(([A-Za-z0-9]{2,6})\)(?:\s+([A-Za-z0-9★†-]+)(?:\s+([FE]))?)?)?((?:\s+\*[A-Za-z]+\*)*)\s*$/;

/** Parse a pasted decklist (Moxfield, ManaBox, Arena, MTGO or plain text). */
export function parseDecklist(text: string): ParsedLine[] {
  const out: ParsedLine[] = [];
  // `led`: a commander was listed under its heading, so what comes after an empty line is the deck, heading or not
  let board: Board = "main", led = false, about = false;
  for (const [row, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) { if (board === "commander" && led) board = "main"; about = false; continue; }
    const header = line.replace(/^\/\/\s*/, "").replace(/^#+\s*/, "").replace(/:$/, "").replace(/\s*\(\d+\)$/, "").trim().toLowerCase();
    if (SECTION_HEADERS[header]) { board = SECTION_HEADERS[header]; led = about = false; continue; }
    // "Creatures (23)", or any other heading with a count and no cards of its own
    if (TYPE_HEADER.test(header) || /^[^\d(][^(]*\(\d+\):?$/.test(line)) { if (board === "commander") board = "main"; continue; }
    // Arena starts a list with "About" and the deck's name
    if (header === "about") { about = true; continue; }
    if (about) continue;
    if (line.startsWith("//") || line.startsWith("#")) continue;
    // MTGO's .dec files: "SB: 2 Duress"
    const aside = /^SB:\s*/i.test(line), { rest, tags, categories } = splitExtras(line.replace(/^SB:\s*/i, ""));
    const m = rest.match(LINE_RE);
    if (!m) continue;
    const markers = `${m[6] || ""}${m[5] ? ` *${m[5]}*` : ""}`.toUpperCase();
    // Archidekt categories carry flags in braces: "Commander{top}", "Maybeboard{noDeck}"
    const cats = categories.map(c => ({ name: c.split("{")[0].trim(), noDeck: c.toLowerCase().includes("{nodeck}") }));
    const lineBoard: Board = markers.includes("*CMDR*") || cats.some(c => c.name.toLowerCase() === "commander") ? "commander"
      : aside || (cats.length && (cats[0].noDeck || SECTION_HEADERS[cats[0].name.toLowerCase()] === "sideboard")) ? "sideboard" : board;
    const key = [...tags, ...cats.map(c => c.name)].some(t => KEY_TAG.test(t));
    const roles = [...new Set([...tags, ...cats.map(c => c.name)].filter(t => t && !KEY_TAG.test(t) && !NOT_A_ROLE.has(t.toLowerCase())))];
    led ||= board === "commander";
    out.push({
      qty: m[1] ? parseInt(m[1], 10) : 1,
      name: m[2].trim(),
      board: lineBoard,
      set: m[3]?.toLowerCase(),
      number: m[4],
      ...(key && lineBoard !== "sideboard" ? { key: true } : {}),
      ...(roles.length ? { tags: roles } : {}),
      ...(/\*[FE]\*/.test(markers) ? { foil: true } : {}),
      row,
    });
  }
  return out;
}

interface ScryfallCard {
  id: string;
  name: string;
  type_line?: string;
  oracle_text?: string;
  cmc?: number;
  colors?: string[];
  color_identity?: string[];
  scryfall_uri?: string;
  game_changer?: boolean;
  image_uris?: { normal?: string; art_crop?: string };
  card_faces?: { name: string; type_line?: string; oracle_text?: string; colors?: string[]; image_uris?: { normal?: string; art_crop?: string } }[];
}

// Scryfall asks servers to say who they are; browsers do that themselves
const SCRYFALL_HEADERS = {
  Accept: "application/json", "Content-Type": "application/json",
  ...(typeof window === "undefined" ? { "User-Agent": "CardcaptorStuart/1.0 (+https://ccs.stuartrampy.me)" } : {}),
};

const frontImage = (c: ScryfallCard, kind: "normal" | "art_crop") =>
  c.image_uris?.[kind] ?? c.card_faces?.[0]?.image_uris?.[kind];

const sameName = (card: ScryfallCard, name: string) => {
  const n = name.toLowerCase();
  return cardKey(card.name) === cardKey(name) || card.name.toLowerCase() === n || card.card_faces?.some(f => f.name.toLowerCase() === n) === true;
};

export interface ResolveResult {
  cards: DeckCardEntry[];
  notFound: string[];
  /** Roles read from each card's rules text, for cards that end up with no tag of their own */
  autoTags: Record<string, string[]>;
  colors: string[];
  thumbnail?: string;
  commander?: string;
}

/**
 * Look the parsed lines up on Scryfall (/cards/collection, 75 per request) and build the
 * deck's cards, colors and cover art. `coverName` (commander or chosen cover card) wins
 * for the art; otherwise the first commander, then the first card.
 */
export async function resolveDecklist(lines: ParsedLine[], coverName?: string): Promise<ResolveResult> {
  const found: { line: ParsedLine; card: ScryfallCard }[] = [];
  const notFound: string[] = [];

  // Exact printings (set + collector number) first; any that miss (odd set codes from
  // Moxfield, promos) are retried by name alone.
  const lookup = async (batch: ParsedLine[], byPrinting: boolean): Promise<ParsedLine[]> => {
    const misses: ParsedLine[] = [];
    for (let i = 0; i < batch.length; i += 75) {
      const chunk = batch.slice(i, i + 75);
      const res = await fetch("https://api.scryfall.com/cards/collection", {
        method: "POST",
        headers: SCRYFALL_HEADERS,
        body: JSON.stringify({
          identifiers: chunk.map(l => (byPrinting && l.set && l.number ? { set: l.set, collector_number: l.number } : { name: askName(l.name) })),
        }),
      });
      if (!res.ok) throw new Error(`Scryfall lookup failed (HTTP ${res.status}). Try again in a minute.`);
      const data = await res.json() as { data: ScryfallCard[] };
      // Scryfall returns found cards in request order, skipping misses; match them back by name.
      const pool = [...data.data];
      for (const line of chunk) {
        const idx = pool.findIndex(c => sameName(c, line.name));
        if (idx >= 0) found.push({ line, card: pool.splice(idx, 1)[0] });
        else misses.push(line);
      }
      await new Promise(r => setTimeout(r, 550)); // Scryfall takes about two of these a second
    }
    return misses;
  };
  const printingMisses = await lookup(lines, true);
  const retry = printingMisses.filter(l => l.set && l.number);
  const nameMisses = retry.length ? await lookup(retry, false) : [];
  notFound.push(...printingMisses.filter(l => !(l.set && l.number)).map(l => l.name), ...nameMisses.map(l => l.name));

  // Merge duplicate lines of the same card on the same board
  const merged = new Map<string, DeckCardEntry>();
  for (const { line, card } of found) {
    const isCommander = line.board === "commander" || (!!coverName && sameName(card, coverName) && line.board !== "sideboard");
    const board: Board = isCommander ? "commander" : line.board;
    const key = `${board}|${card.name}`;
    const prev = merged.get(key);
    if (prev) {
      prev.qty += line.qty;
      if (line.key) prev.key = true;
      if (line.tags?.length) prev.tags = [...new Set([...(prev.tags ?? []), ...line.tags])];
      continue;
    }
    merged.set(key, {
      qty: line.qty,
      name: card.name,
      board,
      type: card.type_line?.split(" // ")[0] ?? card.card_faces?.[0]?.type_line ?? "",
      cmc: card.cmc ?? 0,
      image: frontImage(card, "normal"),
      scryfallUri: card.scryfall_uri?.split("?")[0],
      ...(isGameChanger(card.name) ? { gameChanger: true } : {}),
      ...(line.key ? { key: true } : {}),
      ...(line.tags?.length ? { tags: line.tags } : {}),
      printing: card.id,
      ...(line.foil ? { foil: true } : {}),
    });
  }
  const cards = [...merged.values()];
  const autoTags: Record<string, string[]> = {};
  for (const { card } of found) {
    if (autoTags[card.name]) continue;
    const text = card.oracle_text ?? (card.card_faces ?? []).map(f => f.oracle_text ?? "").join(" // ");
    autoTags[card.name] = autoRoles(card.type_line ?? card.card_faces?.[0]?.type_line, text);
  }

  const commanders = found.filter(f => cards.some(c => c.board === "commander" && c.name === f.card.name)).map(f => f.card);
  const colorSource = commanders.length ? commanders.flatMap(c => c.color_identity ?? [])
    : found.filter(f => f.line.board !== "sideboard").flatMap(f => f.card.color_identity ?? []);
  const colors = ["W", "U", "B", "R", "G"].filter(c => colorSource.includes(c));

  let coverCard = coverName ? found.find(f => sameName(f.card, coverName))?.card : undefined;
  if (!coverCard && coverName) coverCard = await fetchCardByName(coverName) ?? undefined;
  coverCard = coverCard ?? commanders[0] ?? found[0]?.card;

  return {
    cards,
    notFound,
    autoTags,
    colors: colors.length || !coverCard ? colors : ["W", "U", "B", "R", "G"].filter(c => (coverCard!.color_identity ?? []).includes(c)),
    thumbnail: coverCard ? frontImage(coverCard, "art_crop") : undefined,
    commander: commanders[0]?.name ?? (coverName ? coverCard?.name : undefined),
  };
}

/**
 * The cards for a deck from its decklist text, carrying over what the deck already knew: key
 * cards (plus any named in `keyCards`) and role tags. Roles come from the paste first, then the
 * deck's last version, then the card's rules text, so every card lands in a category.
 */
export async function deckFromText(text: string, opts: {
  format: string; commander?: string; previous?: DeckCardEntry[]; keyCards?: string[];
}): Promise<Omit<ResolveResult, "autoTags">> {
  const { autoTags, ...r } = await resolveDecklist(parseDecklist(text), opts.commander);
  const previous = opts.previous ?? [];
  const keyNames = new Set([...previous.filter(c => c.key).map(c => c.name), ...(opts.keyCards ?? [])].map(n => n.toLowerCase()));
  const isKey = (n: string) => keyNames.has(n.toLowerCase()) || keyNames.has(n.split(" // ")[0].toLowerCase());
  const prevTags = new Map(previous.filter(c => c.tags?.length).map(c => [c.name.toLowerCase(), c.tags!]));
  const cards = r.cards.map(c => (isKey(c.name) ? { ...c, key: true } : c)).map(c => {
    if (c.tags?.length || c.board === "commander") return c;
    const tags = prevTags.get(c.name.toLowerCase()) ?? autoTags[c.name];
    return tags?.length ? { ...c, tags } : c;
  });
  // Commander has no sideboard: a pasted Sideboard/Maybeboard section is left out
  return { ...r, cards: isCommanderDeck(opts) ? cards.filter(c => c.board !== "sideboard") : cards };
}

/** Fuzzy single-card lookup (for a cover card that isn't in the list). */
export async function fetchCardByName(name: string): Promise<ScryfallCard | null> {
  try {
    const res = await fetch(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(name)}`, { headers: SCRYFALL_HEADERS });
    return res.ok ? await res.json() as ScryfallCard : null;
  } catch {
    return null;
  }
}

export const coverArtFor = (card: ScryfallCard | null) => (card ? frontImage(card, "art_crop") : undefined);
export const colorIdentityOf = (card: ScryfallCard | null) =>
  ["W", "U", "B", "R", "G"].filter(c => (card?.color_identity ?? []).includes(c));

// Grouping for the deck page. Order matters: a card goes in the first group it matches.
export const CARD_GROUPS: { label: string; test: (type: string) => boolean }[] = [
  { label: "Creatures", test: t => /\bCreature\b/.test(t) },
  { label: "Planeswalkers", test: t => /\bPlaneswalker\b/.test(t) },
  { label: "Battles", test: t => /\bBattle\b/.test(t) },
  { label: "Lands", test: t => /\bLand\b/.test(t) },
  { label: "Instants", test: t => /\bInstant\b/.test(t) },
  { label: "Sorceries", test: t => /\bSorcery\b/.test(t) },
  { label: "Artifacts", test: t => /\bArtifact\b/.test(t) },
  { label: "Enchantments", test: t => /\bEnchantment\b/.test(t) },
  { label: "Other", test: () => true },
];

export function groupDeck(cards: DeckCardEntry[]): { label: string; cards: DeckCardEntry[]; count: number }[] {
  const groups: { label: string; cards: DeckCardEntry[]; count: number }[] = [];
  const commander = cards.filter(c => c.board === "commander");
  if (commander.length) groups.push({ label: commander.length > 1 ? "Commanders" : "Commander", cards: commander, count: commander.reduce((n, c) => n + c.qty, 0) });
  const main = cards.filter(c => c.board === "main");
  const used = new Set<DeckCardEntry>();
  for (const g of CARD_GROUPS) {
    const inGroup = main.filter(c => !used.has(c) && g.test(c.type)).sort((a, b) => a.cmc - b.cmc || a.name.localeCompare(b.name));
    inGroup.forEach(c => used.add(c));
    if (inGroup.length) groups.push({ label: g.label, cards: inGroup, count: inGroup.reduce((n, c) => n + c.qty, 0) });
  }
  const side = cards.filter(c => c.board === "sideboard");
  if (side.length) groups.push({ label: "Sideboard / Maybeboard", cards: side, count: side.reduce((n, c) => n + c.qty, 0) });
  return groups;
}

/** True when enough of the deck carries role tags for the category view to be useful. */
export function hasRoles(cards: DeckCardEntry[]): boolean {
  const main = cards.filter(c => c.board === "main");
  return main.length > 0 && main.filter(c => c.tags?.length).length >= main.length / 2;
}

/**
 * Group by role, like a Moxfield or Archidekt category view: each card under its primary
 * (first) tag. Biggest categories first; Land and untagged cards last.
 */
export function groupDeckByRole(cards: DeckCardEntry[]): { label: string; cards: DeckCardEntry[]; count: number }[] {
  const groups: { label: string; cards: DeckCardEntry[]; count: number }[] = [];
  const commander = cards.filter(c => c.board === "commander");
  if (commander.length) groups.push({ label: commander.length > 1 ? "Commanders" : "Commander", cards: commander, count: commander.reduce((n, c) => n + c.qty, 0) });
  const byRole = new Map<string, DeckCardEntry[]>();
  for (const c of cards.filter(c => c.board === "main")) {
    const role = c.tags?.[0] ?? (/Land/.test(c.type) ? "Land" : "Other");
    byRole.set(role, [...(byRole.get(role) ?? []), c]);
  }
  const last = (r: string) => (r === "Other" ? 2 : r === "Land" ? 1 : 0);
  const size = (list: DeckCardEntry[]) => list.reduce((n, c) => n + c.qty, 0);
  [...byRole.entries()]
    .sort(([a, x], [b, y]) => last(a) - last(b) || size(y) - size(x) || a.localeCompare(b))
    .forEach(([label, list]) => groups.push({ label, cards: list.sort((a, b) => a.cmc - b.cmc || a.name.localeCompare(b.name)), count: size(list) }));
  const side = cards.filter(c => c.board === "sideboard");
  if (side.length) groups.push({ label: "Sideboard / Maybeboard", cards: side, count: size(side) });
  return groups;
}

export const deckSize = (cards: DeckCardEntry[]) =>
  cards.filter(c => c.board !== "sideboard").reduce((n, c) => n + c.qty, 0);

/** A new deck's document id: its name plus a short random suffix. */
export const newDeckId = (name: string) => `${slugify(name)}-${Math.random().toString(36).slice(2, 6)}`;

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "deck";

/** Short label for a deck's external link button. */
export function linkLabel(url?: string): string {
  if (!url) return "Link";
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (host.includes("moxfield")) return "Moxfield";
    if (host.includes("archidekt")) return "Archidekt";
    if (host.includes("edhrec")) return "EDHREC";
    if (host.includes("mtggoldfish")) return "MTGGoldfish";
    return host;
  } catch {
    return "Link";
  }
}

// Commander Brackets, beta update of December 14, 2026 (Wizards of the Coast). Names as Wizards uses them.
export const BRACKETS: Record<number, string> = { 1: "Exhibition", 2: "Battlecruiser", 3: "Clash", 4: "High-Power", 5: "Unlimited" };

/** What each bracket expects, in Wizards' terms (Dec 14, 2026). */
export const BRACKET_SUMMARY: Record<number, string> = {
  1: "theme and fun first, about nine turns before anyone loses; no Game Changers, two-card combos, mass land denial or plans for more than one extra turn",
  2: "longer, incremental games, about eight turns before anyone loses; no Game Changers, two-card combos, mass land denial or plans for more than one extra turn",
  3: "more disruption, consistency and power, about seven turns; up to three Game Changers, none of them fast mana; no two-card combos, mass land denial or plans for more than one extra turn",
  4: "explosive, well-tuned decks, about five turns; up to six Game Changers, up to three of them fast mana; combos and extra turns allowed; no mass land denial",
  5: "the strongest decks you can build, cEDH included; no restrictions",
};

/** "Bracket 3 · Clash" */
export const bracketLabel = (n: number) => `Bracket ${n} · ${BRACKETS[n]}`;

/** The precon sticker's text: just the set when the deck already carries the product name
 *  ("Counter Blitz" + "Counter Blitz (FINAL FANTASY X)" -> "FINAL FANTASY X"). */
export function preconLabel(deck: Pick<Deck, "name" | "precon">): string {
  const p = (deck.precon ?? "").trim();
  const prefix = `${deck.name.trim()} (`;
  if (p.toLowerCase().startsWith(prefix.toLowerCase()) && p.endsWith(")")) return p.slice(prefix.length, -1);
  return p;
}

export const isCommanderDeck = (deck: Pick<Deck, "format">) => deck.format === "Commander" || deck.format === "Brawl";

/** The deck's Game Changers, by Wizards' current list (not the flag stored when the deck was saved). */
export const gameChangersIn = (cards: DeckCardEntry[]) =>
  cards.filter(c => c.board !== "sideboard" && isGameChanger(c.name)).map(c => c.name);

/**
 * The lowest bracket a deck's cards allow under the December 14, 2026 rules. 1 or 2 is the
 * builder's intent (theme first, or not), so a deck with nothing flagged comes back as 2.
 * - 3 (Clash): one to three Game Changers, none of them Permanent Fast Mana.
 * - 4 (High-Power): four to six Game Changers, any fast mana Game Changer (up to three),
 *   a two-card combo, or more than one extra-turn card.
 * - 5 (Unlimited): more than six Game Changers, more than three fast mana, or mass land denial.
 */
export function bracketFloor(gameChangers: string[], est?: Pick<BracketEstimate, "combos" | "extraTurns" | "massLandDenial">): number {
  const fast = gameChangers.filter(n => gameChangerCategory(n) === "Permanent Fast Mana").length;
  const twoCard = (est?.combos ?? []).some(c => c.twoCard);
  const extraTurns = est?.extraTurns.length ?? 0;
  if (gameChangers.length > 6 || fast > 3 || (est?.massLandDenial.length ?? 0) > 0) return 5;
  if (gameChangers.length > 3 || fast > 0 || twoCard || extraTurns > 1) return 4;
  return gameChangers.length > 0 ? 3 : 2;
}

/**
 * The bracket to show for a Commander deck, best evidence first:
 * 1. set by hand (or imported), as the owner intends it;
 * 2. estimated from the cards under the December 14, 2026 rules (bracketFloor): Game Changers
 *    by Wizards' current list, plus Commander Spellbook's two-card combos, extra turns and
 *    mass land denial when the deck has been checked.
 */
export function deckBracket(deck: Deck): { value: number; label: string; estimated: boolean; detail: string } | null {
  if (!isCommanderDeck(deck)) return null;
  if (deck.bracket && BRACKETS[deck.bracket]) {
    return { value: deck.bracket, label: bracketLabel(deck.bracket), estimated: false, detail: `${bracketLabel(deck.bracket)}: ${BRACKET_SUMMARY[deck.bracket]}.` };
  }
  const est = deck.bracketEstimate;
  if (!est && !deck.cards?.length) return null;
  // The current list wins over whatever was flagged when the deck was checked
  const gameChangers = deck.cards?.length ? gameChangersIn(deck.cards) : (est?.gameChangers ?? []).filter(isGameChanger);
  const banned = (est?.banned ?? []).filter(isStillBanned);
  if (banned.length) {
    return { value: 5, label: "Banned card", estimated: true, detail: `It has a card banned in Commander: ${banned.join(", ")}.` };
  }
  const value = bracketFloor(gameChangers, est);
  const reasons = bracketReasons(est ?? { combos: [], extraTurns: [], massLandDenial: [] }, gameChangers);
  const why = reasons.length ? reasons.join("; ") : "No Game Changers, two-card combos, extra turns or mass land denial found";
  const src = est ? "Estimated from the cards (combos checked with Commander Spellbook)" : "Estimated from the Game Changers alone";
  const more = value === 2
    ? (deck.precon ? " Precons are Battlecruiser unless something pushes them up." : " 1 (Exhibition) if it is built for theme over power; 3 if it plays with that much disruption and power.")
    : value === 3 ? " Could be 4 if it plays like a High-Power deck." : "";
  return { value, label: bracketLabel(value), estimated: true, detail: `${src}: ${why}.${more} Set the bracket on the deck to override.` };
}

/** What pushed a deck's bracket up, as short phrases. gameChangers defaults to the ones in the estimate. */
export function bracketReasons(est: Pick<BracketEstimate, "combos" | "extraTurns" | "massLandDenial"> & { gameChangers?: string[] }, gameChangers = est.gameChangers ?? []): string[] {
  const out: string[] = [];
  if (gameChangers.length) {
    const fast = gameChangers.filter(n => gameChangerCategory(n) === "Permanent Fast Mana");
    out.push(`Game Changer${gameChangers.length === 1 ? "" : "s"} (${gameChangers.length}): ${gameChangers.join(", ")}` + (fast.length ? `, fast mana: ${fast.join(", ")}` : ""));
  }
  const two = est.combos.filter(c => c.twoCard);
  if (two.length) out.push(`Two-card combo${two.length === 1 ? "" : "s"}: ${two.map(c => c.cards.join(" + ")).join("; ")}`);
  if (est.extraTurns.length) out.push(`Extra turns: ${est.extraTurns.join(", ")}`);
  if (est.massLandDenial.length) out.push(`Mass land denial: ${est.massLandDenial.join(", ")}`);
  return out;
}

/** Ask the server (Commander Spellbook) for a bracket estimate; null if it can't be reached. Server code passes the site's address. */
export async function requestBracketEstimate(cards: DeckCardEntry[], site = ""): Promise<BracketEstimate | null> {
  const pick = (board: Board) => cards.filter(c => c.board === board).map(c => ({ card: c.name, quantity: c.qty }));
  try {
    const res = await fetch(`${site}/api/estimate-bracket`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commanders: pick("commander"), main: pick("main") }),
    });
    if (!res.ok) return null;
    return await res.json() as BracketEstimate;
  } catch {
    return null;
  }
}

/** "Pod A, pod a, Battle Box" -> ["Pod A", "Battle Box"] */
export function parsePods(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(",")) {
    const name = raw.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

/** Plain text -> blocks: paragraphs split by blank lines; runs of "- " lines become a bullet list. */
export function textBlocks(text: string): ({ kind: "p"; text: string } | { kind: "ul"; items: string[] })[] {
  type Block = { kind: "p"; text: string } | { kind: "ul"; items: string[] };
  const out: Block[] = [];
  let para: string[] = [];
  let list: string[] = [];
  const flushPara = () => { if (para.length) { out.push({ kind: "p", text: para.join(" ") }); para = []; } };
  const flushList = () => { if (list.length) { out.push({ kind: "ul", items: list }); list = []; } };
  for (const raw of text.split(String.fromCharCode(10))) {
    const line = raw.trim();
    if (!line) { flushPara(); flushList(); continue; }
    const m = line.match(/^[-*•][ ]+(.*)$/);
    if (m) { flushPara(); list.push(m[1]); } else { flushList(); para.push(line); }
  }
  flushPara();
  flushList();
  return out;
}
