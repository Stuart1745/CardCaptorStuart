// The scanner's worker: keeps the card index and reads camera frames, so the page stays smooth.

import { colorShift } from "@/lib/scan/foil";
import { MARKED_SINCE, foilFrom, markBox, readMark, type Mark } from "@/lib/scan/foil-mark";
import { Landing } from "@/lib/scan/landing";
import { fileSize, idOf, readIndex, type IndexInfo, type ScanIndex } from "@/lib/scan/index-file";
import { Corners, GUIDE, Matcher, cardShape, recognize, trust, type Match } from "@/lib/scan/matcher";
import { PRINT_H, PRINT_W, comparePrintings, findDifferences, toGray, type Differences } from "@/lib/scan/printings";
import { inPicks, type Boxes, type SetEntry } from "@/lib/scan/sets";
import { THUMB_H, THUMB_W, homography, straighten, type Pixels, type Quad } from "@/lib/scan/vision";

export interface ScanCard { row: number; id: string; name: string; set: string; setName: string; number: string; rarity: string; finishes: string[] }
export type Finish = "auto" | "normal" | "foil";
export type ToWorker =
  | { type: "limit"; sets: string[]; finish: Finish }
  | { type: "frame"; image: ImageBitmap }
  /** The screen was tapped, which shakes the phone */
  | { type: "touched" };
export type FromWorker =
  | { type: "loading"; done: number; total: number }
  | { type: "ready"; count: number; built: string; sets: SetEntry[]; boxes: Boxes; ms: number; downloaded: number }
  | { type: "failed"; message: string }
  /** What the last frame showed. `quad` is in fractions of the frame. */
  | { type: "seen"; quad: number[] | null; name: string | null; ms: number }
  | { type: "card"; key: number; card: ScanCard; options: ScanCard[]; settled: boolean; score: number; ms: number;
      /** For the usage log: the next best card and its score, and the time since the card before it left */
      next: string | null; nextScore: number; gap: number;
      /** The same card again, noticed as it landed on the last one */
      landed: boolean;
      /** Hard to read, so it may be another card */
      doubt: boolean }
  /** This card has been seen well enough: the next one can go down */
  | { type: "done"; key: number; ms: number }
  /** The printing, once the look-alikes have been compared */
  | { type: "printing"; key: number; card: ScanCard; options: ScanCard[]; chance: number; looks: number; ms: number }
  /** Foil or not, read off the card's bottom line, and what each look said. Not `sure`: too few looks before the card left. */
  | { type: "mark"; key: number; foil: boolean; sure: boolean; marks: Mark[]; ms: number }
  /** After the card has left: how much its colors shifted, with the looks it was judged on (raw 40×56 RGB) */
  | { type: "foil"; key: number; shift: number | null; looks: Uint8Array[] }
  /** For the usage log: how the last few seconds of frames went */
  | { type: "stats"; frames: number; read: number; weak: number; unclear: number; nothing: number; ms: number; slowest: number; light: number; glare: number; detail: number }
  /** A card has been in view for a while and isn't recognized: the nearest one and its score */
  | { type: "stuck"; key: string; secs: number; score: number; near: string | null; nextScore: number }
  /** What the camera saw (JPEG), for a card or a stuck moment with a card in view, to try the scanner again on real pictures */
  | { type: "photo"; key: string; photo: Uint8Array }
  | { type: "error"; message: string };

const post = (m: FromWorker, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move);
let index: ScanIndex | null = null, matcher: Matcher | null = null, corners: Corners | null = null, last: Quad | null = null, limited: Set<number> | null = null;
let settings: { sets: string[]; finish: Finish } = { sets: [], finish: "auto" };
const byArt = new Map<number, number[]>();

/** Times in a row a card must be seen before it is added */
const SEEN = { clear: 2, likely: 3, doubtful: 5 };
const WORK = 720;
const CORNERS_SIZE = 595_728;

