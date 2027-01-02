// A whole pool in one photo: every card on a mat, lying apart or overlapped in columns with the names showing.
// Cards in full view are found from many starting outlines at once, each settling on real corners. From the
// lowest card of a column it then climbs: a title bar above it, at about the same width and tilt, and so on.

import { THUMB_H, THUMB_W, features, homography, straighten, type Pixels, type Quad } from "./vision";
import type { Corners, Matcher } from "./matcher";
import { Sums } from "./dots";

export interface Found { row: number; score: number; /** How far ahead of any other card */ lead: number; quad: Quad; /** Only its title shows */ strip: boolean }

/** A smaller copy of a photo, averaging `by`² pixels */
export function shrink(p: Pixels, by: number): Pixels {
  const width = Math.floor(p.width / by), height = Math.floor(p.height / by), data = new Uint8ClampedArray(width * height * 4), n = by * by;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < by; j++) for (let k = 0, i = ((y * by + j) * p.width + x * by) * 4; k < by; k++, i += 4) { r += p.data[i]; g += p.data[i + 1]; b += p.data[i + 2]; }
    const o = (y * width + x) * 4;
    data[o] = r / n; data[o + 1] = g / n; data[o + 2] = b / n; data[o + 3] = 255;
  }
  return { data, width, height };
}

const box = (cx: number, cy: number, w: number): Quad => { const x = w / 2, y = (w * 88) / 126; return [cx - x, cy - y, cx + x, cy - y, cx + x, cy + y, cx - x, cy + y]; };
export const middleOf = (q: Quad): [number, number] => [(q[0] + q[2] + q[4] + q[6]) / 4, (q[1] + q[3] + q[5] + q[7]) / 4];
const side = (q: Quad, a: number, b: number) => Math.hypot(q[a * 2] - q[b * 2], q[a * 2 + 1] - q[b * 2 + 1]);
export const widthOf = (q: Quad) => (side(q, 0, 1) + side(q, 3, 2)) / 2;
const tallOf = (q: Quad) => (side(q, 0, 3) + side(q, 1, 2)) / 2;
const shaped = (q: Quad) => { const r = widthOf(q) / tallOf(q) / (63 / 88); return r > 0.8 && r < 1.25 && Math.abs(side(q, 0, 1) / side(q, 3, 2) - 1) < 0.2 && Math.abs(side(q, 0, 3) / side(q, 1, 2) - 1) < 0.2; };

