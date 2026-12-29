// Foil or not, read off the card. Since 2014 the bottom line says "HOB • EN" on a normal card and
// "HOB ★ EN" on a foil one, always in the same letters, the same size, at the same place. So: find
// "EN" and the brush after it, then see whether a star or a dot fits better in front of it.
// On photos of the owner's first 87 scans it told every foil from every normal card, but for two looks
// blurred by a moving card: hence foilFrom, which wants several that agree.

import { straighten, type Pixels, type Quad } from "./vision";

/** The first day cards had the mark (Magic 2015) */
export const MARKED_SINCE = "2014-07-18";

/** "EN" and most of the brush, white on black, at 10 pixels a millimeter (the average of 45 card pictures) */
const EN_W = 34, EN_H = 18, EN = "AwQFBQQFBAICAwQEBQUEBAMDAwQFBQUFBQUFBQUFBQUFBAUGBQUFBQYGBgYFBQUFBQUFBgUFBQUFBQUFBQUFBQUFBQUFBQUFBAQEBAQEBAUFBQQFBQUFBQUEBQUFBQUFBQUFBQUDBQUEAgABAQAAAQIDBQIBAAMFBQQCAQIEBQUFBQUFBQQEBwUED1uLj5COj5BXBQItgFQHAwUDO4Q0AAQFBQUFBQUCFnwFAh2q/PX29/b3mggBXOzdQwACAXbuZgADBQQFBQUFACbcBAMerfJcQEdHSSUCA1/x/80gAAF89GcAAwUFBQUFBQEk4gUDHq7mIwAAAAAAAwNf7+j2oxkAe/RnAAMFBAUFBQUAJOIFAx6u8X1lZWVRDwMDYO6Wr/J9Dnr0aAADBQUFBQUFACbkBAMerf/9/fv70iwBA2DveDfR2lV58mgAAwUFBQUFBQAn5AQDHq30e2JmZ1QTAwNf734KWeLCrfRnAAMFBQUFBQUAJuMFAx6u5iQBAwMCAAQCYO9+BxCA8ff/ZQADBQUFBQUEACblBQMfsO1YOzw8PCIBA2HwfwcBH5z8/2IAAwUFBQUFBQEjyQUDH67/+Pj49/eeCAFf7IIIAwM0u/tnAAQGBQUFBQUDEUwFAxFfjpCRkpGRWwUBMYBHBQQEBUOHPAAEBQUFBQUFBQUHBQQEBQYGBQYGBgQDBAQGBAMFBQMCBwQEBQUFBQUFBQUFBQUFBQQDAwMDAwMEBQUEAwQFBQUFBAMEBQUFBQUFBQUFBQUFBQUFBQYFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUF";

/** The part of the card looked at, in tenths of a millimeter (a card is 630 by 880). It runs past the bottom edge, because the outline can be a little off. */
const X = 58, Y = 812, W = 76, H = 88, CARD_W = 630, CARD_H = 880;
/** Room for the mark in front of the letters, and how much of the letters is compared with it */
const FRONT = 11, BEHIND = 13, MARK_W = FRONT + BEHIND;
/** Sharpness to try: a camera is never as sharp as the print */
const BLURS = [0.7, 1.3, 2];

interface Patch { w: number; h: number; v: Float32Array }

function blur({ w, h, v }: Patch, by: number): Patch {
  const r = Math.ceil(by * 2.5), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * by * by))), sum = k.reduce((a, b) => a + b), mid = new Float32Array(v.length), out = new Float32Array(v.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) if (x + i >= 0 && x + i < w) s += v[y * w + x + i] * k[i + r]; mid[y * w + x] = s / sum; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) if (y + i >= 0 && y + i < h) s += mid[(y + i) * w + x] * k[i + r]; out[y * w + x] = s / sum; }
  return { w, h, v: out };
}
/** Ready to compare: the average taken out, and of length one */
function ready(p: Patch): Patch {
  let m = 0, s = 0;
  for (const x of p.v) m += x / p.v.length;
  const v = p.v.map(x => x - m);
  for (const x of v) s += x * x;
  s = Math.sqrt(s) || 1;
  return { ...p, v: v.map(x => x / s) };
}
/** How alike a ready patch and the picture are at one place: 1 is the same but for brightness */
function alike(t: Patch, p: Patch, x0: number, y0: number): number {
  let m = 0, s = 0, n = 0;
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) { const a = p.v[(y0 + y) * p.w + x0 + x]; m += a; s += a * a; n += a * t.v[y * t.w + x]; }
  const spread = s - (m * m) / t.v.length;
  return spread > t.v.length * 4 ? n / Math.sqrt(spread) : 0; // flat areas say nothing
}