async function load() {
  const info = await (await fetch("/scan/index.json", { cache: "no-cache" })).json() as IndexInfo;
  const cache = await caches.open("ccs-scan").catch(() => null), urls = [...info.files.map(f => `/scan/${f.file}`), `/scan/${info.corners}`];
  const sizes = [...info.files.map((_, i) => fileSize(info, i)), CORNERS_SIZE], total = sizes.reduce((a, b) => a + b);
  const began = performance.now();
  let done = 0, downloaded = 0;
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
      all.set(r.value, at); at += r.value.length; done += r.value.length; downloaded += r.value.length;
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
  post({ type: "ready", count: info.count, built: info.built, sets: info.sets, boxes: info.boxes ?? {}, ms: performance.now() - began, downloaded });
}

function limit() {
  if (!index || !matcher) return;
  const { info } = index, picks = settings.sets, inSets = inPicks(info, picks), bits = settings.finish === "foil" ? 6 : settings.finish === "normal" ? 1 : 7;
  if (!picks.length && bits === 7) { limited = null; matcher.limit(null); return; }
  const rows: number[] = [];
  for (let i = 0; i < info.count; i++) if ((!picks.length || inSets(i)) && Number(info.finishes[i]) & bits) rows.push(i);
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
interface Current { key: number; art: number; name: number; misses: number; looks: Uint8Array[]; votes: Map<number, number>; rows: number[]; compares: number; best: number; since: number; done: boolean; views: Float32Array[];
  /** What each look at the foil mark said, and what they add up to. `tries` counts the looks where it couldn't be read, too; no more are needed once `foil` is known. */
  marks: Mark[]; tries: number; foil: boolean | null; quad: Quad; diff?: { rows: number[]; d: Differences } }
let current: Current | null = null, waiting: { name: number; seen: number; since: number; quad: Quad } | null = null, keys = 0;
const landing = new Landing(), LOOKS = 4;
let touched = -1e9;
let small: OffscreenCanvasRenderingContext2D | null = null;

function pixels(image: ImageBitmap, width: number): Pixels {
  const w = Math.min(width, image.width), h = Math.round((image.height * w) / image.width);
  if (!small || small.canvas.width !== w || small.canvas.height !== h) small = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!;
  small.drawImage(image, 0, 0, w, h);
  return small.getImageData(0, 0, w, h);
}

/** Cards from before 2014 have no foil mark, and some printings come one way only */
const marked = (row: number) => index!.info.sets[index!.info.set[row]][2] >= MARKED_SINCE;
const comesAs = (row: number, foil: boolean) => (Number(index!.info.finishes[row]) & (foil ? 6 : 1)) > 0;
const MOST_TRIES = 14, WAIT_LOOKS = 5;

/** The corner of the card with the foil mark, as sharp as the camera has it */
let corner: OffscreenCanvasRenderingContext2D | null = null;
function lookAtMark(c: Current, image: ImageBitmap, quad: Quad, k: number) {
  c.tries++;
  const q = quad.map(v => v * k) as Quad, h = homography(q, 1, 1), [u, v, w, t] = markBox;
  const at = [[u, v], [u + w, v], [u + w, v + t], [u, v + t]].map(([x, y]) => { const z = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / z, (h[3] * x + h[4] * y + h[5]) / z]; });
  const x0 = Math.max(0, Math.floor(Math.min(...at.map(p => p[0]))) - 2), y0 = Math.max(0, Math.floor(Math.min(...at.map(p => p[1]))) - 2);
  const x1 = Math.min(image.width, Math.ceil(Math.max(...at.map(p => p[0]))) + 2), y1 = Math.min(image.height, Math.ceil(Math.max(...at.map(p => p[1]))) + 2);
  if (x1 - x0 < 20 || y1 - y0 < 12) return;
  if (!corner || corner.canvas.width < x1 - x0 || corner.canvas.height < y1 - y0) corner = new OffscreenCanvas(x1 - x0 + 40, y1 - y0 + 40).getContext("2d", { willReadFrequently: true })!;
  corner.drawImage(image, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
  const m = readMark(corner.getImageData(0, 0, x1 - x0, y1 - y0), q.map((n, i) => n - (i % 2 ? y0 : x0)) as Quad);
  if (m) c.marks.push(m);
  c.foil = foilFrom(c.marks);
  if (c.foil === null) return;
  post({ type: "mark", key: c.key, foil: c.foil, sure: true, marks: c.marks, ms: performance.now() - c.since });
  judge(c, true);
}

/** Printings this could be: the same picture, about as good a match, and inside the limits */
function lookAlikes(e: Float32Array, best: Match): number[] {
  const rows = (byArt.get(index!.info.art[best.card]) ?? [best.card]).filter(r => !limited || limited.has(r));
  return rows.map(r => ({ r, s: matcher!.score(e, r) })).filter(x => x.s > best.score - 0.09).sort((a, b) => b.s - a.s).slice(0, 8).map(x => x.r);
}

function leave() {
  if (current) finished(current);
  if (current && current.foil === null) {
    const foil = foilFrom(current.marks, true);
    if (foil !== null) post({ type: "mark", key: current.key, foil, sure: false, marks: current.marks, ms: performance.now() - current.since });
  }
  if (current) post({ type: "foil", key: current.key, shift: colorShift(current.looks), looks: current.looks });
  current = null;
  gap = null;
  landing.reset();
}

// --- For the usage log ---
const STATS_EVERY = 5000, STUCK_AFTER = 2500, MOST_STUCK = 40, PHOTO_W = 480, PHOTO_H = 800;
let stats = { since: 0, read: 0, weak: 0, unclear: 0, nothing: 0, times: [] as number[], light: 0, glare: 0, detail: 0, measured: 0 };
/** The time without a card, since the last one left */
/** `look`: when to check again whether a card is there */
let gap: { since: number; last: number; look: number; told: boolean } | null = null, stuck = 0;

function count(kind: "read" | "weak" | "unclear" | "nothing", ms: number, p: Pixels, now: number) {
  if (now - stats.since > STATS_EVERY * 2) stats = { since: now, read: 0, weak: 0, unclear: 0, nothing: 0, times: [], light: 0, glare: 0, detail: 0, measured: 0 };
  stats[kind]++; stats.times.push(ms);
  if (stats.times.length % 8 === 1) {
    // Brightness, blown-out spots and fine detail (low when blurred), from a sprinkling of the middle
    let light = 0, glare = 0, detail = 0, n = 0;
    for (let y = p.height >> 2; y < (p.height * 3) >> 2; y += 6) for (let x = p.width >> 2; x < (p.width * 3) >> 2; x += 6) {
      const i = (y * p.width + x) * 4, g = p.data[i + 1];
      light += g; if (g > 250) glare++; detail += Math.abs(g - p.data[i + 9]); n++;
    }
    stats.light += light / n; stats.glare += glare / n; stats.detail += detail / n; stats.measured++;
  }
  if (now - stats.since < STATS_EVERY) return;
  const { read, weak, unclear, nothing, measured, light, glare, detail } = stats, times = stats.times.sort((a, b) => a - b);
  post({ type: "stats", frames: times.length, read, weak, unclear, nothing, ms: times[times.length >> 1], slowest: times[times.length - 1], light: light / measured, glare: glare / measured, detail: detail / measured });
  stats.since = 0;
}

const photoOf = (key: string, image: ImageBitmap, v: Quad, s: number) =>
  photo(key, image, ((v[0] + v[2] + v[4] + v[6]) / 4) * s, ((v[1] + v[3] + v[5] + v[7]) / 4) * s, Math.hypot(v[2] - v[0], v[3] - v[1]) * s);

/** Keep a picture of the card with a little around it, laid out like the guide on screen so it can be scanned again */
function photo(key: string, image: ImageBitmap, x: number, y: number, cardWidth: number) {
  const w = cardWidth / GUIDE, h = (w * PHOTO_H) / PHOTO_W, canvas = new OffscreenCanvas(PHOTO_W, PHOTO_H);
  canvas.getContext("2d")!.drawImage(image, x - w / 2, y - h / 2, w, h, 0, 0, PHOTO_W, PHOTO_H);
  void canvas.convertToBlob({ type: "image/jpeg", quality: 0.75 }).then(b => b.arrayBuffer()).then(b => { const a = new Uint8Array(b); post({ type: "photo", key, photo: a }, [a.buffer]); }).catch(() => {});
}

async function frame(image: ImageBitmap) {
  if (!matcher || !index || !corners) { image.close(); return; }
  const t = performance.now(), p = pixels(image, WORK), { info } = index;
  const sight = recognize(p, matcher, corners, last), best = sight?.matches[0];
  const other = best && sight.matches.find(m => info.name[m.card] !== info.name[best.card]);
  const how = best ? trust(best.score, other ? best.score - other.score : null) : null, good = !!best && !!how && how !== "doubtful";
  last = good ? sight!.quad : null;
  let name = good ? info.name[best.card] : null;
  const ms = performance.now() - t;
  post({ type: "seen", quad: good ? sight!.quad.map((v, i) => v / (i % 2 ? p.height : p.width)) : null, name: name === null ? null : info.names[name], ms });
  count(good ? "read" : !best || best.score < 0.5 ? "nothing" : best.score <= 0.74 ? "weak" : "unclear", ms, p, t);
  if (current) gap = null;
  else {
    // A pause (a dialog, another app) isn't time spent looking
    if (!gap || t - gap.last > 1500) gap = { since: t, last: t, look: t + STUCK_AFTER, told: false };
    gap.last = t;
    const secs = (t - gap.since) / 1000;
    // Something nearly recognized, or a long wait. Only with a card in view: an empty table isn't being stuck, and a picture must never be of the room
    if (!good && !gap.told && stuck < MOST_STUCK && t > gap.look && ((best?.score ?? 0) > 0.5 || secs > 6)) {
      gap.look = t + STUCK_AFTER;
      const card = cardShape(p, corners);
      if (card) {
        gap.told = true;
        post({ type: "stuck", key: `s${++stuck}`, secs, score: best?.score ?? 0, near: best ? info.names[info.name[best.card]] : null, nextScore: other?.score ?? 0 });
        photoOf(`s${stuck}`, image, card, image.width / p.width);
      }
    }
  }

  let landed = false;
  if (t - touched < 800) landing.reset();
  else if (current && landing.see(p, name === current.name ? sight!.quad : null)) {
    // Another copy of it: start over as a new card. It has already held still, so once more is enough.
    leave();
    landed = true;
    waiting = { name: name!, seen: 1, since: t, quad: sight!.quad };
  }
  if (current && name !== current.name) { if (++current.misses >= 4) leave(); }
  // Not while the last card may still be there, and only when a card is there: an empty table can look a bit like one
  if (how === "doubtful" && (!current || current.misses > 1)) name = info.name[best!.card];
  if (!best || !how || name === null) { if (!best || best.score < 0.5) waiting = null; image.close(); return; }
  const thumb = straighten(p, sight!.quad, THUMB_W, THUMB_H, 3);

  if (current?.name === name) {
    current.misses = 0;
    if (current.looks.length < 14) current.looks.push(thumb);
  } else if (waiting?.name === name && ++waiting.seen >= SEEN[how] && (how !== "doubtful" || cardShape(p, corners))) {
    // Seen often enough in a row: that's the card
    const wait = gap ? t - gap.since : 0;
    if (current) leave();
    const rows = lookAlikes(sight!.embedding, best);
    current = { key: ++keys, art: info.art[best.card], name, misses: 0, looks: [thumb], votes: new Map(), rows, compares: 0, best: best.card, since: t, done: false, views: [], marks: [], tries: 0, foil: null, quad: waiting.quad };
    post({ type: "card", key: current.key, card: cardAt(best.card), options: rows.map(cardAt), settled: rows.length === 1, score: best.score, ms: performance.now() - waiting.since, next: other ? info.names[info.name[other.card]] : null, nextScore: other?.score ?? 0, gap: wait, landed, doubt: how === "doubtful" });
    photoOf(String(current.key), image, sight!.quad, image.width / p.width);
    waiting = null;
  } else { if (waiting?.name !== name) waiting = { name, seen: 1, since: t, quad: sight!.quad }; else waiting.quad = sight!.quad; image.close(); return; }

  // Look-alikes: keep four looks. Once those are in, the next card can go down; comparing can finish after.
  const c = current!;
  if (c.rows.length > 1 && c.views.length < LOOKS) {
    const sharp = pixels(image, 1080), k = sharp.width / p.width;
    c.views.push(toGray(straighten(sharp, sight!.quad.map(v => v * k) as Quad, PRINT_W, PRINT_H, 2), 3));
    if (c.views.length === 1) void Promise.all(c.rows.map(picture)).then(all => {
      c.diff = { rows: c.rows.filter((_, i) => all[i]), d: findDifferences(all.filter(a => a !== null)) };
      judge(c);
    }).catch(broke);
    judge(c);
  }
  const needed = c.rows.some(marked) && c.foil === null;
  const wide = Math.hypot(sight!.quad[2] - sight!.quad[0], sight!.quad[3] - sight!.quad[1]), still = sight!.quad.every((v, i) => Math.abs(v - c.quad[i]) < wide * 0.03);
  c.quad = sight!.quad;
  if (needed && still && c.tries < MOST_TRIES) lookAtMark(c, image, sight!.quad, image.width / p.width);
  // The mark is worth a moment's wait, but not a long one: it can be covered, or too blurred
  if ((c.rows.length === 1 || c.views.length === LOOKS) && (c.foil !== null || !needed || c.looks.length > WAIT_LOOKS)) finished(c);
  image.close();
}

/** Compare the looks that haven't been, and add the evidence up. `again`: the foil mark was read, which rules some printings out. */
function judge(c: Current, again = false) {
  if (!c.diff || c.diff.rows.length < 2 || (c.compares === c.views.length && !again) || !c.views.length) return;
  const { rows, d } = c.diff;
  for (; c.compares < c.views.length; c.compares++) comparePrintings(c.views[c.compares], d).forEach((v, i) => c.votes.set(rows[i], (c.votes.get(rows[i]) ?? 0) + Math.log(v + 1e-3)));
  // Looks at the same card repeat each other's mistakes, so four count as two
  const top = Math.max(...c.votes.values()), can = rows.map(r => c.foil === null || comesAs(r, c.foil)), any = can.some(Boolean), e = rows.map((r, i) => (any && !can[i] ? 0 : Math.exp((c.votes.get(r)! - top) / Math.sqrt(c.compares)))), sum = e.reduce((a, b) => a + b, 0);
  const order = rows.map((r, i) => ({ r, v: e[i] / sum })).sort((a, b) => b.v - a.v);
  post({ type: "printing", key: c.key, card: cardAt(order[0].r), options: order.map(o => cardAt(o.r)), chance: order[0].v, looks: c.compares, ms: performance.now() - c.since });
}

/** Everything needed from this card has been seen */
function finished(c: Current) {
  if (c.done) return;
  c.done = true;
  post({ type: "done", key: c.key, ms: performance.now() - c.since });
}

const broke = (err: unknown) => { console.error(err); post({ type: "error", message: err instanceof Error ? `${err.message}\n${err.stack ?? ""}`.slice(0, 1200) : String(err) }); };
let queue = Promise.resolve();
self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === "limit") { settings = m; limit(); waiting = null; }
  else if (m.type === "touched") touched = performance.now();
  else queue = queue.then(() => frame(m.image)).catch(err => { broke(err); post({ type: "seen", quad: null, name: null, ms: 0 }); });
};
load().catch(e => post({ type: "failed", message: e instanceof Error ? e.message : "The scanner couldn't start." }));
