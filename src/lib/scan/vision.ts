// The scanner's eyes: find a card in a camera frame, straighten it and describe it in numbers that
// don't change with the light. Plain arithmetic on pixels, so it runs the same in a browser worker,
// in Node for the tests, and in the Python that trains the index (scripts/scan-index).

export interface Pixels { data: Uint8ClampedArray | Uint8Array; width: number; height: number }
/** Corners clockwise from the card's top left, in pixels */
export type Quad = [number, number, number, number, number, number, number, number];

/** Size of the straightened card the matcher sees */
export const THUMB_W = 40, THUMB_H = 56;
export const FEATURES = 20 * 28 + 2 * 10 * 14;
const ASPECT = 63 / 88;

// --- Finding the card ---

interface Line { angle: number; at: number; score: number }

/**
 * Card outlines in a small grayscale frame, best first. Every nearly upright line is scored by how
 * strong an edge runs along it, then pairs of sides and pairs of ends that make a card's shape are
 * put together. Several are returned on purpose: inner frames look like cards too, and the matcher
 * settles which one is real.
 */
export function findCards(gray: Uint8Array, w: number, h: number, want = 6): Quad[] {
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const a = gray[i - w - 1], b = gray[i - w], c = gray[i - w + 1], d = gray[i - 1], e = gray[i + 1], f = gray[i + w - 1], g = gray[i + w], k = gray[i + w + 1];
    const sx = c + 2 * e + k - a - 2 * d - f, sy = f + 2 * g + k - a - 2 * b - c;
    // Strong and weak edges count more alike than their contrast, so a dark border on a dark table still shows
    const m = Math.abs(sx) + Math.abs(sy), s = m < 24 ? 0 : 1 / Math.sqrt(m);
    gx[i] = Math.abs(sx) > Math.abs(sy) * 1.5 ? Math.abs(sx) * s : 0;
    gy[i] = Math.abs(sy) > Math.abs(sx) * 1.5 ? Math.abs(sy) * s : 0;
  }
  const upright = lines(gx, w, h, false), level = lines(gy, w, h, true);
  const found: { q: Quad; score: number }[] = [];
  for (const l of upright) for (const r of upright) {
    const wide = r.at - l.at;
    if (wide < w * 0.3 || Math.abs(l.angle - r.angle) > 0.09) continue;
    for (const t of level) {
      if (Math.abs(t.angle + (l.angle + r.angle) / 2) > 0.09) continue;
      for (const b of level) {
        const tall = b.at - t.at;
        if (tall <= 0 || Math.abs(t.angle - b.angle) > 0.09) continue;
        const off = Math.abs(Math.log(wide / tall / ASPECT));
        if (off > 0.11) continue;
        const q = [...cross(l, t, w, h), ...cross(r, t, w, h), ...cross(r, b, w, h), ...cross(l, b, w, h)] as Quad;
        const edge = along(gx, gy, w, h, q);
        found.push({ q, score: edge * (1 - off * 3) * (0.75 + 0.25 * Math.min(1, tall / h)) });
      }
    }
  }
  found.sort((a, b) => b.score - a.score);
  const out: Quad[] = [];
  for (const { q } of found) {
    if (out.length >= want) break;
    if (!out.some(o => o.every((v, i) => Math.abs(v - q[i]) < w * 0.012))) out.push(q);
  }
  return out;
}

/** The strongest lines within 15 degrees of upright (or of level, when `flat`). `at` is where they cross the middle. */
function lines(g: Float32Array, w: number, h: number, flat: boolean): Line[] {
  const n = flat ? w : h, m = flat ? h : w, all: Line[] = [], sum = new Float32Array(m + 1);
  for (let a = -10; a <= 10; a++) {
    const slope = a * 0.026;
    sum.fill(0);
    for (let i = 1; i < n; i += 2) {
      const shift = Math.round((i - n / 2) * slope), from = Math.max(1, 1 - shift), to = Math.min(m - 1, m - 1 - shift);
      if (flat) for (let j = from; j < to; j++) sum[j] += g[(j + shift) * w + i];
      else { const row = i * w + shift; for (let j = from; j < to; j++) sum[j] += g[row + j]; }
    }
    for (let j = 2; j < m - 2; j++) {
      const v = sum[j];
      if (v > 0 && v >= sum[j - 1] && v > sum[j + 1]) all.push({ angle: slope, at: j, score: v + (sum[j - 1] + sum[j + 1]) / 2 });
    }
  }
  all.sort((x, y) => y.score - x.score);
  const kept: Line[] = [];
  for (const l of all) {
    if (kept.length >= 14) break;
    if (!kept.some(k => Math.abs(k.at - l.at) < 3 && Math.abs(k.angle - l.angle) < 0.06)) kept.push(l);
  }
  return kept;
}

/** Where an upright line (x = at + (y - h/2)·a) meets a level one (y = at + (x - w/2)·a) */
function cross(v: Line, f: Line, w: number, h: number): [number, number] {
  const x = (v.at + (f.at - (w / 2) * f.angle - h / 2) * v.angle) / (1 - v.angle * f.angle);
  return [x, f.at + (x - w / 2) * f.angle];
}