/** Cards in full view. Works on a photo about 1000 pixels wide. */
export function fullCards(p: Pixels, m: Matcher, corners: Corners, t: Titles, nameOf: (row: number) => number, g: Gray, under: (f: Found, sure: boolean) => Quad[], /** Goes over the piles there are so far, and says where all their cards are */ again: () => Quad[]): Found[] {
  // The title is read as well: it settles what the picture leaves open, and a bare piece of mat has none
  const check = (f: Found): Found | null => {
    if (f.score < 0.45) return null;
    const [n] = between(g, f.quad, t, nameOf, -0.03, 0.03, [-0.03, 0, 0.03], 2);
    if (n && legible(n)) return nameOf(n.row) === nameOf(f.row) ? { ...f, quad: n.quad, score: Math.max(f.score, n.score), lead: Math.max(f.lead, n.lead) } : f.score > 0.78 && f.lead > 0.15 ? f : { ...n, strip: false };
    return f.score > 0.65 && f.lead > 0.25 || f.score > 0.74 && f.lead > 0.12 ? f : null;
  };
  const found: Found[] = [], look = (q: Quad) => features(straighten(p, q, THUMB_W, THUMB_H, 1));
  const tryAt = (cx: number, cy: number, w: number): Found | null => {
    let q = box(cx, cy, w), f = look(q);
    for (let i = 0; i < 4; i++) {
      const was = q;
      q = corners.fix(q, f);
      // It should settle down; one that wanders off isn't on a card
      if (!shaped(q) || Math.hypot(middleOf(q)[0] - cx, middleOf(q)[1] - cy) > w * 0.6) return null;
      f = look(q);
      if (q.every((v, k) => Math.abs(v - was[k]) < w * 0.01)) break;
    }
    const s = m.search(m.describe(f), 12), best = s[0];
    if (!best) return null;
    return { row: best.card, score: best.score, lead: best.score - (s.find(x => nameOf(x.card) !== nameOf(best.card))?.score ?? 0), quad: q, strip: false };
  };
  // Where the cards of a pile are, there's nothing more to look for
  const covered: Quad[] = [];
  const keep = (f: Found, sure = true) => { const [x, y] = middleOf(f.quad), i = found.findIndex(o => { const [a, b] = middleOf(o.quad); return Math.hypot(a - x, b - y) < widthOf(o.quad) * 0.3; }); if (i < 0) { found.push(f); covered.push(f.quad, ...under(f, sure)); } };
  const title = (q: Quad, near: number, far: number, turns = TURNS) => between(g, q, t, nameOf, near, far, turns, 2).filter(legible);
  /** The lowest card of the pile this one is in: a covered card can pass for one in full view, and what lies on it would be lost */
  const lowest = (f: Found): Found => {
    let low = f;
    down: for (let i = 0; i < 40; i++) {
      for (const [near, far] of [[-0.24, -0.06], [-0.45, -0.24]]) for (const [size, turns] of LOOKS) {
        // The nearest one, so that none is passed over
        const next = title(size === 1 ? low.quad : resized(low.quad, size), near, far, turns).filter(n => n.score > 0.7 && n.lead > 0.08).sort((a, b) => b.up - a.up)[0];
        if (next) { low = next; continue down; }
      }
      break;
    }
    return low;
  };
  /** Keeps a card and its pile, from the bottom up */
  const pile = (f: Found) => {
    const low = lowest(f), w = widthOf(low.quad), tall = (w * 88) / 63, [a, b] = middleOf(low.quad), tilt = Math.atan2(low.quad[3] - low.quad[1], low.quad[2] - low.quad[0]), sin = Math.sin(tilt), cos = Math.cos(tilt);
    if (low === f && !f.strip) return keep(f);
    const own = m.search(m.describe(look(low.quad)), 12)[0];
    if (own && own.score > 0.6 && nameOf(own.card) === nameOf(low.row)) return keep({ ...low, strip: false });
    // What lies on it, looked for from close by
    let lid: Found | null = null;
    for (const down of [0.08, 0.12, 0.16, 0.2, 0.25, 0.32]) for (const side of [-0.06, 0, 0.06]) for (const size of [0.9, 0.97, 1.04]) { const c = tryAt(a + side * cos * w - sin * down * tall, b + side * sin * w + cos * down * tall, w * size); if (c && c.score > (lid?.score ?? 0) && Math.abs(Math.log(widthOf(c.quad) / w)) < 0.15 && Math.hypot(middleOf(c.quad)[0] - a, middleOf(c.quad)[1] - b) > tall * 0.05) lid = c; }
    const sure = !!lid && lid.score > 0.6 && lid.lead > 0.12;
    if (lid && sure) { found.push(lid); covered.push(lid.quad, ...under(lid, true)); }
    if (!lid || !sure || !covered.some(q => { const [x, y] = middleOf(q); return q !== lid!.quad && Math.hypot(x - a, y - b) < w * 0.08; })) { const c = { ...low, strip: true }; found.push(c); covered.push(c.quad, ...under(c, true)); }
    // Something is on it, even if it can't be told what
    if (lid && !sure && lid.score > 0.3) { found.push(lid); covered.push(lid.quad); under(lid, false); }
  };
  // It finds its way from about a sixth of a card away, sideways or up and down
  const spots = (w: number, step: number, [right, down] = [0, 0]) => { const l: [number, number][] = []; for (let cy = w * (0.6 + step * down); cy < p.height - w * 0.5; cy += w * step) for (let cx = w * (0.45 + step * right); cx < p.width - w * 0.4; cx += w * step) l.push([cx, cy]); return l; };
  const taken = (x: number, y: number) => covered.some(q => { const [a, b] = middleOf(q), w = widthOf(q); return Math.abs(a - x) < w * 0.45 && Math.abs(b - y) < w * 0.6; });
  // Cards in one photo are all about as big, so a few that are sure say what size to look for
  const sure: number[] = [];
  for (const k of [0.1, 0.13, 0.078, 0.17, 0.22, 0.29]) {
    const l = spots(k * p.width, 0.45);
    // In leaps, so that the whole photo is sampled before it is gone through
    for (let i = 0, j = 0; i < l.length && sure.length < 4; i++, j = (j + LEAP) % l.length) { if (taken(...l[j])) continue; const f = tryAt(...l[j], k * p.width); const c = f && f.score > 0.72 && f.lead > 0.13 ? check(f) : null; if (c) { pile(c); sure.push(widthOf(c.quad)); } }
    if (sure.length >= 4) break;
  }
  if (!sure.length) return [];
  covered.push(...again());
  const w = sure.sort((a, b) => a - b)[sure.length >> 1];
  // Again in between, as some are only caught from close by
  for (const shift of [[0, 0], [0.5, 0.5], [0.5, 0], [0, 0.5]] as [number, number][]) for (const at of spots(w, 0.29, shift)) if (!taken(...at)) { const f = tryAt(...at, w); if (!f || Math.abs(Math.log(widthOf(f.quad) / w)) > 0.3) continue; const c = check(f); if (c) pile(c); }
  covered.push(...again());
  // A pile whose lowest card couldn't be found (an odd frame, or lines on the mat that lead its corners astray) still shows its titles
  const tilts = found.map(f => Math.atan2(f.quad[3] - f.quad[1], f.quad[2] - f.quad[0])).sort((a, b) => a - b), tilt = tilts[tilts.length >> 1], tall = (w * 88) / 63, cos = Math.cos(tilt), sin = Math.sin(tilt);
  const at = (x: number, y: number): Quad => [[-0.5, 0], [0.5, 0], [0.5, 88 / 63], [-0.5, 88 / 63]].flatMap(([a, b]) => [x + (a * cos - b * sin) * w, y + (a * sin + b * cos) * w]) as Quad;
  const free = (x: number, y: number) => !covered.some(q => Math.abs(middleOf(q)[0] - x) < w * 0.75 && y > Math.min(q[1], q[3]) - tall * 0.05 && y < Math.max(q[5], q[7]) + tall * 0.05);
  for (let y = tall * 0.25; y < p.height; y += tall * 0.19) for (let x = w * 0.5; x < p.width - w * 0.4; x += w * 0.19) {
    if (!free(x, y - tall * 0.05)) continue;
    const first = title(at(x, y), 0, 0.2, [-0.03, 0.03]).sort((a, b) => a.up - b.up)[0];
    if (!first || first.score < 0.7 || first.lead < 0.1) continue;
    pile({ ...first, strip: true });
  }
  return found;
}
const LEAP = 97;

// --- Titles of covered cards ---

