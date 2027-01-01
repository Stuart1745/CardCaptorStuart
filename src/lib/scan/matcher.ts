// Which printing is it? Compares a straightened card with the index of every printing
// (built by scripts/scan-index). The index holds a few dozen small numbers per printing; the
// first ones say the most, so a quick look at those leaves a short list to compare in full.

import { Sums } from "./dots";
import { FEATURES, THUMB_H, THUMB_W, features, findCards, homography, shrinkGray, straighten, type Pixels, type Quad } from "./vision";

export interface Match { card: number; score: number }
const QUICK = 24, SHORT = 160;

export class Matcher {
  /** Rows of the index in play, or null for all of them (the set limit) */
  private only: Int32Array | null = null;
  private quick: Int8Array;
  constructor(private mean: Float32Array, private project: Float32Array, private index: Int8Array, readonly dims: number, private scale: number) {
    const n = index.length / dims;
    this.quick = new Int8Array(n * QUICK);
    for (let i = 0; i < n; i++) this.quick.set(index.subarray(i * dims, i * dims + QUICK), i * QUICK);
  }
  get size() { return this.index.length / this.dims; }
  limit(rows: Int32Array | null) { this.only = rows; }

  describe(f: Float32Array): Float32Array {
    const e = new Float32Array(this.dims), D = this.dims, P = this.project;
    for (let i = 0; i < FEATURES; i++) { const v = f[i] - this.mean[i], o = i * D; for (let d = 0; d < D; d++) e[d] += v * P[o + d]; }
    let n = 0;
    for (const v of e) n += v * v;
    n = this.scale * (Math.sqrt(n) || 1);
    for (let d = 0; d < D; d++) e[d] /= n;
    return e;
  }

  /** How alike a card looks to one printing: 1 is identical, unrelated cards are around 0 */
  score(e: Float32Array, card: number): number {
    let s = 0;
    for (let d = 0, o = card * this.dims; d < this.dims; d++) s += e[d] * this.index[o + d];
    return s;
  }

  search(e: Float32Array, want = 8): Match[] {
    const only = this.only, n = only ? only.length : this.size;
    let list: ArrayLike<number>;
    if (n <= SHORT * 4) list = only ?? Array.from({ length: n }, (_, i) => i);
    else {
      const q = this.quick, s = new Float32Array(n);
      let top = -1e9;
      for (let k = 0; k < n; k++) {
        const o = (only ? only[k] : k) * QUICK;
        let v = 0;
        for (let d = 0; d < QUICK; d += 4) v += e[d] * q[o + d] + e[d + 1] * q[o + d + 1] + e[d + 2] * q[o + d + 2] + e[d + 3] * q[o + d + 3];
        s[k] = v;
        if (v > top) top = v;
      }
      // Raise the bar until about SHORT are left, by counting scores in steps
      const steps = new Uint32Array(256), step = Math.max(top, 1e-6) / 255;
      for (let k = 0; k < n; k++) if (s[k] > 0) steps[(s[k] / step) | 0]++;
      let bar = 255, sum = 0;
      while (bar > 0 && (sum += steps[bar]) < SHORT) bar--;
      const kept: number[] = [];
      for (let k = 0; k < n; k++) if (s[k] >= bar * step) kept.push(only ? only[k] : k);
      list = kept;
    }
    const best: Match[] = [];
    for (let k = 0; k < list.length; k++) {
      const score = this.score(e, list[k]);
      if (best.length < want || score > best[best.length - 1].score) {
        best.push({ card: list[k], score });
        best.sort((a, b) => b.score - a.score);
        if (best.length > want) best.pop();
      }
    }
    return best;
  }
}

/**
 * Fixes an outline that is a little off. A small network, trained on badly cropped cards
 * (scripts/scan-index/corners.py), looks at the straightened card and says where its real corners are.
 */
export class Corners {
  private sizes: number[];
  private mean: Float32Array;
  /** Each layer's weights, a row for each number it gives, and where they are in `sums` */
  private layers: { w: number; b: Float32Array; n: number; m: number }[] = [];
  private sums: Sums; private from: number; private to: number;
  /** `file`: four layer sizes, the mean features, then each layer's weights and offsets */
  constructor(file: Float32Array, plain = false) {
    this.sizes = Array.from(file.subarray(0, 4));
    let at = 4 + FEATURES;
    this.mean = file.subarray(4, at);
    const even = (n: number) => (n + 7) & ~7, s = this.sums = new Sums([0, 1, 2].reduce((v, l) => v + even(this.sizes[l]) * this.sizes[l + 1], 0) + FEATURES * 2 + 100, plain);
    this.from = s.take(FEATURES + 8); this.to = s.take(FEATURES);
    for (let l = 0; l < 3; l++) {
      const [n, m] = [this.sizes[l], this.sizes[l + 1]];
      const wide = even(n), w = s.take(wide * m);
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) s.f[w + j * wide + i] = file[at + i * m + j];
      this.layers.push({ w, b: file.subarray(at + n * m, at + n * m + m), n: wide, m });
      at += n * m + m;
    }
    if (at !== file.length || this.sizes[0] !== FEATURES) throw new Error("The corner file is damaged.");
  }
  fix(q: Quad, f: Float32Array): Quad {
    const s = this.sums, x = s.f.subarray(this.from, this.from + FEATURES + 8);
    x.fill(0); for (let i = 0; i < FEATURES; i++) x[i] = f[i] - this.mean[i];
    this.layers.forEach(({ w, b, n, m }, l) => {
      s.dots(this.from, w, m, n, this.to);
      x.fill(0);
      for (let j = 0; j < m; j++) { const v = s.f[this.to + j] + b[j]; x[j] = l < 2 && v < 0 ? 0 : v; }
    });
    const h = homography(q, 1, 1);
    return [0, 1, 2, 3].flatMap(c => {
      const u = (c === 1 || c === 2 ? 1 : 0) + x[c * 2] / 20, v = (c >= 2 ? 1 : 0) + x[c * 2 + 1] / 20, z = h[6] * u + h[7] * v + 1;
      return [(h[0] * u + h[1] * v + h[2]) / z, (h[3] * u + h[4] * v + h[5]) / z];
    }) as Quad;
  }
}

