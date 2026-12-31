// Pieces the MCP tools share.
import type { CallToolResult } from "@modelcontextprotocol/server";
import type { ContentNotes } from "@/lib/contentNotes";
import type { Deck } from "@/lib/decks";
import { SITE } from "../oauth";
import { getDoc, listDocs, type Doc } from "../firestore";

/** Who is calling: the owner's account and the app they connected. */
export interface Caller { uid: string; app: string }

export const text = (...lines: (string | false | null | undefined)[]): CallToolResult =>
  ({ content: [{ type: "text", text: lines.filter(l => typeof l === "string").join("\n") }] });

export const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
export const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
export const OVERWRITE = { ...WRITE, destructiveHint: true };

export const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Chicago", year: "numeric", month: "short", day: "numeric" }) : "unknown");
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** One of the site's own APIs, through its public address so answers come from the CDN cache when they can. */
export async function siteApi<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${SITE}${path}`, {
    ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    cache: "no-store", signal: AbortSignal.timeout(60000),
  });
  const data = await res.json().catch(() => null) as (T & { error?: string }) | null;
  if (!res.ok || !data) throw new Error(data?.error ?? `The site answered ${res.status}. Try again in a minute.`);
  return data;
}

// Leaves out each deck's cards and text: they are most of its size
const SUMMARY = ["name", "format", "commander", "colors", "bracket", "bracketEstimate", "pods", "precon", "description", "link", "updatedAt", "apart"];
export const deckSummaries = async () => (await listDocs<Omit<Deck, "id">>("decks", SUMMARY)).map(d => ({ ...d.data, id: d.id, cards: d.data.cards ?? [] }) as Deck);

/** A deck by ID, or by its exact name. */
export async function findDeck(idOrName: string): Promise<{ deck: Deck; updateTime: string }> {
  const wanted = idOrName.trim();
  const wrap = (d: Doc<Omit<Deck, "id">>) => ({ deck: { ...d.data, id: d.id, cards: d.data.cards ?? [], colors: d.data.colors ?? [] } as Deck, updateTime: d.updateTime });
  const direct = /^[\w-]{1,80}$/.test(wanted) ? await getDoc<Omit<Deck, "id">>(`decks/${wanted}`) : null;
  if (direct) return wrap(direct);
  const named = (await deckSummaries()).filter(d => d.name.trim().toLowerCase() === wanted.toLowerCase());
  const doc = named.length === 1 ? await getDoc<Omit<Deck, "id">>(`decks/${named[0].id}`) : null;
  if (doc) return wrap(doc);
  throw new Error(named.length > 1 ? `${named.length} decks are named "${wanted}". Use the ID: ${named.map(d => d.id).join(", ")}.` : `No deck "${wanted}". list_decks shows every deck and its ID.`);
}

// --- Scryfall ---

export interface ScryCard {
  id: string; name: string; type_line?: string; mana_cost?: string; cmc?: number; oracle_text?: string; power?: string; toughness?: string; loyalty?: string;
  set: string; collector_number: string; rarity: string; scryfall_uri: string; released_at?: string;
  prices?: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null };
  card_faces?: { name: string; mana_cost?: string; type_line?: string; oracle_text?: string; power?: string; toughness?: string }[];
}
const SCRYFALL = { "User-Agent": "CardcaptorStuart/1.0 (+https://ccs.stuartrampy.me)", Accept: "application/json", "Content-Type": "application/json" };

export async function scryfallSearch(q: string, order: string, page: number): Promise<{ total: number; more: boolean; cards: ScryCard[] }> {
  const res = await fetch(`https://api.scryfall.com/cards/search?${new URLSearchParams({ q, order, page: String(page) })}`, { headers: SCRYFALL, cache: "no-store", signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => null) as { data?: ScryCard[]; total_cards?: number; has_more?: boolean; details?: string } | null;
  if (res.status === 404) return { total: 0, more: false, cards: [] };
  if (res.status === 429) throw new Error("Scryfall is rate-limiting the site. Wait a minute and try again.");
  if (!res.ok || !data?.data) throw new Error(`Scryfall refused the search: ${data?.details ?? `HTTP ${res.status}`}`);
  return { total: data.total_cards ?? data.data.length, more: !!data.has_more, cards: data.data };
}

/** Exact printings by Scryfall ID, 75 to a request. */
export async function scryfallPrintings(ids: string[]): Promise<Map<string, ScryCard>> {
  const out = new Map<string, ScryCard>();
  for (let i = 0; i < ids.length; i += 75) {
    if (i) await new Promise(r => setTimeout(r, 550));
    const res = await fetch("https://api.scryfall.com/cards/collection", {
      method: "POST", headers: SCRYFALL, body: JSON.stringify({ identifiers: ids.slice(i, i + 75).map(id => ({ id })) }), cache: "no-store", signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) break; // prices are a bonus; the list is still worth returning
    for (const c of ((await res.json()) as { data: ScryCard[] }).data) out.set(c.id, c);
  }
  return out;
}

/** Content warnings as the site shows them: card names only. Never fails the tool that asks. */
export async function warningsText(notes: Promise<ContentNotes>, kind: "box" | "deck"): Promise<string> {
  const n = await notes.catch(() => null);
  if (!n) return "Content warnings: couldn't be loaded just now.";
  if (!n.checked) return "Content warnings: this set hasn't been checked.";
  if (!n.warnings.length) return "Content warnings: none found in the card art.";
  return [
    "## Content warnings",
    ...n.warnings.map(w => `- ${w.label} (${w.cards.length}): ${w.cards.join("; ")}`),
    `${kind === "box" ? "Cards these packs can hold; any one pack has only a few. " : ""}Most come from how Scryfall's volunteers tag card art, so some will be missing.`,
  ].join("\n");
}

/** Just the labels, for a list. */
export const warningLabels = (n: ContentNotes) => (n.checked ? (n.warnings.length ? n.warnings.map(w => w.label).join(", ") : "none found") : "not checked");