/** The title bar, as fractions of the card, and how finely it is looked at */
const TOP = 0.02, TALL = 0.1, LEFT = 0.04, WIDE = 0.92, SW = 64, SH = 9, N = SW * SH, DIMS = 40, /** Neighbors looked at on each side */ R = 6;
const PITCH = TALL / SH / 2, STEP = WIDE / SW, SIDE = 7, ACROSS = SW + SIDE * 2, TURNS = [-0.06, -0.03, 0, 0.03, 0.06];
/** The most of a column flattened at once */
const FLAT = Math.ceil((0.21 + TALL) / PITCH + 3) * ACROSS;
/** Where its title would be if the card's top edge were `up` above this one's, `dx` across and turned by `turn` (in widths a width) */
function sample(p: Gray, h: number[], up: number, dx: number, turn: number, out: Float32Array, grow = 1) {
  let o = 0;
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++, o++) {
    const a = (LEFT + (WIDE * (x + 0.5)) / SW - 0.5) * grow + 0.5, b = (TOP + (TALL * (y + 0.5)) / SH) * grow;
    // Turned about the middle of the top edge; v is in card heights
    out[o] = bright(p, h, a + dx - b * (88 / 63) * turn, b - up + (a - 0.5) * turn * (63 / 88));
  }
}
interface Gray { data: Uint8Array; width: number; height: number }
export function gray(p: Pixels): Gray { const data = new Uint8Array(p.width * p.height), d = p.data; for (let i = 0, k = 0; i < data.length; i++, k += 4) data[i] = d[k] * 0.299 + d[k + 1] * 0.587 + d[k + 2] * 0.114; return { data, width: p.width, height: p.height }; }
/** The photo at a place on a card (0 to 1 across and down), or -1 outside it */
function bright(p: Gray, h: number[], u: number, v: number): number {
  const z = h[6] * u + h[7] * v + 1, px = (h[0] * u + h[1] * v + h[2]) / z, py = (h[3] * u + h[4] * v + h[5]) / z, { data, width } = p;
  if (!(px >= 0 && py >= 0 && px < width - 1 && py < p.height - 1)) return -1;
  const ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, i = iy * width + ix, j = i + width;
  return (data[i] * (1 - fx) + data[i + 1] * fx) * (1 - fy) + (data[j] * (1 - fx) + data[j + 1] * fx) * fy;
}
/** The writing without the light on it: each point against its neighbors along the bar. Length one, or null when it is blank. */
function even(a: Float32Array): Float32Array | null {
  const out = new Float32Array(N);
  let n = 0, outside = 0;
  for (let r = 0; r < N; r += SW) {
    let s = 0, c = 0, q = 0;
    for (let x = -R; x < SW; x++) {
      const on = x + R, off = on - R * 2 - 1;
      if (on < SW) { const v = a[r + on]; s += v; q += v * v; c++; }
      if (off >= 0) { const v = a[r + off]; s -= v; q -= v * v; c--; }
      if (x < 0) continue;
      if (a[r + x] < 0) { outside++; continue; }
      const m = s / c, e = (a[r + x] - m) / (Math.sqrt(Math.max(0, q / c - m * m)) + 9);
      out[r + x] = e; n += e * e;
    }
  }
  // The edge of the photo may cut off up to a third of a title
  if (outside > N * 0.33) return null;
  n = Math.sqrt(n);
  if (n < 6) return null;
  for (let i = 0; i < N; i++) out[i] /= n;
  return out;
}

/** A strip with its writing smeared along the bar, of length one. Strokes a few points off still meet, so a title is recognized from further away. */
function soften(e: Float32Array): Float32Array {
  const out = new Float32Array(N); let n = 0;
  for (let r = 0; r < N; r += SW) { smear(e, out, r, SW); for (let x = r; x < r + SW; x++) n += out[x] ** 2; }
  n = Math.sqrt(n) || 1; for (let i = 0; i < N; i++) out[i] /= n;
  return out;
}
/** By how many places along the bar have writing */
function easy(e: Float32Array): number {
  let a = 0, b = 0; for (let x = 0; x < SW; x++) { let v = 0; for (let i = x; i < N; i += SW) v += e[i] ** 2; a += v; b += v * v; }
  return Math.sqrt(b) / a;
}
/** One row, each point with the ones up to `SOFT` away, nearer ones counting more */
function smear(from: Float32Array, to: Float32Array, at: number, n: number) {
  for (let x = 0; x < n; x++) { let v = 0; for (let d = -SOFT; d <= SOFT; d++) if (x + d >= 0 && x + d < n) v += from[at + x + d] * (SOFT + 1 - Math.abs(d)); to[at + x] = v / (SOFT + 1) ** 2; }
}
const SOFT = 1;