/** How much of the outline really has an edge under it: 0 to about 1, held back by its weakest side */
function along(gx: Float32Array, gy: Float32Array, w: number, h: number, q: Quad): number {
  let total = 0, worst = 1;
  for (let s = 0; s < 4; s++) {
    const x0 = q[s * 2], y0 = q[s * 2 + 1], x1 = q[(s * 2 + 2) % 8], y1 = q[(s * 2 + 3) % 8], g = s % 2 ? gx : gy;
    let hit = 0;
    for (let k = 3; k <= 45; k++) { // corners are round, so leave them out
      const t = k / 48, x = Math.round(x0 + (x1 - x0) * t), y = Math.round(y0 + (y1 - y0) * t);
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      const i = y * w + x, v = s % 2 ? Math.max(g[i], g[i - 1], g[i + 1]) : Math.max(g[i], g[i - w], g[i + w]);
      hit += Math.min(1, v / 9);
    }
    hit /= 43; total += hit / 4; worst = Math.min(worst, hit);
  }
  return total * 0.5 + worst * 0.5;
}

// --- Straightening ---

/** The map from a flat w×h card to its place in the frame */
export function homography(q: Quad, w: number, h: number): number[] {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
  return [(x1 - x0 + g * x1) / w, (x3 - x0 + k * x3) / h, x0, (y1 - y0 + g * y1) / w, (y3 - y0 + k * y3) / h, y0, g / w, k / h];
}

/** The card (or the part `x,y,pw,ph` of it, as fractions) straightened to w×h RGB. Averages `over`² points a pixel. */
export function straighten(p: Pixels, q: Quad, w: number, h: number, over = 2, part: [number, number, number, number] = [0, 0, 1, 1]): Uint8Array {
  const m = homography(q, 1, 1), out = new Uint8Array(w * h * 3), { data, width, height } = p, n = over * over;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let k = 0; k < n; k++) {
      const u = part[0] + part[2] * (x + ((k % over) + 0.5) / over) / w, v = part[1] + part[3] * (y + (Math.floor(k / over) + 0.5) / over) / h;
      const z = m[6] * u + m[7] * v + 1;
      const px = Math.max(0, Math.min(width - 1.001, (m[0] * u + m[1] * v + m[2]) / z)), py = Math.max(0, Math.min(height - 1.001, (m[3] * u + m[4] * v + m[5]) / z));
      const ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, i = (iy * width + ix) * 4, j = i + (iy + 1 < height ? width * 4 : 0);
      const a = (1 - fx) * (1 - fy), c = fx * (1 - fy), d = (1 - fx) * fy, e = fx * fy;
      r += data[i] * a + data[i + 4] * c + data[j] * d + data[j + 4] * e;
      g += data[i + 1] * a + data[i + 5] * c + data[j + 1] * d + data[j + 5] * e;
      b += data[i + 2] * a + data[i + 6] * c + data[j + 2] * d + data[j + 6] * e;
    }
    const o = (y * w + x) * 3;
    out[o] = r / n + 0.5; out[o + 1] = g / n + 0.5; out[o + 2] = b / n + 0.5;
  }
  return out;
}

// --- Describing ---

/** Brightness evened out block by block, and color with its cast taken away. Must match `raw` in scripts/scan-index. */
export function features(rgb: Uint8Array): Float32Array {
  const out = new Float32Array(FEATURES), Y = new Float32Array(560), cr = new Float32Array(140), cb = new Float32Array(140);
  for (let y = 0; y < THUMB_H; y++) for (let x = 0; x < THUMB_W; x++) {
    const i = (y * THUMB_W + x) * 3, l = rgb[i] * 0.299 + rgb[i + 1] * 0.587 + rgb[i + 2] * 0.114, c = (y >> 2) * 10 + (x >> 2);
    Y[(y >> 1) * 20 + (x >> 1)] += l / 4; cr[c] += (rgb[i] - l) / 16; cb[c] += (rgb[i + 2] - l) / 16;
  }
  const mean = blur9(Y), d = Y.map((v, i) => v - mean[i]), vari = blur9(d.map(v => v * v));
  for (let i = 0; i < 560; i++) out[i] = d[i] / Math.sqrt(vari[i] + 30);
  for (const [at, ch] of [[560, cr], [700, cb]] as const) {
    let m = 0, s = 0;
    for (const v of ch) m += v / 140;
    for (const v of ch) s += (v - m) ** 2 / 140;
    s = Math.sqrt(s) + 6;
    for (let i = 0; i < 140; i++) out[at + i] = ((ch[i] - m) / s) * 0.6;
  }
  return out;
}

/** 9×9 mean of a 20×28 image, mirrored at the edges */
function blur9(a: Float32Array): Float32Array {
  const W = 20, H = 28, mid = new Float32Array(560), out = new Float32Array(560);
  const mirror = (i: number, n: number) => (i < 0 ? -i : i >= n ? 2 * n - 2 - i : i);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let k = -4; k <= 4; k++) s += a[y * W + mirror(x + k, W)]; mid[y * W + x] = s / 9; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let k = -4; k <= 4; k++) s += mid[mirror(y + k, H) * W + x]; out[y * W + x] = s / 9; }
  return out;
}

/** Grayscale copy of an RGBA frame, shrunk by a whole number */
export function shrinkGray(p: Pixels, by: number): { gray: Uint8Array; w: number; h: number } {
  const w = Math.floor(p.width / by), h = Math.floor(p.height / by), gray = new Uint8Array(w * h), n = by * by;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let j = 0; j < by; j++) { let i = ((y * by + j) * p.width + x * by) * 4; for (let k = 0; k < by; k++, i += 4) s += p.data[i] * 77 + p.data[i + 1] * 150 + p.data[i + 2] * 29; }
    gray[y * w + x] = s / n / 256;
  }
  return { gray, w, h };
}
