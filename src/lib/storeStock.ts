// Watching one local store's online shelf for cards on the want list. Any store on Shopify can be
// watched: each has a product search made for programs (lib/server/storeWatch.ts asks it). Here:
// reading its listings, picking the ones that would do, and deciding what is news.

import type { Grade } from "@/lib/storePrices";
import type { PrintRef, Want } from "@/lib/wants";

/** users/{uid}/settings/shop: which store, and what to say */
export interface Shop { name: string; /** Host name of its online store */ domain: string; /** "any": when a wanted card comes in. "price": only at my price or less, for cards that have one */ when: "any" | "price" }

/** What the store has of a wanted card. Without `usd`, it had none when last looked. */
export interface Shelf {
  /** When it was last looked for (ISO) */
  at: string;
  /** The cheapest copy that would do */
  usd?: number;
  /** Which one: "CMM #445, Near Mint" */
  t?: string;
  /** Its page */
  u?: string;
  /** How many listings would do */
  n?: number;
  /** Day it was last told about */
  told?: string;
  /** It is at the wanted price, and that has been said */
  hit?: boolean;
}

/** A product as the store's search gives it (UCP catalog) */
export interface Listing {
  title: string; url?: string; handle?: string;
  variants?: { /** Its number in the store's cart */ id?: string; /** Copies, when the store says */ q?: number; title?: string; price?: { amount: number; currency: string }; availability?: { available?: boolean } }[];
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&amp;/g, "&").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Collector numbers as stores write them: "007", "15/101" */
const plainNumber = (n: string) => n.toLowerCase().replace(/\/.*$/, "").replace(/^.*-/, "").replace(/^0+(?=\d)/, "").trim();
const FOIL = /(?<!non[- ]?)\bfoil|\betched\b/i;
const NOT_PLAYED = /art series|art card|world champ|oversized|gold border|collector'?s'? edition|\bproxy\b/i;
const FOREIGN = /\b(japanese|german|french|italian|spanish|portuguese|russian|korean|chinese)\b/i;

/** "Meren (Extended Art) [CMM - 445]": the card's name, its set and number, and what is in brackets */
export function readTitle(title: string): { name: string; set: string; number: string; notes: string } | null {
  const m = /^(.+?)\s*\[\s*([^\]]+?)\s+-\s+([^\]]+?)\s*\]/.exec(title);
  if (!m) return null;
  let name = m[1].trim(), notes = "";
  for (let p; (p = /^(.+?)\s*\(([^()]*)\)$/.exec(name)); name = p[1]) notes = `${p[2]} ${notes}`;
  return { name, set: m[2].trim(), number: m[3].trim(), notes: notes.trim() };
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
    if (want.only ? !is(want.only) : want.some?.length ? !want.some.some(is) : want.not?.some(is)) continue;
    for (const v of l.variants ?? []) {
      const grade = v.title && v.title !== "Default Title" ? v.title : "", foil = FOIL.test(t.notes) || FOIL.test(grade), usd = (v.price?.amount ?? 0) / 100;
      if (v.availability?.available !== true || v.price?.currency !== "USD" || !(usd > 0) || FOREIGN.test(grade)) continue;
      if ((want.f === "foil" && !foil) || (want.f === "normal" && foil)) continue;
      const c = gradeOf(grade), q = v.q ?? 1;
      if (q > 0) out.push({ usd, t: [`${t.set} #${t.number}`, t.notes, grade].filter(Boolean).join(", "), u: linkTo(l, domain), q, set, number: plainNumber(t.number), foil, ...(c ? { c } : {}), ...(v.id ? { v: v.id } : {}) });
    }
  }
  return out;
}

/** The cheapest copy on the shelf that would do for a want */
export function onShelf(want: Pick<Want, "n" | "only" | "some" | "not" | "f">, listings: Listing[], domain: string): Pick<Shelf, "usd" | "t" | "u" | "n"> | null {
  const all = copiesOnShelf(want, listings, domain);
  if (!all.length) return null;
  const { usd, t, u } = all.reduce((a, b) => (b.usd < a.usd ? b : a));
  return { usd, t, u, n: all.length };
}

/** The listing's page, only ever on the store's own site */
function linkTo(l: Listing, domain: string): string {
  try { const u = new URL(l.url ?? ""); if (u.protocol === "https:" && (u.hostname === domain || u.hostname.endsWith(".myshopify.com"))) return `https://${domain}${u.pathname}`; } catch { /* no address given */ }
  return l.handle ? `https://${domain}/products/${encodeURIComponent(l.handle)}` : `https://${domain}`;
}

/** Selling out and coming back within this many days isn't news */
const QUIET_DAYS = 3;

/** A want after a look at the shelf. `news` when it came in, or dropped to the wanted price while in stock. */
export function shelved(want: Pick<Want, "target" | "shop">, found: Pick<Shelf, "usd" | "t" | "u" | "n"> | null, now: string, when: Shop["when"] = "any"): { shop: Shelf; news: boolean } {
  const was = want.shop, day = now.slice(0, 10), told = was?.told ? { told: was.told } : {};
  if (!found) return { shop: { at: now, ...told }, news: false };
  const { target } = want, usd = found.usd!, there = target !== undefined && usd <= target, hit = there || (!!was?.hit && usd <= target! * 1.05);
  const recent = !!was?.told && Date.parse(day) - Date.parse(was.told) < QUIET_DAYS * 86_400_000;
  const cameIn = was?.usd === undefined && !recent && (there || when === "any" || target === undefined), dropped = there && was?.usd !== undefined && !was.hit;
  const news = cameIn || dropped;
  return { shop: { at: now, ...found, ...(news ? { told: day } : told), ...(hit ? { hit } : {}) }, news };
}

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export interface InStock { n: string; usd: number; t: string; target?: number }

/** The notification for cards the store has */
export function stockAlert(name: string, cards: InStock[]): { title: string; body: string } {
  if (cards.length === 1) {
    const [c] = cards;
    return { title: `${name} has ${c.n}`, body: `${money(c.usd)} (${c.t}).${c.target === undefined ? "" : ` Your price is ${money(c.target)}.`}` };
  }
  const more = cards.length - 3;
  return { title: `${name} has ${cards.length} cards you want`, body: `${cards.slice(0, 3).map(c => `${c.n} ${money(c.usd)}`).join(", ")}${more > 0 ? `, and ${more} more` : ""}` };
}

/** The host name in what was typed or pasted, or null when it isn't a site's address */
export function hostOf(typed: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(typed.trim()) ? typed.trim() : `https://${typed.trim()}`), h = u.hostname.toLowerCase();
    return !u.port && !u.username && /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(h) && !/\.(local|localhost|internal|test|example)$/.test(h) ? h : null;
  } catch { return null; }
}