/** The title bars of the cards that could be there, from their pictures */
export class Titles {
  readonly rows: number[]; readonly sums: Sums;
  /** Where things are in `sums`: a strip, all titles, the same smeared, the axes (the mean after them), titles in short, answers, and a flattened column */
  private strip: number; private full: number; private soft: number; private axes: number; private low: number; private q: number; private out: number; readonly flat: number;
  private still = new Float32Array(DIMS); private kinds = 0;
  /** How well each title matches just anything: a short one like Swamp has little writing, so any smudge looks a bit like it. For all titles, and for those in short. */
  private ease: Float32Array; private easeOf: number[] = [];
  constructor(pictures: { row: number; picture: Pixels }[], plain = false) {
    const all = pictures.flatMap(({ row, picture }) => { const a = new Float32Array(N), q: Quad = [0, 0, picture.width, 0, picture.width, picture.height, 0, picture.height]; const h = homography(q, 1, 1), g = gray(picture), part = new Float32Array(N);
      // Sharper than a card in the photo, so each point is the average of nine around it
      for (const up of [-1, 0, 1]) for (const dx of [-1, 0, 1]) { sample(g, h, (up * TALL) / SH / 3, (dx * WIDE) / SW / 3, 0, part); for (let i = 0; i < N; i++) a[i] += part[i] / 9; }
      const e = even(a); return e ? [{ row, e: soften(e), sharp: e }] : []; });
    const n = all.length, s = this.sums = new Sums((n * 2 + DIMS + 2) * N + n * (DIMS + 1) + DIMS + FLAT + 100, plain);
    this.rows = all.map(t => t.row);
    this.strip = s.take(N); this.full = s.take(n * N); this.soft = s.take(n * N); this.axes = s.take((DIMS + 1) * N); this.low = s.take(n * DIMS); this.q = s.take(DIMS + 1); this.out = s.take(Math.max(n, DIMS + 1)); this.flat = s.take(FLAT);
    this.ease = Float32Array.from(all, t => easy(t.e));
    all.forEach((t, i) => { s.f.set(t.sharp, this.full + i * N); s.f.set(t.e, this.soft + i * N); });
    const mean = s.f.subarray(this.axes + DIMS * N, this.axes + DIMS * N + N);
    for (const t of all) for (let k = 0; k < N; k++) mean[k] += t.e[k] / n;
    this.spread(all.map(t => t.e.map((v, k) => v - mean[k])));
    for (let d = 0; d < DIMS; d++) for (let k = 0; k < N; k++) this.still[d] += mean[k] * s.f[this.axes + d * N + k];
    // Printings of a card mostly have the same title, which needs looking at once
    const unlike: Float32Array[] = [];
    for (const { e } of all) {
      if (unlike.some(o => { let v = 0; for (let k = 0; k < N; k++) v += o[k] * e[k]; return v > 0.85; })) continue;
      unlike.push(e); s.f.set(e, this.strip); s.dots(this.strip, this.axes, DIMS, N, this.out);
      for (let d = 0; d < DIMS; d++) s.f[this.low + this.kinds * DIMS + d] = s.f[this.out + d] - this.still[d];
      this.kinds++; this.easeOf.push(easy(e));
    }
  }
  /** The directions in which titles differ the most, by going over them a few times */
  private spread(from: Float32Array[]) {
    const s = this.sums, f = s.f, A = this.axes;
    let seed = 7; for (let i = 0; i < DIMS * N; i++) { seed = (seed * 16807) % 2147483647; f[A + i] = seed / 2147483647 - 0.5; }
    for (let round = 0; round < 6; round++) {
      const next = new Float32Array(DIMS * N);
      for (const t of from) { f.set(t, this.strip); s.dots(this.strip, A, DIMS, N, this.out); for (let d = 0; d < DIMS; d++) { const v = f[this.out + d]; for (let k = 0, a = d * N; k < N; k++) next[a + k] += v * t[k]; } }
      for (let d = 0; d < DIMS; d++) {
        const a = d * N;
        for (let e = 0; e < d; e++) { let v = 0; for (let k = 0; k < N; k++) v += next[a + k] * next[e * N + k]; for (let k = 0; k < N; k++) next[a + k] -= v * next[e * N + k]; }
        let l = 0; for (let k = 0; k < N; k++) l += next[a + k] ** 2; l = Math.sqrt(l) || 1;
        for (let k = 0; k < N; k++) next[a + k] /= l;
      }
      f.set(next, A);
    }
  }
  /** How alike a strip of the flattened column and its nearest title are, by a quick look. Its rows are two apart; `size` is its length. */
  quick(from: number, across: number, size: number): number {
    const s = this.sums, f = s.f, { q, out, still } = this;
    s.gather(from, across * 2, SH, SW, this.strip); s.dots(this.strip, this.axes, DIMS + 1, N, q);
    for (let d = 0; d < DIMS; d++) f[q + d] = f[q + d] / size - still[d];
    s.dots(q, this.low, this.kinds, DIMS, out);
    let best = -1; for (let i = 0; i < this.kinds; i++) { const v = f[out + i] - this.easeOf[i]; if (v > best) best = v; }
    return best + f[q + DIMS] / size;
  }
  match(e: Float32Array, i: number, soft: boolean): number { const s = this.sums; s.f.set(soft ? soften(e) : e, this.strip); s.dots(this.strip, (soft ? this.soft : this.full) + i * N, 1, N, this.out); return s.f[this.out]; }
  private scores(e: Float32Array, from = this.full): Float32Array { const s = this.sums; s.f.set(e, this.strip); s.dots(this.strip, from, this.rows.length, N, this.out); return s.f.subarray(this.out, this.out + this.rows.length); }
  /** The likeliest, seen roughly */
  top(e: Float32Array): { at: number; score: number } { const l = this.scores(soften(e), this.soft), { ease } = this; let at = 0; for (let i = 1; i < l.length; i++) if (l[i] - ease[i] > l[at] - ease[at]) at = i; return { at, score: l[at] - ease[at] }; }
  /** The best printing, and how far ahead of any other card it is */
  best(e: Float32Array, nameOf: (row: number) => number): { row: number; score: number; lead: number } {
    const l = this.scores(e); let at = 0; for (let i = 1; i < l.length; i++) if (l[i] > l[at]) at = i;
    const row = this.rows[at], name = nameOf(row); let other = 0;
    for (let i = 0; i < l.length; i++) if (l[i] > other && nameOf(this.rows[i]) !== name) other = l[i];
    return { row, score: l[at], lead: l[at] - other };
  }
}