/** How much of each small square a shape covers */
const cover = (w: number, h: number, inside: (x: number, y: number) => boolean) => {
  const v = new Float32Array(w * h);
  for (let i = 0; i < v.length; i++) for (let k = 0; k < 25; k++) if (inside((i % w) + ((k % 5) + 0.5) / 5, Math.floor(i / w) + (Math.floor(k / 5) + 0.5) / 5)) v[i] += 1 / 25;
  return v;
};
const dot = (cx: number, cy: number) => (x: number, y: number) => Math.hypot(x - cx, y - cy) < 2.1;
const star = (cx: number, cy: number) => (x: number, y: number) => {
  // Five points: the edge runs from a point (R from the middle) to a notch (r)
  const R = 5.2, r = 2.1, part = Math.PI / 5, a = Math.abs(((Math.atan2(x - cx, cy - y) + 11 * part) % (2 * part)) - part);
  return Math.hypot(x - cx, y - cy) * (R * Math.sin(a) + r * Math.sin(part - a)) < R * r * Math.sin(part);
};

let shapes: { letters: Patch[]; marks: { star: boolean; blur: number; t: Patch }[] } | null = null;
function prepare() {
  const en = Float32Array.from(atob(EN), c => c.charCodeAt(0) / 255), marks: { star: boolean; blur: number; t: Patch }[] = [];
  // The mark's place depends on how wide the set's letters are
  for (const isStar of [true, false]) for (let at = -8; at <= -4; at += 0.5) for (const up of isStar ? [8.2, 8.8, 9.4] : [9, 9.6, 10.2]) {
    const v = cover(MARK_W, EN_H, (isStar ? star : dot)(FRONT + at, up));
    for (let y = 0; y < EN_H; y++) for (let x = 0; x < BEHIND; x++) v[y * MARK_W + FRONT + x] = Math.max(v[y * MARK_W + FRONT + x], en[y * EN_W + x]);
    BLURS.forEach((b, i) => marks.push({ star: isStar, blur: i, t: ready(blur({ w: MARK_W, h: EN_H, v }, b)) }));
  }
  return { letters: BLURS.map(b => ready(blur({ w: EN_W, h: EN_H, v: en }, b))), marks };
}

export interface Mark {
  /** How well the letters were found: 1 is perfectly */
  letters: number;
  /** How much better a star fits than a dot: above 0 is a star */
  star: number;
}

/** The corners of the part of the card that has the mark, in the frame: only that much needs to be sharp */
export const markBox: [number, number, number, number] = [X / CARD_W, Y / CARD_H, W / CARD_W, H / CARD_H];

/** Read the mark in one picture, or null when the letters can't be found. */
export function readMark(p: Pixels, card: Quad): Mark | null {
  shapes ??= prepare();
  const rgb = straighten(p, card, W, H, 1, markBox), v = new Float32Array(W * H);
  for (let i = 0; i < v.length; i++) v[i] = (rgb[i * 3] + rgb[i * 3 + 1] + rgb[i * 3 + 2]) / 3;
  const strip = { w: W, h: H, v };
  let best = 0, bx = 0, by = 0, sharp = 0;
  const near = (i: number, x0: number, x1: number, y0: number, y1: number, step: number) => {
    for (let y = Math.max(0, y0); y <= Math.min(H - EN_H, y1); y += step) for (let x = Math.max(FRONT, x0); x <= Math.min(W - EN_W, x1); x += step) { const s = alike(shapes!.letters[i], strip, x, y); if (s > best) { best = s; bx = x; by = y; sharp = i; } }
  };
  // A coarse look everywhere, then a fine one around the best place
  near(1, 0, W, 0, H, 2);
  const [x, y] = [bx, by];
  for (let i = 0; i < BLURS.length; i++) near(i, x - 2, x + 2, y - 2, y + 2, 1);
  if (best < 0.6) return null;
  let isStar = -1, isDot = -1;
  for (const m of shapes.marks) {
    if (Math.abs(m.blur - sharp) > 1) continue;
    const s = alike(m.t, strip, bx - FRONT, by);
    if (m.star) isStar = Math.max(isStar, s); else isDot = Math.max(isDot, s);
  }
  return { letters: best, star: isStar - isDot };
}

/** Blurred looks say little */
const CLEAR = 0.78;
/**
 * Foil or not, once enough looks agree; null until then. A normal card scores about -0.08 a look, a foil one
 * about 0.1. Only for looks at a card that is still: a smeared dot can pass for a star. `last`: no more looks
 * are coming, so less will do for a guess.
 */
export function foilFrom(marks: Mark[], last = false): boolean | null {
  const seen = marks.filter(m => m.letters > CLEAR);
  if (seen.length < (last ? 1 : 2)) return null;
  const sum = seen.reduce((s, m) => s + m.star * Math.min(1, (m.letters - CLEAR) / 0.1), 0);
  return Math.abs(sum) < (last ? 0.04 : 0.11) ? null : sum > 0;
}
