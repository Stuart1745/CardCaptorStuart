// The scanner's worker: keeps the card index and reads camera frames, so the page stays smooth.

import { colorShift } from "@/lib/scan/foil";
import { fileSize, idOf, readIndex, type IndexInfo, type ScanIndex } from "@/lib/scan/index-file";
import { Corners, Matcher, recognize, type Match } from "@/lib/scan/matcher";
import { PRINT_H, PRINT_W, comparePrintings, findDifferences, toGray, type Differences } from "@/lib/scan/printings";
import { THUMB_H, THUMB_W, straighten, type Pixels, type Quad } from "@/lib/scan/vision";

export interface ScanCard { row: number; id: string; name: string; set: string; setName: string; number: string; rarity: string; finishes: string[] }
export type Finish = "auto" | "normal" | "foil";
export type ToWorker =
  | { type: "limit"; sets: string[]; finish: Finish }
  | { type: "frame"; image: ImageBitmap };
export type FromWorker =
  | { type: "loading"; done: number; total: number }
  | { type: "ready"; count: number; built: string; sets: [string, string][] }
  | { type: "failed"; message: string }
  /** What the last frame showed. `quad` is in fractions of the frame. */
  | { type: "seen"; quad: number[] | null; name: string | null; ms: number }
  | { type: "card"; key: number; card: ScanCard; options: ScanCard[]; settled: boolean; score: number; ms: number }
  /** The printing, once the look-alikes have been compared */
  | { type: "printing"; key: number; card: ScanCard; options: ScanCard[]; chance: number }
  /** After the card has left: how much its colors shifted, with the looks it was judged on (raw 40×56 RGB) */
  | { type: "foil"; key: number; shift: number | null; looks: Uint8Array[] };

const post = (m: FromWorker, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move);
let index: ScanIndex | null = null, matcher: Matcher | null = null, corners: Corners | null = null, last: Quad | null = null, limited: Set<number> | null = null;
let settings: { sets: string[]; finish: Finish } = { sets: [], finish: "auto" };
const byArt = new Map<number, number[]>();

/** Sure enough to add a card: the match itself, and its lead over any other card */
const SURE = 0.74, LEAD = 0.1;
const WORK = 720;
const CORNERS_SIZE = 595_728;

async function load() {
  const info = await (await fetch("/scan/index.json", { cache: "no-cache" })).json() as IndexInfo;
  const cache = await caches.open("ccs-scan").catch(() => null), urls = [...info.files.map(f => `/scan/${f.file}`), `/scan/${info.corners}`];
  const sizes = [...info.files.map((_, i) => fileSize(info, i)), CORNERS_SIZE], total = sizes.reduce((a, b) => a + b);
  let done = 0;
  const files: ArrayBuffer[] = [];
  for (const [i, url] of urls.entries()) {
    const have = await (await cache?.match(url))?.arrayBuffer();
    if (have?.byteLength === sizes[i]) { files.push(have); done += have.byteLength; continue; }
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error("The card index couldn't be downloaded. Check your connection and try again.");
    const all = new Uint8Array(sizes[i]), reader = res.body.getReader();
    let at = 0;
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      if (at + r.value.length > all.length) throw new Error("The card index didn't download completely.");
      all.set(r.value, at); at += r.value.length; done += r.value.length;
      post({ type: "loading", done, total });
    }
    if (at !== all.length) throw new Error("The card index didn't download completely.");
    files.push(all.buffer);
    await cache?.put(url, new Response(all.slice())).catch(() => {});
  }
  // Older versions of the files
  for (const k of (await cache?.keys()) ?? []) if (!urls.includes(new URL(k.url).pathname)) await cache?.delete(k);
  corners = new Corners(new Float32Array(files.pop()!));
  index = readIndex(info, files);
  matcher = new Matcher(index.mean, index.project, index.vectors, info.dims, info.scale);
  info.art.forEach((a, i) => { const l = byArt.get(a); if (l) l.push(i); else byArt.set(a, [i]); });
  limit();
  post({ type: "ready", count: info.count, built: info.built, sets: info.sets.map(s => [s[0], s[1]] as [string, string]) });
}

function limit() {
  if (!index || !matcher) return;
  const { info } = index, sets = new Set(settings.sets), bits = settings.finish === "foil" ? 6 : settings.finish === "normal" ? 1 : 7;
  if (!sets.size && bits === 7) { limited = null; matcher.limit(null); return; }
  const rows: number[] = [];
  for (let i = 0; i < info.count; i++) if ((!sets.size || sets.has(info.sets[info.set[i]][0])) && Number(info.finishes[i]) & bits) rows.push(i);
  limited = new Set(rows);
  matcher.limit(Int32Array.from(rows));
}

function cardAt(row: number): ScanCard {
  const { info, ids } = index!, [set, setName] = info.sets[info.set[row]], f = Number(info.finishes[row]);
  return { row, id: idOf(ids, row), name: info.names[info.name[row]], set, setName, number: info.number[row], rarity: info.rarity[row], finishes: [f & 1 && "nonfoil", f & 2 && "foil", f & 4 && "etched"].filter(Boolean) as string[] };
}