/** Covered cards whose titles show above this one, from `near` to `far` card heights up, the likeliest first */
function between(p: Gray, quad: Quad, t: Titles, nameOf: (row: number) => number, near: number, far: number, turns = TURNS, most = 6): (Found & { up: number })[] {
  const h = homography(quad, 1, 1), rows = Math.ceil((far - near + TALL) / PITCH) + 2, tries: { score: number; up: number; dx: number; turn: number }[] = [];
  const flat = new Float32Array(rows * ACROSS), light = new Float32Array(rows * ACROSS), lit = t.sums.f.subarray(t.flat, t.flat + rows * ACROSS), energy = new Float32Array(rows * ACROSS);
  for (const turn of turns) {
    // The column above, flattened and turned, a row every half step; the light taken off it once for all strips
    for (let y = 0, o = 0; y < rows; y++) for (let x = 0; x < ACROSS; x++, o++) {
      const a = LEFT + (x - SIDE + 0.5) * STEP, b = TOP - far + y * PITCH, v = b + (a - 0.5) * turn * (63 / 88);
      flat[o] = bright(p, h, a, v);
    }
    for (let y = 0; y < rows; y++) {
      const r = y * ACROSS; let s = 0, q = 0, c = 0;
      for (let x = -R; x < ACROSS; x++) {
        const on = x + R, off = x - R - 1;
        if (on < ACROSS) { const v = flat[r + on]; s += v; q += v * v; c++; }
        if (off >= 0) { const v = flat[r + off]; s -= v; q -= v * v; c--; }
        if (x >= 0) { const m = s / c; light[r + x] = flat[r + x] < 0 ? 0 : (flat[r + x] - m) / (Math.sqrt(Math.max(0, q / c - m * m)) + 9); }
      }
      smear(light, lit, r, ACROSS);
      let e = 0; for (let x = 0; x < ACROSS; x++) { e += lit[r + x] ** 2; energy[r + x] = e; }
    }
    for (let y = 0; y + SH * 2 <= rows; y++) { const up = far - y * PITCH + PITCH; if (up < near) break; for (let x = y % 2; x <= SIDE * 2; x += 2) {
      let n = 0; for (let k = 0; k < SH; k++) { const r = (y + k * 2) * ACROSS + x; n += energy[r + SW - 1] - (x ? energy[r - 1] : 0); }
      n = Math.sqrt(n); if (n < 3) continue;
      tries.push({ score: t.quick(t.flat + y * ACROSS + x, ACROSS, n), up, dx: (x - SIDE) * STEP, turn });
    } }
  }
  tries.sort((x, y) => y.score - x.score);
  // The likeliest spots looked at properly, then settled on exactly
  const a = new Float32Array(N), spots: { score: number; at: number; up: number; dx: number; turn: number }[] = [];
  for (const c of tries) {
    if (spots.length >= most * 30) break;
    sample(p, h, c.up, c.dx, c.turn, a);
    const e = even(a); if (!e) continue;
    const l = t.top(e); spots.push({ ...c, score: l.score, at: l.at });
  }
  spots.sort((x, y) => y.score - x.score);
  const settled: (Found & { up: number })[] = [], seen: typeof spots = [];
  for (const c of spots) {
    if (seen.length >= most) break;
    if (seen.some(s => Math.abs(s.up - c.up) < 0.03 && (s.at === c.at || s.score > c.score + 0.1))) continue;
    seen.push(c);
    const at = c.at;
    let now = { ...c, grow: 1, s: -1 }, step = [0.004, 0.012, 0.012, 0.012], soft = true;
    // One that shows promise is followed until it sits still: the next card up is looked for from where this one is
    for (let round = 0; round < 24 && step[0] > 0.0008 && (round < 3 || now.s > 0.4); round++) {
      let better = now;
      for (const [u, d, r, g] of ROUND) { const up = now.up + u * step[0], dx = now.dx + d * step[1], turn = now.turn + r * step[2], grow = now.grow + g * step[3]; if (Math.abs(grow - 1) > 0.08) continue; sample(p, h, up, dx, turn, a, grow); const e = even(a); if (!e) continue; const s = t.match(e, at, soft); if (s > better.s) better = { ...now, up, dx, turn, grow, s }; }
      if (better === now) { if (soft) { soft = false; now = { ...now, s: -1 }; continue; } step = step.map(v => v / 2); }
      now = better;
    }
    sample(p, h, now.up, now.dx, now.turn, a, now.grow);
    const e = even(a); if (!e) continue;
    const l = t.best(e, nameOf);
    const put = (x: number, y: number) => { const u = (x - 0.5) * now.grow + 0.5, v = y * now.grow, U = u + now.dx - v * (88 / 63) * now.turn, V = v - now.up + (u - 0.5) * now.turn * (63 / 88), z = h[6] * U + h[7] * V + 1; return [(h[0] * U + h[1] * V + h[2]) / z, (h[3] * U + h[4] * V + h[5]) / z]; };
    settled.push({ ...l, strip: true, quad: [...put(0, 0), ...put(1, 0), ...put(1, 1), ...put(0, 1)] as Quad, up: now.up });
  }
  return settled.sort((x, y) => y.score + y.lead - x.score - x.lead);
}
const LOOKS: [number, number[]][] = [[1, TURNS], [1, [-0.12, -0.09, 0.09, 0.12]]];
/** About the middle of its top edge */
const resized = (q: Quad, by: number): Quad => { const x = (q[0] + q[2]) / 2, y = (q[1] + q[3]) / 2; return q.map((v, i) => (i % 2 ? y + (v - y) * by : x + (v - x) * by)) as Quad; };
/** The nearest covered card that is clear: one further up often reads as well, and would leave out the cards between. `piled`: there are likely more, so look past one that doesn't read. */
export function above(p: Gray, quad: Quad, t: Titles, nameOf: (row: number) => number, piled: boolean): (Found & { up: number }) | null {
  // The size is carried on from the card below, and a few percent off is enough to miss every title. So is a card laid down askew.
  for (const [near, far] of piled ? [[0.08, 0.24], [0.24, 0.45]] : [[0.08, 0.24]]) for (const [size, turns] of LOOKS) {
    const f = between(p, size === 1 ? quad : resized(quad, size), t, nameOf, near, far, turns).filter(legible).sort((x, y) => x.up - y.up)[0];
    if (f) return f;
  }
  return null;
}
/** Titles that are there come out above 0.7, and look-alikes, short ones like Forest first, below 0.6 */
export const legible = (f: Pick<Found, "score" | "lead">) => f.score > 0.7 && f.lead > 0.05 || f.score > 0.66 && f.lead > 0.08 || f.score > 0.6 && f.lead > 0.2;

/** A photo turned a quarter to the right, `times` times */
export function turned(p: Pixels, times: number): Pixels {
  const t = ((times % 4) + 4) % 4, { width: w, height: h } = p, W = t % 2 ? h : w, H = t % 2 ? w : h;
  if (!t) return p;
  const from = new Uint32Array(p.data.buffer, p.data.byteOffset, w * h), to = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) to[t === 1 ? x * W + (h - 1 - y) : t === 2 ? (h - 1 - y) * W + (w - 1 - x) : (w - 1 - x) * W + y] = from[y * w + x];
  return { data: new Uint8ClampedArray(to.buffer), width: W, height: H };
}
/** Where a place in a turned photo is in the photo as it was taken */
const back = (q: Quad, t: number, w: number, h: number): Quad => q.map((_, i) => { const x = q[i & ~1], y = q[i | 1]; return i % 2 ? [y, h - x, h - y, x][t] : [x, y, w - x, w - y][t]; }) as Quad;

