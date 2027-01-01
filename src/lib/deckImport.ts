// Bringing decks in from other apps: what they export as text, as a file, or by a link (/decks/brew, "A list").
// ManaBox has no way for a site to read a deck by its link, and its terms close it to programs, so its decks
// come as the text or file its own Export makes. No network here.

import Papa from "papaparse";
import type { ParsedLine } from "./decks";

/** A deck as it came in, before its cards are looked up */
export interface Incoming { name: string; text: string }
/** Where the site keeps what a phone shared with it until the page is open */
export const SHARED_KEY = "ccs-shared-decks";
export const MOST_FILES = 20, MOST_LINES = 600, MOST_TEXT = 200_000;

/** A table with cards, as ManaBox, Moxfield and Archidekt export them, as the lines of a decklist. Anything else as it is. */
export function asList(text: string): string {
  const top = text.replace(/^\uFEFF/, "").trimStart().split("\n", 1)[0];
  if (!/\bname\b/i.test(top) || !/\b(quantity|count)\b/i.test(top) || !/[,;\t]/.test(top)) return text.replace(/^\uFEFF/, "");
  const rows = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, "").trim(), { header: true, skipEmptyLines: true, transformHeader: h => h.trim().toLowerCase() }).data;
  return rows.flatMap(r => {
    const name = r.name?.trim(), code = (r["set code"] ?? r["edition code"] ?? r.edition ?? r.set)?.trim(), number = r["collector number"]?.trim(), foil = (r.foil ?? r.finish)?.trim().toLowerCase();
    // Moxfield's "Edition" is the set's code; elsewhere a column of that name can hold its full name
    const set = code && /^[a-z0-9]{2,6}$/i.test(code) ? code : "", groups = (r.categories ?? r.category)?.replace(/[[\]]/g, "").trim();
    return name ? [`${parseInt(r.quantity ?? r.count, 10) || 1} ${name}${set ? ` (${set})${number ? ` ${number}` : ""}` : ""}${foil === "foil" || foil === "true" ? " *F*" : foil === "etched" ? " *E*" : ""}${groups ? ` [${groups}]` : ""}`] : [];
  }).join("\n");
}
/** The deck's name from its file's: "Krenko_goblins (1).txt" */
export const nameFrom = (file: string) => file.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/\s*\(\d+\)$/, "").replace(/[_\s]+/g, " ").trim().slice(0, 80);
/** What Arena's exports call the deck */
export const nameIn = (text: string) => text.match(/^\s*About\s*\r?\n\s*Name (.+)/i)?.[1].trim().slice(0, 80) ?? "";

/** A link that was given instead of a list: alone, or with the few words an app shares it with */
export function linkIn(text: string): string | null {
  const rows = text.split(/\r?\n/).filter(l => l.trim());
  return rows.length <= 4 ? text.match(/https?:\/\/[^\s<>"]+/i)?.[0] ?? (rows.length === 1 && /^(www\.)?(archidekt\.com|moxfield\.com|manabox\.app)\/\S+$/i.test(rows[0].trim()) ? rows[0].trim() : null) : null;
}
/** What to do about a link this site can't read; null for one it can try */
export function linkHelp(link: string): string | null {
  if (/manabox\.app/i.test(link)) return "ManaBox doesn't let other sites read a deck by its link. In ManaBox, open the deck, tap the three dots, choose Export, and bring in that file or its text.";
  if (/moxfield\.com/i.test(link)) return "Moxfield doesn't let other sites read its decks. On the deck's page choose Export, copy the list, and paste it here.";
  return /archidekt\.com/i.test(link) ? null : "Only Archidekt decks can be brought in by link. For any other site, paste the list.";
}

/** Who leads, when no line says so: many apps put the commander alone at the top, or alone at the end. Its card still has to be one that can lead. */
export function aloneIn(lines: ParsedLine[]): string[] {
  if (lines.some(l => l.board === "commander")) return [];
  const blocks: ParsedLine[][] = [];
  for (const l of lines) { const last = blocks.at(-1); if (last && l.row - last.at(-1)!.row === 1) last.push(l); else blocks.push([l]); }
  return blocks.length < 2 ? [] : [blocks[0], blocks.at(-1)!].flatMap(b => (b.length === 1 && b[0].qty === 1 ? [b[0].name] : []));
}