// --- Look-alikes ---
const pictures = new Map<number, Promise<Float32Array | null>>();
function picture(row: number) {
  let p = pictures.get(row);
  if (!p) {
    const id = idOf(index!.ids, row);
    p = fetch(`https://cards.scryfall.io/normal/front/${id[0]}/${id[1]}/${id}.jpg`).then(r => r.blob()).then(b => createImageBitmap(b, { resizeWidth: PRINT_W, resizeHeight: PRINT_H, resizeQuality: "high" })).then(b => {
      const c = new OffscreenCanvas(PRINT_W, PRINT_H).getContext("2d", { willReadFrequently: true })!;
      c.drawImage(b, 0, 0);
      return toGray(c.getImageData(0, 0, PRINT_W, PRINT_H).data, 4);
    }).catch(() => { pictures.delete(row); return null; });
    pictures.set(row, p);
    if (pictures.size > 80) pictures.delete(pictures.keys().next().value!);
  }
  return p;
}

// --- Frames ---
interface Current { key: number; art: number; name: number; misses: number; looks: Uint8Array[]; votes: Map<number, number>; rows: number[]; compares: number; best: number; diff?: { rows: number[]; d: Differences } }
let current: Current | null = null, waiting: { name: number; seen: number; since: number } | null = null, keys = 0, comparing = false;
let small: OffscreenCanvasRenderingContext2D | null = null;

function pixels(image: ImageBitmap, width: number): Pixels {
  const w = Math.min(width, image.width), h = Math.round((image.height * w) / image.width);
  if (!small || small.canvas.width !== w || small.canvas.height !== h) small = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!;
  small.drawImage(image, 0, 0, w, h);
  return small.getImageData(0, 0, w, h);
}

/** Printings this could be: the same picture, about as good a match, and inside the limits */
function lookAlikes(e: Float32Array, best: Match): number[] {
  const rows = (byArt.get(index!.info.art[best.card]) ?? [best.card]).filter(r => !limited || limited.has(r));
  return rows.map(r => ({ r, s: matcher!.score(e, r) })).filter(x => x.s > best.score - 0.09).sort((a, b) => b.s - a.s).slice(0, 8).map(x => x.r);
}

function leave() {
  if (current) post({ type: "foil", key: current.key, shift: colorShift(current.looks), looks: current.looks });
  current = null;
}

async function frame(image: ImageBitmap) {
  if (!matcher || !index || !corners) { image.close(); return; }
  const t = performance.now(), p = pixels(image, WORK), { info } = index;
  const sight = recognize(p, matcher, corners, last), best = sight?.matches[0];
  const other = best && sight.matches.find(m => info.name[m.card] !== info.name[best.card]);
  const good = !!best && best.score > SURE && (!other || best.score - other.score > LEAD);
  last = good ? sight!.quad : null;
  const name = good ? info.name[best.card] : null;
  const ms = performance.now() - t;
  post({ type: "seen", quad: good ? sight!.quad.map((v, i) => v / (i % 2 ? p.height : p.width)) : null, name: name === null ? null : info.names[name], ms });

  if (current && name !== current.name) { if (++current.misses >= 4) leave(); }
  if (!good || name === null) { if (!best || best.score < 0.5) waiting = null; image.close(); return; }
  const thumb = straighten(p, sight!.quad, THUMB_W, THUMB_H, 3);

  if (current?.name === name) {
    current.misses = 0;
    if (current.looks.length < 14) current.looks.push(thumb);
  } else if (waiting?.name === name) {
    // Seen twice in a row: that's the card
    if (current) leave();
    const rows = lookAlikes(sight!.embedding, best);
    current = { key: ++keys, art: info.art[best.card], name, misses: 0, looks: [thumb], votes: new Map(), rows, compares: 0, best: best.card };
    post({ type: "card", key: current.key, card: cardAt(best.card), options: rows.map(cardAt), settled: rows.length === 1, score: best.score, ms: performance.now() - waiting.since });
    waiting = null;
  } else { waiting = { name, seen: 1, since: t }; image.close(); return; }

  // Look-alikes: compare on up to four looks and add the evidence up
  const c = current!;
  if (c.rows.length > 1 && c.compares < 4 && !comparing) {
    comparing = true;
    try {
      const sharp = pixels(image, 1080), k = sharp.width / p.width;
      const mine = toGray(straighten(sharp, sight!.quad.map(v => v * k) as Quad, PRINT_W, PRINT_H, 2), 3);
      if (!c.diff) {
        const all = await Promise.all(c.rows.map(picture));
        c.diff = { rows: c.rows.filter((_, i) => all[i]), d: findDifferences(all.filter(a => a !== null)) };
      }
      const { rows, d } = c.diff;
      if (rows.length > 1) {
        comparePrintings(mine, d).forEach((v, i) => c.votes.set(rows[i], (c.votes.get(rows[i]) ?? 0) + Math.log(v + 1e-3)));
        c.compares++;
        // Looks at the same card repeat each other's mistakes, so four count as two
        const top = Math.max(...c.votes.values()), e = rows.map(r => Math.exp((c.votes.get(r)! - top) / Math.sqrt(c.compares))), sum = e.reduce((a, b) => a + b, 0);
        const order = rows.map((r, i) => ({ r, v: e[i] / sum })).sort((a, b) => b.v - a.v);
        post({ type: "printing", key: c.key, card: cardAt(order[0].r), options: order.map(o => cardAt(o.r)), chance: order[0].v });
      }
    } finally { comparing = false; }
  }
  image.close();
}

let queue = Promise.resolve();
self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === "limit") { settings = m; limit(); waiting = null; }
  else queue = queue.then(() => frame(m.image)).catch(err => { console.error(err); post({ type: "seen", quad: null, name: null, ms: 0 }); });
};
load().catch(e => post({ type: "failed", message: e instanceof Error ? e.message : "The scanner couldn't start." }));