/** Everything on the mat, from whichever side it was taken. Cards it can't read but knows are there have `sure` off. */
export function readMat(photo: Pixels, m: Matcher, corners: Corners, t: Titles, nameOf: (row: number) => number, tell: (found: MatCard[]) => void = () => {}, /** Cards in a column, when each is a pack */ each: number | null = null): MatCard[] {
  const small = shrink(photo, Math.max(1, Math.round(Math.max(photo.width, photo.height) / WIDTH))), k = photo.width / small.width;
  let best: MatCard[] = [];
  const whole = (l: MatCard[], turn: number) => l.map(c => ({ ...c, quad: back(c.quad, turn, small.width, small.height).map(v => v * k) as Quad }));
  for (const turn of [0, 2, 1, 3]) {
    const l = readUpright(turned(small, turn), m, corners, t, nameOf, f => { if (f.length >= 3) tell(whole(f, turn)); }, each);
    if (l.length > best.length) best = whole(l, turn);
    // A pool has plenty; one or two may be a mistake made upside down
    if (best.filter(c => c.sure).length >= 3) break;
  }
  // A title that only just passed is right nearly always, but is worth a look
  return best.map(c => (c.strip && c.score < 0.65 ? { ...c, sure: false } : c));
}
function readUpright(p: Pixels, m: Matcher, corners: Corners, t: Titles, nameOf: (row: number) => number, tell: (found: MatCard[]) => void, each: number | null): MatCard[] {
  const g = gray(p), tried = new Set<string>(); let out: MatCard[] = [];
  let column = 0, piles = 0;
  fullCards(p, m, corners, t, nameOf, g, (f, sure) => {
    out.push({ ...f, column, sure });
    const steps: { f: Found & { up: number }; from: Quad }[] = []; let joined: (typeof steps)[number] | null = null;
    for (let q = f.quad; steps.length < (each ?? 40) - 1;) { const u = above(g, q, t, nameOf, steps.length > 0 || piles > 1); if (!u) break; if (out.some(o => o.column !== column && same(o.quad, u.quad))) { joined = { f: u, from: q }; break; } steps.push({ f: u, from: q }); q = u.quad; }
    const usual = steps.map(s => s.f.up).sort((a, b) => a - b)[steps.length >> 1];
    for (const { f: u, from } of joined && usual ? [...steps, joined] : steps) {
      // A gap about twice as tall as usual hides a card whose title didn't read
      for (let i = 1, n = Math.round(u.up / usual); i < n; i++) { const mid = (u.up * i) / n, [x] = between(g, from, t, nameOf, Math.max(0.05, mid - 0.06), mid + 0.06); if (x) out.push({ ...x, column, sure: false }); }
      if (u !== joined?.f) out.push({ ...u, column, sure: true });
    }
    column++; if (steps.length > 1) piles++;
    tell(out);
    return steps.map(s => s.f.quad);
  }, () => { out = comb(g, out, t, nameOf, tell, each, tried); column = out.reduce((n, c) => Math.max(n, c.column + 1), column); return [...out.filter(c => c.sure).map(c => c.quad), ...beyond(out, each)]; });
  return comb(g, out, t, nameOf, tell, each, tried, true);
}

/** The room above columns that are complete, where there's nothing more to look for */
function beyond(found: MatCard[], each: number | null): Quad[] {
  const columns = new Map<number, MatCard[]>(); for (const c of found) if (c.sure) columns.set(c.column, [...columns.get(c.column) ?? [], c]);
  return [...columns.values()].filter(l => each && l.length >= each).flatMap(l => { const top = placeOf(l.reduce((a, b) => b.quad[1] < a.quad[1] ? b : a).quad); return [0.7, 1.4, 2.1].map(d => quadOf({ ...top, y: top.y - d * top.w })); });
}

/** Where a card's top edge is, how wide it is and which way it's turned */
interface Place { x: number; y: number; w: number; turn: number }
const placeOf = (q: Quad): Place => ({ x: (q[0] + q[2]) / 2, y: (q[1] + q[3]) / 2, w: widthOf(q), turn: Math.atan2(q[3] - q[1], q[2] - q[0]) });
const quadOf = ({ x, y, w, turn }: Place): Quad => { const c = Math.cos(turn) * w, s = Math.sin(turn) * w, r = 88 / 63; return [x - c / 2, y - s / 2, x + c / 2, y + s / 2, x + c / 2 - s * r, y + s / 2 + c * r, x - c / 2 - s * r, y - s / 2 + c * r]; };
/** How a measure changes over the photo (it's taken a little from one side, so cards further off are smaller): a plane laid through it, without the ones that stand out */
function plane(l: { x: number; y: number; v: number }[], far: number): (x: number, y: number) => number {
  const mid = l.map(p => p.v).sort((a, b) => a - b)[l.length >> 1]; let a = mid, b = 0, c = 0, X = 0, Y = 0;
  for (let round = 0; round < 3; round++) {
    const on = l.filter(p => Math.abs(p.v - a - b * (p.x - X) - c * (p.y - Y)) < far); if (on.length < 6) break;
    const n = on.length, mx = on.reduce((s, p) => s + p.x, 0) / n, my = on.reduce((s, p) => s + p.y, 0) / n, mv = on.reduce((s, p) => s + p.v, 0) / n; let xx = 0, xy = 0, yy = 0, xv = 0, yv = 0;
    for (const p of on) { const x = p.x - mx, y = p.y - my, v = p.v - mv; xx += x * x; xy += x * y; yy += y * y; xv += x * v; yv += y * v; }
    // Held back, so a few cards side by side don't say much about what's far above them
    xx += 2e5; yy += 2e5; const d = xx * yy - xy * xy; X = mx; Y = my; a = mv; b = (xv * yy - yv * xy) / d; c = (yv * xx - xv * xy) / d;
  }
  return (x, y) => a + b * (x - X) + c * (y - Y);
}
/** Goes over every column again, now that its line and the size of its cards are known. Climbing stops at the first card that lies askew or
 *  to one side, so here every gap and the space above the topmost card is searched, a hand's width to each side. */
