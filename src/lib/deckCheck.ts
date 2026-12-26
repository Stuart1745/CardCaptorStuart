// Deck checks: is the deck ready to play? Its size, cards that aren't legal in its format, extra copies,
// cards outside the commander's colors, and the tokens it makes. Used by the deck page and the MCP tools.
//
// What the cards say comes from Scryfall, by the exact printing. `canLead` and the extra-copy rule were
// compared with all of Scryfall's is:commander and "a deck can have" cards (2026-12-26).

import { cardIdent } from "./cardPrices";
import type { Deck, DeckCardEntry } from "./decks";
import { isStillBanned } from "./gameChangers";

interface Face { name: string; type_line?: string; oracle_text?: string; power?: string; toughness?: string; colors?: string[]; image_uris?: { normal?: string } }
/** The parts of a Scryfall card the checks read */
export interface FactCard extends Omit<Face, "name"> {
  id: string; name: string; oracle_id?: string; set?: string; released_at?: string; scryfall_uri?: string; border_color?: string; oversized?: boolean; set_type?: string;
  color_identity?: string[]; legalities?: Record<string, string>; card_faces?: Face[];
  all_parts?: { id: string; component: string; name: string; type_line: string }[];
}
export type Facts = Map<string, FactCard>;
type Get = (ids: string[]) => Promise<Facts>;

const COLORS = ["W", "U", "B", "R", "G"], COLOR_NAME: Record<string, string> = { W: "white", U: "blue", B: "black", R: "red", G: "green" };
const NUMBER: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const list = new Intl.ListFormat("en-US");
export const colorWords = (colors: string[]) => (colors.length ? list.format(COLORS.filter(c => colors.includes(c)).map(c => COLOR_NAME[c])) : "colorless");

interface Rules { size: number; exact: boolean; copies: number; legal: string | null; commander: boolean; sideboard?: number }
/** What a format asks for; null when it has no rules of its own */
export function rulesFor(format: string, size = 100): Rules | null {
  if (format === "Commander") return { size: 100, exact: true, copies: 1, legal: "commander", commander: true };
  // Brawl is 100 cards; Standard Brawl is the same with 60
  if (format === "Brawl") return { size: size <= 60 ? 60 : 100, exact: true, copies: 1, legal: size <= 60 ? "standardbrawl" : "brawl", commander: true };
  if (format === "Limited") return { size: 40, exact: false, copies: Infinity, legal: null, commander: false };
  if (["Standard", "Pioneer", "Modern", "Legacy", "Pauper"].includes(format)) return { size: 60, exact: false, copies: 4, legal: format.toLowerCase(), commander: false, sideboard: 15 };
  return null;
}
const inDeck = (cards: DeckCardEntry[]) => cards.filter(c => c.board !== "sideboard").reduce((n, c) => n + c.qty, 0);
/** Cards missing (below 0) or too many (above 0); 0 when the size is right or the format doesn't say. */
export function sizeOff(deck: Pick<Deck, "format" | "cards">): number {
  const n = inDeck(deck.cards ?? []), r = rulesFor(deck.format, n);
  return !r || !n ? 0 : n < r.size ? n - r.size : r.exact ? n - r.size : 0;
}

const words = (c: FactCard) => c.oracle_text ?? (c.card_faces ?? []).map(f => f.oracle_text ?? "").join("\n");
const typeOf = (c: FactCard) => c.type_line ?? c.card_faces?.[0]?.type_line ?? "";
const front = (c: FactCard) => typeOf(c).split(" // ")[0];