/**
 * Outlines worth trying, cheapest first, worked out only as far as they are asked for: where the
 * card was, where the guide on screen is, then the edges in the picture, then other sizes and tilts.
 */
export function* outlines(p: Pixels, last?: Quad | null): Generator<Quad> {
  if (last) yield last;
  yield middle(p, GUIDE, 0);
  const by = p.width >= 600 ? 4 : 3, { gray, w, h } = shrinkGray(p, by);
  for (const q of findCards(gray, w, h, 6)) yield q.map(v => (v + 0.5) * by - 0.5) as Quad;
  for (const [wide, turn] of [[0.6, 0], [0.84, 0], [0.72, 0.09], [0.72, -0.09], [0.6, 0.09], [0.6, -0.09], [0.84, 0.08], [0.84, -0.08]]) yield middle(p, wide, turn);
}
/** How much of the picture's width the guide takes */
export const GUIDE = 0.72;
function middle(p: Pixels, wide: number, turn: number): Quad {
  const w = (Math.min(p.width, p.height * 0.6) * wide) / 2, h = (w * 88) / 63, c = Math.cos(turn), s = Math.sin(turn);
  return [-w, -h, w, -h, w, h, -w, h].map((_, i, a) => (i % 2 ? p.height / 2 + a[i - 1] * s + a[i] * c : p.width / 2 + a[i] * c - a[i + 1] * s)) as Quad;
}

export interface Sight { quad: Quad; matches: Match[]; embedding: Float32Array }

/** Whether an outline could be a card at all: in one piece, and not tiny */
function isCard(q: Quad, size: number): boolean {
  const cross = [0, 2, 4, 6].map(i => { const [ax, ay, bx, by, cx, cy] = [0, 1, 2, 3, 4, 5].map(k => q[(i + k) % 8]); return (bx - ax) * (cy - by) - (by - ay) * (cx - bx); });
  return cross.every(v => v > size * size * 0.03);
}

/**
 * Where a card is, when something card-shaped is in view, readable or not. From wherever the search
 * starts, the outline settles on a real card's corners; without a card, every start ends up elsewhere.
 */
export function cardShape(frame: Pixels, corners: Corners): Quad | null {
  const size = Math.min(frame.width, frame.height), found: Quad[] = [];
  for (let quad of outlines(frame)) {
    for (let i = 0; i < 3; i++) quad = corners.fix(quad, features(straighten(frame, quad, THUMB_W, THUMB_H, 2)));
    found.push(quad);
  }
  let best: Quad | null = null, most = 0;
  for (const q of found) {
    const agree = found.filter(o => o.every((v, i) => Math.abs(v - q[i]) < size * 0.03)).length;
    if (agree > most && isCard(q, size)) { most = agree; best = q; }
  }
  return most >= found.length * AGREE ? best : null;
}
/** None of 89 photos without a card reached this; 23 of 24 cards did, even badly blurred */
const AGREE = 0.4;

/**
 * Whether a match can be believed. "clear": it looks like that card, and like no other. "likely": glare or
 * foil spoils the likeness, but no other card comes near; right when it is seen a few times in a row.
 * "doubtful": it leads, but a card that isn't in the index could look like this. `lead` is how far it is ahead of any other card, or null when that isn't known.
 * Measured on 92 photos of real cards: with the right card left out of the index, the best wrong one never
 * led by more than 0.18 at any score over 0.5; the right ones that used to be missed led by 0.21 to 0.36.
 */
export function trust(score: number, lead: number | null): "clear" | "likely" | "doubtful" | null {
  if (score > 0.74 && (lead === null || lead > 0.1)) return "clear";
  if (lead === null || score < 0.5) return null;
  return score > 0.55 && lead > 0.22 ? "likely" : lead > 0.13 ? "doubtful" : null;
}

/** A match this good needs no more looking */
const CLEAR = 0.82;

/** Recognize the card in a frame, starting from the outline it had in the last one, if any. */
export function recognize(frame: Pixels, m: Matcher, corners: Corners, last?: Quad | null): Sight | null {
  let best: Sight | null = null;
  const tried: Quad[] = [], size = Math.min(frame.width, frame.height);
  for (let quad of outlines(frame, last)) {
    let f = features(straighten(frame, quad, THUMB_W, THUMB_H, 2));
    for (let i = 0; i < 2; i++) { quad = corners.fix(quad, f); f = features(straighten(frame, quad, THUMB_W, THUMB_H, 2)); }
    // Different starts usually end up in the same place
    if (tried.some(t => t.every((v, i) => Math.abs(v - quad[i]) < size * 0.008))) continue;
    tried.push(quad);
    if (!isCard(quad, size)) continue;
    const embedding = m.describe(f), matches = m.search(embedding);
    if (matches.length && (!best || matches[0].score > best.matches[0].score)) best = { quad, embedding, matches };
    if (best && best.matches[0].score > CLEAR) break;
  }
  return best;
}