function comb(g: Gray, found: MatCard[], t: Titles, nameOf: (row: number) => number, tell: (found: MatCard[]) => void, each: number | null, /** What was looked at before, which needs no looking at again */ tried: Set<string>, last = false): MatCard[] {
  const sure = found.filter(c => c.sure); if (sure.length < 3) return found;
  const at = sure.map(c => placeOf(c.quad)), mid = at.map(p => p.w).sort((a, b) => a - b)[at.length >> 1], size = plane(at.map(p => ({ x: p.x, y: p.y, v: p.w })), mid * 0.06), lean = plane(at.map(p => ({ x: p.x, y: p.y, v: p.turn })), 0.08);
  const tall = (y: number, x: number) => (size(x, y) * 88) / 63;
  // Piles that were read in pieces are one column
  const columns: MatCard[][] = [];
  for (const c of [...found].sort((a, b) => Number(b.sure) - Number(a.sure))) {
    const p = placeOf(c.quad), on = columns.filter(l => l.some(o => Math.abs(placeOf(o.quad).x - p.x) < mid * 0.45));
    if (on.length) { on[0].push(c); for (const l of on.slice(1)) { on[0].push(...l); columns.splice(columns.indexOf(l), 1); } } else columns.push([c]);
  }
  if (last && each) for (const c of beside(columns.filter(l => l.length > 1).map(l => l.map(c => placeOf(c.quad)).sort((a, b) => a.y - b.y)), columns.flat().map(c => placeOf(c.quad)), g, size, lean, t, nameOf)) columns.push([{ ...c, column: columns.length, sure: true }]);
  const done: MatCard[] = [];
  columns.forEach((all, column) => {
    const l = all.filter(c => c.sure && !all.some(o => o !== c && o.sure && twice(o, c))).sort((a, b) => placeOf(a.quad).y - placeOf(b.quad).y), guesses = all.filter(c => !c.sure);
    const show = () => tell([...done, ...l.map(c => ({ ...c, column })), ...columns.slice(column + 1).flat()]);
    // One card in full view may be one on its own, but also the lowest of a pack of which nothing else was read
    if (!l.length || l.length < 2 && !l[0].strip && !each) { done.push(...all.map(c => ({ ...c, column }))); return; }
    /** How far across the column is at a height. By all its cards, as the two next to a gap may both lie off to one side. */
    const across = (y: number): number | null => {
      if (l.length < 5) return null;
      const p = l.map(c => placeOf(c.quad)), n = p.length, my = p.reduce((s, o) => s + o.y, 0) / n, mx = p.reduce((s, o) => s + o.x, 0) / n, yy = p.reduce((s, o) => s + (o.y - my) ** 2, 0), xy = p.reduce((s, o) => s + (o.y - my) * (o.x - mx), 0);
      // From too short a piece it can't be told where the rest is
      return y > p[0].y - Math.sqrt(yy / n) * 1.5 && y < p[n - 1].y + Math.sqrt(yy / n) * 1.5 ? mx + (xy / yy) * (y - my) : null;
    };
    /** The clearest title between two heights, with the top edge near the line from one place to the other */
    // One that's known to be missing may be paler, under a light, as long as no other name comes near
    const seek = (from: Place, to: Place, lo: number, hi: number, [aside, by, turns, most = 3]: Look): MatCard | null => {
      const high = tall((lo + hi) / 2, from.x), n = Math.max(1, Math.ceil((hi - lo) / (high * 0.16))), half = (hi - lo) / n / 2 / high;
      for (let i = 0; i < n; i++) {
        const y = lo + (hi - lo) * ((i + 0.5) / n), x = across(y) ?? from.x + ((to.x - from.x) * (y - from.y)) / (to.y - from.y || 1), w = size(x, y), turn = lean(x, y);
        const f = between(g, quadOf({ x: x + aside * w * Math.cos(turn), y: y + aside * w * Math.sin(turn), w: w * by, turn }), t, nameOf, -half, half, turns, most).filter(f => legible(f) || !!each && f.score > 0.58 && f.lead > 0.14)[0];
        if (f) return { ...f, column, sure: true };
      }
      return null;
    };
    const key = (c: MatCard | undefined) => c ? middleOf(c.quad).map(v => Math.round(v / 3)).join() : "end";
    /** The spaces where a card can be: between two, past the topmost, and past the lowest when something lies on it */
    const spaces = () => {
      const all: { i: number; from: Place; to: Place; lo: number; hi: number; room: number }[] = [];
      for (let i = 0; i <= l.length; i++) {
        const up = l[i - 1], low = l[i], a = placeOf((up ?? low).quad), high = tall(a.y, a.x);
        if (up && low) { const b = placeOf(low.quad), lo = a.y + high * LEAST, hi = b.y - high * LEAST; if (hi > lo && (up.strip || b.y - a.y < high * 0.95)) all.push({ i, from: a, to: b, lo, hi, room: b.y - a.y }); continue; }
        if (up && !up.strip) continue;
        // On along the line it has
        const way = up ? 1 : -1, other = placeOf(l[up ? Math.max(0, l.length - 4) : Math.min(3, l.length - 1)].quad), slope = Math.abs(other.y - a.y) > high * 0.2 ? (other.x - a.x) / (other.y - a.y) : -Math.tan(a.turn);
        const far = way > 0 ? Math.min(g.height - a.y - high * 0.12, high * 0.5) : Math.min(a.y + high * TOP, high * 0.5); if (far <= high * LEAST) continue;
        const near = a.y + way * high * LEAST, end = a.y + way * far; all.push({ i, from: a, to: { ...a, x: a.x + slope * way * far, y: end }, lo: Math.min(near, end), hi: Math.max(near, end), room: high * 0.3 });
      }
      return all.sort((a, b) => b.room - a.room);
    };
    // The likeliest way a card can lie in every space first, then the less likely ones, until the pack is complete
    search: while (!(each && l.length >= each) && l.length < 40) {
      const all = spaces(), usual = l.length > 4 ? l.slice(1).map((c, i) => placeOf(c.quad).y - placeOf(l[i].quad).y).sort((a, b) => a - b)[(l.length - 1) >> 1] : 0;
      for (const [n, look] of (last && each && l.length > each / 2 ? CLOSE : COMB).entries()) for (const s of all) {
        // Without a number to reach, only where there's clearly room for one more
        if (!each && n > 0 && s.room < usual * 1.5 && s.i > 0) continue;
        const k = `${key(l[s.i - 1])} ${key(l[s.i])} ${n} ${Math.round(Math.log(size(s.from.x, s.from.y)) * 50)} ${Math.round(lean(s.from.x, s.from.y) * 25)}`; if (tried.has(k)) continue; tried.add(k);
        const f = seek(s.from, s.to, s.lo, s.hi, look); if (!f) continue;
        l.splice(s.i, 0, f); show(); continue search;
      }
      break;
    }
    if (!last) { done.push(...l.map(c => ({ ...c, column })), ...guesses.map(c => ({ ...c, column }))); return; }
    // What couldn't be read, where there's room for a card that is still missing
    const room = each ? Math.max(0, each - l.length) : 40, apart = (c: MatCard) => { const p = placeOf(c.quad), high = tall(p.y, p.x); return l.every(o => Math.abs(placeOf(o.quad).y - p.y) > high * LEAST * 0.9); };
    const kept: MatCard[] = []; for (const c of guesses.filter(apart).sort((a, b) => b.score + b.lead - a.score - a.lead)) if (kept.length < room && kept.every(o => Math.abs(placeOf(o.quad).y - placeOf(c.quad).y) > mid * 0.1)) kept.push(c);
    done.push(...[...l, ...kept].map(c => ({ ...c, column })));
  });
  return done;
}
/** A card from a column next to the outermost ones, where the photo cut it off so far that no card was recognized whole */
function beside(columns: Place[][], all: Place[], g: Gray, size: (x: number, y: number) => number, lean: (x: number, y: number) => number, t: Titles, nameOf: (row: number) => number): Found[] {
  const middle = (l: Place[]) => l.reduce((n, p) => n + p.x, 0) / l.length, across = [...columns].sort((a, b) => middle(a) - middle(b)); if (across.length < 3) return [];
  const gaps = across.slice(1).map((l, i) => middle(l) - middle(across[i])).sort((a, b) => a - b), gap = gaps[gaps.length >> 1], out: Found[] = [];
  const top = Math.min(...all.map(p => p.y)), low = Math.max(...all.map(p => p.y));
  for (const [l, way] of [[across[0], -1], [across[across.length - 1], 1]] as [Place[], number][]) {
    const a = l[0], b = l[l.length - 1], slope = b.y - a.y > a.w ? (b.x - a.x) / (b.y - a.y) : 0, x = (y: number) => a.x + slope * (y - a.y) + way * gap;
    side: for (const aside of [0, -0.25, 0.25]) for (let y = top - a.w * 0.1; y < low + a.w * 0.1;) {
      const w = size(x(y), y), at = x(y) + aside * w, turn = lean(at, y); y += w * 0.22;
      // No more than a third of it can be missing, and it isn't a card that is known
      if (at < w * 0.1 || at > g.width - w * 0.1 || all.some(p => Math.abs(p.x - at) < w * 0.5)) continue;
      const f = between(g, quadOf({ x: at, y, w, turn }), t, nameOf, -0.08, 0.08, TURNS, 3).find(legible);
      if (f) { out.push(f); break side; }
    }
  }
  return out;
}
/** The same card, seen a second time a little off and less clearly: two that lie open can't be on each other */
const twice = (o: MatCard, c: MatCard) => !o.strip && !c.strip && o.row === c.row && (o.score > c.score || o.score === c.score && o.quad[1] < c.quad[1]) && Math.hypot(middleOf(o.quad)[0] - middleOf(c.quad)[0], middleOf(o.quad)[1] - middleOf(c.quad)[1]) < widthOf(o.quad) * 0.8;
/** The closest two titles are, in card heights */
const LEAST = 0.08;
/** Where to look: how far to the side and at what size (of a card's width), and turned how much. The likeliest first.
 *  Stuart's own columns stray 0.13 to the side and 0.10 in turn, with names 0.12 to 0.32 of a card apart; this allows half as much again. */