/** Whether a card can be a commander. A Background can, beside one that chooses it. */
export function canLead(c: FactCard, format = "Commander"): boolean {
  const t = words(c), type = front(c);
  // Grist is a creature everywhere but on the battlefield
  if (/can be your commander/.test(t) || /isn.t on the battlefield, it.s an? .*creature/.test(t)) return true;
  if (!type.includes("Legendary")) return false;
  return /Creature|Background/.test(type) || (/Vehicle|Spacecraft/.test(type) && (c.power ?? c.card_faces?.[0]?.power) !== undefined) || (format === "Brawl" && type.includes("Planeswalker"));
}
/** Whether two cards can be commanders together */
export function canPair(a: FactCard, b: FactCard): boolean {
  const kind = (c: FactCard) => words(c).match(/^(?:Partner(?:—[^(\n]+)?|Friends forever)(?= *(?:\(|$))/m)?.[0].replace("Partner—", "").trim().toLowerCase();
  const names = (x: FactCard, y: FactCard) => words(x).includes(`Partner with ${y.name.split(" // ")[0]}`);
  const with_ = (x: FactCard, y: FactCard) => (/^Choose a Background/m.test(words(x)) && front(y).includes("Background")) || (/^Doctor.s companion/m.test(words(x)) && /Time Lord Doctor$/.test(front(y)));
  return (!!kind(a) && kind(a) === kind(b)) || names(a, b) || with_(a, b) || with_(b, a);
}
/** How many copies a card itself allows; undefined when it says nothing */
export function ownLimit(c: FactCard): number | undefined {
  if (/\bBasic\b/.test(front(c))) return Infinity;
  const m = words(c).match(/A deck can have (?:(any number of)|up to (\w+)) cards named/);
  return m ? (m[1] ? Infinity : NUMBER[m[2]] ?? Infinity) : undefined;
}

export interface CheckProblem { title: string; detail: string; cards: { name: string; note?: string }[] }
export interface TokenNeed {
  id: string; name: string;
  /** "1/1 red", "emblem" */
  about: string;
  /** What it can do, on one line */
  text: string;
  image?: string; uri?: string;
  /** The cards that make it */
  from: string[];
}
export interface DeckCheck {
  problems: CheckProblem[];
  /** Worth knowing, but nothing to fix */
  notes: string[];
  /** What was found to be in order */
  fine: string[];
  tokens: TokenNeed[];
  /** Counters and dice, with how many cards use each */
  extras: { name: string; cards: number }[];
}

const idOf = (c: DeckCardEntry) => { const i = cardIdent(c); return "id" in i ? i.id : null; };
/** Helper cards that are only reminders, or stand for something else in the list */
const REMINDER = /checklist|^foretell$|^on an adventure$|^plot|poison counter|^substitute|^double-faced/i;
const isPiece = (p: { component: string; name: string; type_line: string }) => p.component === "token" || (/^(Card|Emblem|Dungeon)\b/.test(p.type_line) && !REMINDER.test(p.name));

/** What Scryfall knows about a deck's cards, then about the tokens they make. */
export async function factsFor(cards: DeckCardEntry[], get: Get): Promise<Facts> {
  const facts = await get([...new Set(cards.map(idOf).filter(i => i !== null))]);
  const pieces = [...new Set([...facts.values()].flatMap(c => (c.all_parts ?? []).filter(p => p.id !== c.id && isPiece(p)).map(p => p.id)))].filter(i => !facts.has(i));
  // Without the tokens, the deck itself can still be checked
  return pieces.length ? new Map([...facts, ...await get(pieces).catch(() => new Map() as Facts)]) : facts;
}

const COUNTERS = /(\+1\/\+1|[-−–]1\/[-−–]1|energy|poison|experience|rad|stun|shield|finality|charge|time|oil|lore|quest|verse|fade|age|level|flying|indestructible|lifelink|deathtouch|trample|menace|vigilance|hexproof|first strike) counters?\b/gi;
function extrasOf(deck: Deck, facts: Facts): DeckCheck["extras"] {
  const seen = new Map<string, number>();
  for (const c of deck.cards.filter(c => c.board !== "sideboard")) {
    const f = facts.get(idOf(c) ?? ""), t = f ? words(f) : "", here = new Set<string>();
    for (const m of t.matchAll(COUNTERS)) here.add(`${m[1].toLowerCase().replace(/[−–]/g, "-")} counters`);
    if (t.includes("{E}")) here.add("energy counters");
    if (/\bToxic \d|\bInfect\b/i.test(t)) here.add("poison counters");
    if (/\bflip (a|two|three|\w+) coins?\b|\bflips? a coin\b/i.test(t)) here.add("a coin");
    for (const m of t.matchAll(/\broll (?:a|an|one|two|\w+) (d\d+|six-sided|planar)/gi)) here.add(m[1].toLowerCase() === "six-sided" ? "a six-sided die" : m[1].toLowerCase() === "planar" ? "a planar die" : `a ${m[1].toLowerCase()}`);
    for (const h of here) seen.set(h, (seen.get(h) ?? 0) + 1);
  }
  return [...seen].map(([name, cards]) => ({ name, cards })).sort((a, b) => b.cards - a.cards || a.name.localeCompare(b.name));
}

function tokensOf(deck: Deck, facts: Facts): TokenNeed[] {
  const all = new Map<string, TokenNeed>();
  for (const c of deck.cards.filter(c => c.board !== "sideboard")) {
    const f = facts.get(idOf(c) ?? "");
    for (const p of f?.all_parts ?? []) {
      const t = p.id !== f!.id && isPiece(p) ? facts.get(p.id) : undefined;
      if (!t) continue;
      // The same token has many printings, and one identity
      const key = t.oracle_id ?? t.id, had = all.get(key);
      if (had) { if (!had.from.includes(c.name)) had.from.push(c.name); continue; }
      const face = t.card_faces?.[0], power = t.power ?? face?.power, colors = t.colors ?? face?.colors ?? [], type = typeOf(t);
      all.set(key, {
        id: t.id, name: t.name.replace(/ (Token|Emblem)$/, ""), from: [c.name], text: words(t).replace(/\s*\n\s*/g, " ").trim(),
        about: type.startsWith("Emblem") ? "emblem" : [power !== undefined && `${power}/${t.toughness ?? face?.toughness}`, power !== undefined && colorWords(colors)].filter(Boolean).join(" "),
        image: t.image_uris?.normal ?? face?.image_uris?.normal, uri: t.scryfall_uri?.split("?")[0],
      });
    }
  }
  return [...all.values()].sort((a, b) => b.from.length - a.from.length || a.name.localeCompare(b.name));
}

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Check a deck with what `factsFor` found. `today` is YYYY-MM-DD. */
export function checkDeck(deck: Deck, facts: Facts, today: string): DeckCheck {
  const cards = deck.cards ?? [], size = inDeck(cards), r = rulesFor(deck.format, size), off = sizeOff(deck);
  const out: DeckCheck = { problems: [], notes: [], fine: [], tokens: tokensOf(deck, facts), extras: extrasOf(deck, facts) };
  if (!r || !size) return out;
  const fact = (c: DeckCardEntry) => facts.get(idOf(c) ?? ""), problem = (title: string, detail: string, names: CheckProblem["cards"] = []) => { out.problems.push({ title, detail, cards: names }); };
  const known = cards.filter(fact), unknown = cards.length - known.length;

  if (off) problem(off < 0 ? `${s(-off, "card")} short` : `${s(off, "card")} too many`, r.exact ? `A ${deck.format} deck has exactly ${r.size} cards, counting the commander. This one has ${size}.` : `A ${deck.format} deck needs at least ${r.size} cards. This one has ${size}.`);
  else out.fine.push(s(size, "card"));
  const side = cards.filter(c => c.board === "sideboard").reduce((n, c) => n + c.qty, 0);
  if (r.sideboard && side > r.sideboard) problem(`${s(side - r.sideboard, "card")} too many in the sideboard`, `A sideboard holds up to ${r.sideboard} cards. This one has ${side}.`);

  if (r.legal) {
    // Gold borders, oversized cards and the like: the card may be fine, this copy of it isn't for tournaments
    const odd = known.filter(c => { const f = fact(c)!; return f.oversized || f.border_color === "gold" || f.set_type === "memorabilia"; });
    const not = known.filter(c => !odd.includes(c)).map(c => ({ c, f: fact(c)!, is: fact(c)!.legalities?.[r.legal!] ?? "legal" }))
      .filter(({ c, is }) => is !== "legal" && is !== "restricted" && !(is === "banned" && r.legal === "commander" && !isStillBanned(c.name)));
    const soon = not.filter(({ f, is }) => is === "not_legal" && (f.released_at ?? "") > today), banned = not.filter(x => x.is === "banned"), rest = not.filter(x => x.is !== "banned" && !soon.includes(x));
    const name = r.legal === "standardbrawl" ? "Standard Brawl" : deck.format;
    if (banned.length) problem(`Banned in ${name}`, "Take out:", banned.map(({ c }) => ({ name: c.name })));
    if (rest.length) problem(`Not legal in ${name}`, `${s(rest.length, "card")} can't be played in this format:`, rest.map(({ c }) => ({ name: c.name })));
    if (soon.length) problem("Not out yet", `Legal in ${name} once released:`, soon.map(({ c, f }) => ({ name: c.name, note: day(f.released_at!) })));
    if (odd.length) out.notes.push(`${list.format(odd.map(c => c.name))}: this printing isn't allowed in tournaments (gold border, oversized or a collector's piece).`);
    if (!not.length && known.length && !unknown) out.fine.push(`all legal in ${name}`);
  }

  if (r.commander) {
    const lead = cards.filter(c => c.board === "commander"), leads = lead.map(fact).filter(f => f !== undefined);
    if (!lead.length) problem("No commander", `A ${deck.format} deck needs one. Put it under a "Commander" line in the decklist.`);
    else if (leads.length === lead.length) {
      const cant = lead.filter(c => !canLead(fact(c)!, deck.format));
      if (cant.length) problem("Can't be a commander", "It has to be a legendary creature, or a card that says it can be your commander:", cant.map(c => ({ name: c.name })));
      else if (lead.length > 2 || lead.some(c => c.qty > 1)) problem("Too many commanders", "A deck has one commander, or two that can be partners:", lead.map(c => ({ name: c.name })));
      else if (lead.length === 2 ? !canPair(leads[0], leads[1]) : front(leads[0]).includes("Background")) problem(lead.length === 2 ? "These can't be commanders together" : "A Background can't lead alone", "Two commanders need partner or a similar ability that matches:", lead.map(c => ({ name: c.name })));
      const colors = [...new Set(leads.flatMap(f => f.color_identity ?? []))];
      // These take a color of their choice before the game
      const free = lead.filter(c => /^(The Prismatic Piper|Faceless One|Clara Oswald)$/.test(c.name)).length;
      const outside = known.filter(c => c.board !== "sideboard").map(c => ({ name: c.name, more: (fact(c)!.color_identity ?? []).filter(x => !colors.includes(x)) })).filter(c => c.more.length);
      if (outside.length && new Set(outside.flatMap(c => c.more)).size > free) problem("Outside your commander's colors", `${lead.length > 1 ? "They are" : `${lead[0].name.split(" // ")[0]} is`} ${colorWords(colors)}, so these don't fit:`, outside.map(c => ({ name: c.name, note: colorWords(c.more) })));
      else if (!unknown) out.fine.push("all in your commander's colors");
    }
  }

  if (r.copies < Infinity) {
    const count = new Map<string, { n: number; most: number }>();
    for (const c of known) { const had = count.get(c.name); count.set(c.name, { n: (had?.n ?? 0) + c.qty, most: ownLimit(fact(c)!) ?? r.copies }); }
    const extra = [...count].filter(([, x]) => x.n > x.most);
    if (extra.length) problem("Too many copies", r.copies === 1 ? "Only one of each card, apart from basic lands and cards that say otherwise:" : `At most ${r.copies} of each card, counting the sideboard:`, extra.map(([name, x]) => ({ name, note: x.most === r.copies ? `${x.n} copies` : `${x.n} copies, up to ${x.most} allowed` })));
    else if (!unknown) out.fine.push("no extra copies");
  }
  if (unknown) out.notes.push(`${s(unknown, "card")} couldn't be looked up, so ${unknown === 1 ? "it wasn't" : "they weren't"} checked.`);
  return out;
}
