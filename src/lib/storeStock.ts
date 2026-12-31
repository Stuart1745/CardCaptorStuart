// Reading what a local store on Shopify has for sale (lib/server/storeSearch.ts looks it up), and picking
// the copies that would do for a card.

import type { Grade } from "@/lib/storePrices";
import type { PrintRef, Want } from "@/lib/wants";

/** users/{uid}/settings/shop: the owner's local store */
export interface Shop { name: string; /** Host name of its online store */ domain: string }
/** How long a price or stock from the catalog may be shown: its rules say ten minutes */
export const SHELF_MINUTES = 10;

/** A product as the search gives it */
export interface Listing {
  title: string; url?: string; handle?: string;
  variants?: { /** Its number in the store's cart */ id?: string; url?: string; /** Condition and finish */ title?: string; price?: { amount: number; currency: string }; availability?: { available?: boolean; running_low?: boolean } }[];
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&amp;/g, "&").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Collector numbers as stores write them: "007", "15/101" */
const plainNumber = (n: string) => n.toLowerCase().replace(/\/.*$/, "").replace(/^.*-/, "").replace(/^0+(?=\d)/, "").trim();
const FOIL = /(?<!non[- ]?)\bfoil|\betched\b/i;
const NOT_PLAYED = /art series|art card|world champ|oversized|gold border|collector'?s'? edition|\bproxy\b/i;
const FOREIGN = /\b(japanese|german|french|italian|spanish|portuguese|russian|korean|chinese)\b/i;

/** "Meren (Extended Art) [CMM - 445]": the card's name, its set and number, and what is in brackets. Old listings have only a set: "Sol Ring [3ED]". */
export function readTitle(title: string): { name: string; set: string; number: string; notes: string } | null {
  const m = /^(.+?)\s*\[\s*([^\]]+?)(?:\s+-\s+([^\]]+?))?\s*\]/.exec(title);
  if (!m) return null;
  let name = m[1].trim(), notes = "";
  for (let p; (p = /^(.+?)\s*\(([^()]*)\)$/.exec(name)); name = p[1]) notes = `${p[2]} ${notes}`;
  return { name, set: m[2].trim(), number: (m[3] ?? "").trim(), notes: notes.trim() };
}

/** Sets that stores call something else than Scryfall does */
const SET: Record<string, string> = { list: "plst" };

/** How a store writes a condition: "Near Mint Foil", "LP", "Light Play" */
const gradeOf = (s: string): Grade | undefined => (/near mint|\bnm\b/i.test(s) ? "NM" : /light|slight|excellent|\b[ls]p\b/i.test(s) ? "LP" : /moderate|very good|\bmp\b/i.test(s) ? "MP" : /heav|\bhp\b/i.test(s) ? "HP" : /damage|poor|\bdm?g?\b/i.test(s) ? "DM" : undefined);

/** A copy for sale: "CMM #445, Near Mint" */
export interface ShelfCopy { usd: number; t: string; u: string; q: number; set: string; number: string; foil: boolean; c?: Grade; v?: string }

/** Every copy on the shelf that would do for a card, whatever its condition */
export function copiesOnShelf(want: Pick<Want, "n" | "only" | "some" | "not" | "f">, listings: Listing[], domain: string): ShelfCopy[] {
  const names = new Set([plain(want.n), plain(want.n.split(" // ")[0])]);
  const out: ShelfCopy[] = [];
  for (const l of listings) {
    const t = readTitle(l.title);
    if (!t || !(names.has(plain(t.name)) || names.has(plain(t.name.split("//")[0]))) || NOT_PLAYED.test(l.title) || FOREIGN.test(l.title)) continue;
    const set = SET[t.set.toLowerCase()] ?? t.set.toLowerCase();
    const is = (p: PrintRef) => p.s.toLowerCase() === set && plainNumber(p.cn) === plainNumber(t.number);
    if (want.only ? !is(want.only) : want.some?.length ? !want.some.some(is) : want.not?.some(p => is(p) || (!t.number && p.s.toLowerCase() === set))) continue;
    for (const v of l.variants ?? []) {
      const grade = v.title && v.title !== "Default Title" ? v.title : "", foil = FOIL.test(t.notes) || FOIL.test(grade), usd = (v.price?.amount ?? 0) / 100;
      if (v.availability?.available !== true || v.price?.currency !== "USD" || !(usd > 0) || FOREIGN.test(grade)) continue;
      if ((want.f === "foil" && !foil) || (want.f === "normal" && foil)) continue;
      const c = gradeOf(grade);
      // It only says whether there are many: the cart shows it when there aren't enough
      out.push({ usd, t: [t.number ? `${t.set} #${t.number}` : t.set, t.notes, grade].filter(Boolean).join(", "), u: linkTo(v.url ?? l.url, l.handle, domain), q: v.availability.running_low ? 1 : 4, set, number: plainNumber(t.number), foil, ...(c ? { c } : {}), ...(v.id ? { v: v.id } : {}) });
    }
  }
  return out;
}

/** The listing's page, only ever on the store's own site. Its address is used as it was given: the catalog's rules ask for that. */
function linkTo(url: string | undefined, handle: string | undefined, domain: string): string {
  try { const u = new URL(url ?? ""); if (u.protocol === "https:" && (u.hostname === domain || u.hostname.endsWith(".myshopify.com"))) return u.href; } catch { /* no address given */ }
  return handle ? `https://${domain}/products/${encodeURIComponent(handle)}` : `https://${domain}`;
}

/** The host name in what was typed or pasted, or null when it isn't a site's address */
export function hostOf(typed: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(typed.trim()) ? typed.trim() : `https://${typed.trim()}`), h = u.hostname.toLowerCase();
    return !u.port && !u.username && /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(h) && !/\.(local|localhost|internal|test|example)$/.test(h) ? h : null;
  } catch { return null; }
}