type Look = [aside: number, size: number, turns: number[], /** Places to look into */ most?: number];
const ASKEW = [-0.15, -0.12, -0.09, 0.09, 0.12, 0.15], COMB: Look[] = [[0, 1, TURNS], [0, 1, ASKEW], [-0.19, 1, TURNS], [0.19, 1, TURNS], [0, 0.96, TURNS], [0, 1.04, TURNS], [-0.19, 1, ASKEW], [0.19, 1, ASKEW]];
/** Before giving up on a pack that's short: more finely, as one in the glare of a lamp is only recognized from close by */
const FINE = [-0.075, -0.045, -0.015, 0.015, 0.045, 0.075], CLOSE: Look[] = [...COMB, [0.03, 0.99, FINE, 8], [-0.03, 1.01, FINE, 8], [0.08, 1.01, FINE, 8], [-0.08, 0.99, FINE, 8]];
export interface MatCard extends Found { /** Which pile it is in, counting from the lowest cards found */ column: number; /** Off when it is only a guess */ sure: boolean }
const WIDTH = 1000, same = (a: Quad, b: Quad) => { const [x, y] = middleOf(a), [u, v] = middleOf(b); return Math.hypot(x - u, y - v) < widthOf(a) * 0.08; };
const ROUND = [[0, 0, 0, 0], [1, 0, 0, 0], [-1, 0, 0, 0], [0, 1, 0, 0], [0, -1, 0, 0], [0, 0, 1, 0], [0, 0, -1, 0], [0, 0, 0, 1], [0, 0, 0, -1], [1, 1, 0, 0], [-1, -1, 0, 0], [1, -1, 0, 0], [-1, 1, 0, 0], [1, 0, 1, 0], [-1, 0, -1, 0], [1, 0, -1, 0], [-1, 0, 1, 0]];
