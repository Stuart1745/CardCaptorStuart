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
export function fullCards(p: Pixels, m: Matcher, corners: Corners, t: Titles, nameOf: (row: number) => number, g: Gray, under: (f: Found, sure: boolean) => Quad[]): Found[] {
  // The title is read as well: it settles what the picture leaves open, and a bare piece of mat has none
  const check = (f: Found): Found | null => {
    if (f.score < 0.4) return null;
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
      for (const [near, far] of [[-0.24, -0.06], [-0.45, -0.24]]) for (const [size, turns] of LOOKS.slice(0, 2)) {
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
  const w = sure.sort((a, b) => a - b)[sure.length >> 1];
  // Again in between, as some are only caught from close by
  for (const shift of [[0, 0], [0.5, 0.5], [0.5, 0], [0, 0.5]] as [number, number][]) for (const at of spots(w, 0.29, shift)) if (!taken(...at)) { const f = tryAt(...at, w); if (!f || Math.abs(Math.log(widthOf(f.quad) / w)) > 0.3) continue; const c = check(f); if (c) pile(c); }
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
  if (outside > N / 8) return null;
  n = Math.sqrt(n);
  if (n < 6) return null;
  for (let i = 0; i < N; i++) out[i] /= n;
  return out;
}

/** The title bars of the cards that could be there, from their pictures */
export class Titles {
  readonly rows: number[]; readonly sums: Sums;
  /** Where things are in `sums`: a strip, all titles, the axes (the mean after them), titles in short, answers, and a flattened column */
  private strip: number; private full: number; private axes: number; private low: number; private q: number; private out: number; readonly flat: number;
  private still = new Float32Array(DIMS); private kinds = 0;
  constructor(pictures: { row: number; picture: Pixels }[], plain = false) {
    const all = pictures.flatMap(({ row, picture }) => { const a = new Float32Array(N), q: Quad = [0, 0, picture.width, 0, picture.width, picture.height, 0, picture.height]; const h = homography(q, 1, 1), g = gray(picture), part = new Float32Array(N);
      // Sharper than a card in the photo, so each point is the average of nine around it
      for (const up of [-1, 0, 1]) for (const dx of [-1, 0, 1]) { sample(g, h, (up * TALL) / SH / 3, (dx * WIDE) / SW / 3, 0, part); for (let i = 0; i < N; i++) a[i] += part[i] / 9; }
      const e = even(a); return e ? [{ row, e }] : []; });
    const n = all.length, s = this.sums = new Sums((n + DIMS + 2) * N + n * (DIMS + 1) + DIMS + FLAT + 100, plain);
    this.rows = all.map(t => t.row);
    this.strip = s.take(N); this.full = s.take(n * N); this.axes = s.take((DIMS + 1) * N); this.low = s.take(n * DIMS); this.q = s.take(DIMS + 1); this.out = s.take(Math.max(n, DIMS + 1)); this.flat = s.take(FLAT);
    all.forEach((t, i) => s.f.set(t.e, this.full + i * N));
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
      this.kinds++;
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
    let best = -1; for (let i = out, end = out + this.kinds; i < end; i++) if (f[i] > best) best = f[i];
    return best + f[q + DIMS] / size;
  }
  match(e: Float32Array, i: number): number { const s = this.sums; s.f.set(e, this.strip); s.dots(this.strip, this.full + i * N, 1, N, this.out); return s.f[this.out]; }
  private scores(e: Float32Array): Float32Array { const s = this.sums; s.f.set(e, this.strip); s.dots(this.strip, this.full, this.rows.length, N, this.out); return s.f.subarray(this.out, this.out + this.rows.length); }
  top(e: Float32Array): { at: number; score: number } { const l = this.scores(e); let at = 0; for (let i = 1; i < l.length; i++) if (l[i] > l[at]) at = i; return { at, score: l[at] }; }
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
  const flat = new Float32Array(rows * ACROSS), lit = t.sums.f.subarray(t.flat, t.flat + rows * ACROSS), energy = new Float32Array(rows * ACROSS);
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
        if (x >= 0) { const m = s / c; lit[r + x] = flat[r + x] < 0 ? 0 : (flat[r + x] - m) / (Math.sqrt(Math.max(0, q / c - m * m)) + 9); }
      }
      let e = 0; for (let x = 0; x < ACROSS; x++) { e += lit[r + x] ** 2; energy[r + x] = e; }
    }
    for (let y = 0; y + SH * 2 <= rows; y++) { const up = far - y * PITCH + PITCH; if (up < near) break; for (let x = 0; x <= SIDE * 2; x++) {
      let n = 0; for (let k = 0; k < SH; k++) { const r = (y + k * 2) * ACROSS + x; n += energy[r + SW - 1] - (x ? energy[r - 1] : 0); }
      n = Math.sqrt(n); if (n < 6) continue;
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
    let now = { ...c, grow: 1, s: -1 }, step = [0.004, 0.012, 0.012, 0.012];
    // One that shows promise is followed until it sits still: the next card up is looked for from where this one is
    for (let round = 0; round < 24 && step[0] > 0.0008 && (round < 3 || now.s > 0.4); round++) {
      let better = now;
      for (const [u, d, r, g] of ROUND) { const up = now.up + u * step[0], dx = now.dx + d * step[1], turn = now.turn + r * step[2], grow = now.grow + g * step[3]; if (Math.abs(grow - 1) > 0.08) continue; sample(p, h, up, dx, turn, a, grow); const e = even(a); if (!e) continue; const s = t.match(e, at); if (s > better.s) better = { ...now, up, dx, turn, grow, s }; }
      if (better === now) step = step.map(v => v / 2);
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
const LOOKS: [number, number[]][] = [[1, TURNS], [1, [-0.12, -0.09, 0.09, 0.12]], [0.95, TURNS], [1.05, TURNS]];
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
export function readMat(photo: Pixels, m: Matcher, corners: Corners, t: Titles, nameOf: (row: number) => number, tell: (found: MatCard[]) => void = () => {}): MatCard[] {
  const small = shrink(photo, Math.max(1, Math.round(Math.max(photo.width, photo.height) / WIDTH))), k = photo.width / small.width;
  let best: MatCard[] = [];
  const whole = (l: MatCard[], turn: number) => l.map(c => ({ ...c, quad: back(c.quad, turn, small.width, small.height).map(v => v * k) as Quad }));
  for (const turn of [0, 2, 1, 3]) {
    const l = readUpright(turned(small, turn), m, corners, t, nameOf, f => { if (f.length >= 3) tell(whole(f, turn)); });
    if (l.length > best.length) best = whole(l, turn);
    // A pool has plenty; one or two may be a mistake made upside down
    if (best.filter(c => c.sure).length >= 3) break;
  }
  return best;
}
function readUpright(p: Pixels, m: Matcher, corners: Corners, t: Titles, nameOf: (row: number) => number, tell: (found: MatCard[]) => void): MatCard[] {
  const g = gray(p), out: MatCard[] = [];
  let column = 0, piles = 0;
  fullCards(p, m, corners, t, nameOf, g, (f, sure) => {
    out.push({ ...f, column, sure });
    const steps: { f: Found & { up: number }; from: Quad }[] = []; let joined: (typeof steps)[number] | null = null;
    for (let q = f.quad; steps.length < 40;) { const u = above(g, q, t, nameOf, steps.length > 0 || piles > 1); if (!u) break; if (out.some(o => o.column !== column && same(o.quad, u.quad))) { joined = { f: u, from: q }; break; } steps.push({ f: u, from: q }); q = u.quad; }
    const usual = steps.map(s => s.f.up).sort((a, b) => a - b)[steps.length >> 1];
    for (const { f: u, from } of joined && usual ? [...steps, joined] : steps) {
      // A gap about twice as tall as usual hides a card whose title didn't read
      for (let i = 1, n = Math.round(u.up / usual); i < n; i++) { const mid = (u.up * i) / n, [x] = between(g, from, t, nameOf, Math.max(0.05, mid - 0.06), mid + 0.06); if (x) out.push({ ...x, column, sure: false }); }
      if (u !== joined?.f) out.push({ ...u, column, sure: true });
    }
    column++; if (steps.length > 1) piles++;
    tell(out);
    return steps.map(s => s.f.quad);
  });
  return out;
}
export interface MatCard extends Found { /** Which pile it is in, counting from the lowest cards found */ column: number; /** Off when it is only a guess */ sure: boolean }
const WIDTH = 1000, same = (a: Quad, b: Quad) => { const [x, y] = middleOf(a), [u, v] = middleOf(b); return Math.hypot(x - u, y - v) < widthOf(a) * 0.08; };
const ROUND = [[0, 0, 0, 0], [1, 0, 0, 0], [-1, 0, 0, 0], [0, 1, 0, 0], [0, -1, 0, 0], [0, 0, 1, 0], [0, 0, -1, 0], [0, 0, 0, 1], [0, 0, 0, -1], [1, 1, 0, 0], [-1, -1, 0, 0], [1, -1, 0, 0], [-1, 1, 0, 0], [1, 0, 1, 0], [-1, 0, -1, 0], [1, 0, -1, 0], [-1, 0, 1, 0]];
