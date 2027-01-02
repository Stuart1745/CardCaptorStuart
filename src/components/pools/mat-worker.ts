// Reads a photo of a whole pool laid out on a mat (lib/scan/mat.ts), away from the page so it stays smooth.
// Everything happens on this device: the photo isn't sent anywhere.

import type { IndexInfo, ScanIndex } from "@/lib/scan/index-file";
import { idOf } from "@/lib/scan/index-file";
import { Titles, readMat, type MatCard } from "@/lib/scan/mat";
import { Matcher, type Corners } from "@/lib/scan/matcher";
import { inPicks, type Boxes, type SetEntry } from "@/lib/scan/sets";
import type { Pixels } from "@/lib/scan/vision";
import { cardOf, loadIndex } from "../scan/loadIndex";
import type { ScanCard } from "../scan/worker";

/** A card on the mat. `quad` is its corners in fractions of the photo, `sure` is off when it's only a guess. */
export interface OnMat { card: ScanCard; quad: number[]; sure: boolean; column: number }
export type ToMat = { type: "sets"; picks: string[] } | { type: "photo"; image: ImageBitmap; /** Cards in a column, when each is a pack */ each: number | null };
export type FromMat =
  | { type: "loading"; what: "index" | "pictures"; done: number; total: number }
  | { type: "index"; sets: SetEntry[]; boxes: Boxes }
  /** The cards that can be in the photo. `missing`: how many have no picture, so can't be read when covered. */
  | { type: "ready"; cards: ScanCard[]; missing: number }
  | { type: "found"; cards: OnMat[]; done: boolean; ms: number }
  | { type: "failed"; message: string };

const post = (m: FromMat) => (self as unknown as Worker).postMessage(m);
/** Width of the pictures titles are cut from, and the longest side of the photo as it's read */
const SMALL = 146, LONG = 1000, AT_ONCE = 8, MOST = 1500;
let info: IndexInfo, index: ScanIndex, corners: Corners, matcher: Matcher, titles: Titles | null = null, asked = 0;
const began = loadIndex((done, total) => post({ type: "loading", what: "index", done, total })).then(got => {
  ({ info, index, corners } = got);
  matcher = new Matcher(index.mean, index.project, index.vectors, info.dims, info.scale);
  post({ type: "index", sets: info.sets, boxes: info.boxes ?? {} });
});

async function picture(row: number, cache: Cache | null): Promise<Pixels | null> {
  const id = idOf(index.ids, row), url = `https://cards.scryfall.io/small/front/${id[0]}/${id[1]}/${id}.jpg`;
  try {
    const had = await cache?.match(url), r = had ?? await fetch(url);
    if (!r.ok) return null;
    if (!had) await cache?.put(url, r.clone()).catch(() => {});
    const b = await createImageBitmap(await r.blob()), c = new OffscreenCanvas(SMALL, Math.round((SMALL * b.height) / b.width)).getContext("2d", { willReadFrequently: true })!;
    c.drawImage(b, 0, 0, c.canvas.width, c.canvas.height); b.close();
    return c.getImageData(0, 0, c.canvas.width, c.canvas.height);
  } catch { return null; }
}

async function limit(picks: string[]) {
  await began;
  const turn = ++asked, test = inPicks(info, picks), rows: number[] = [], cache = await caches.open("ccs-mat").catch(() => null);
  titles = null;
  for (let i = 0; i < info.count; i++) if (test(i)) rows.push(i);
  if (!picks.length || rows.length > MOST) return post({ type: "failed", message: "Pick just the set you opened. Reading a whole mat needs to know which cards it can be." });
  if (!rows.length) return post({ type: "failed", message: "The scanner doesn't have that set's cards yet. New sets are added once their pictures are out, so try again in a day or two." });
  matcher.limit(Int32Array.from(rows));
  const got: { row: number; picture: Pixels }[] = []; let next = 0, done = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < rows.length && turn === asked) { const row = rows[next++], p = await picture(row, cache); if (p) got.push({ row, picture: p }); if (++done % 10 === 0) post({ type: "loading", what: "pictures", done, total: rows.length }); }
  }));
  if (turn !== asked) return;
  if (got.length < rows.length / 2) return post({ type: "failed", message: "The pictures of the set's cards couldn't be downloaded. Check your connection and pick the set again." });
  // In order, so the same photo always reads the same
  titles = new Titles(got.sort((a, b) => a.row - b.row));
  post({ type: "ready", cards: rows.map(r => cardOf(index, r)), missing: rows.length - got.length });
}

function read(image: ImageBitmap, each: number | null) {
  const t = performance.now(), k = Math.min(1, LONG / Math.max(image.width, image.height)), w = Math.round(image.width * k), h = Math.round(image.height * k);
  const c = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!;
  c.imageSmoothingQuality = "high"; c.drawImage(image, 0, 0, w, h); image.close();
  if (!titles) return post({ type: "failed", message: "Pick the set first." });
  const show = (l: MatCard[]) => l.map((f): OnMat => ({ card: cardOf(index, f.row), quad: f.quad.map((v, i) => v / (i % 2 ? h : w)), sure: f.sure, column: f.column }));
  const found = readMat(c.getImageData(0, 0, w, h), matcher, corners, titles, r => info.name[r], l => post({ type: "found", cards: show(l), done: false, ms: performance.now() - t }), each);
  post({ type: "found", cards: show(found), done: true, ms: performance.now() - t });
}

const failed = (e: unknown) => post({ type: "failed", message: e instanceof Error && /index/.test(e.message) ? e.message : "The photo couldn't be read. Try again, or update Chrome if it keeps happening." });
self.onmessage = (e: MessageEvent<ToMat>) => { try { if (e.data.type === "photo") read(e.data.image, e.data.each); else limit(e.data.picks).catch(failed); } catch (err) { failed(err); } };
began.catch(failed);
