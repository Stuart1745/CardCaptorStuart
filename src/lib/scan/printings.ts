// Telling printings with the same art apart. The candidates' own pictures are compared first, to
// learn where they differ (set symbol, collector line, border), and the camera's card is then
// judged only there. No layout is assumed, so odd frames and old cards work the same way.

/** Size of the pictures compared */
export const PRINT_W = 320, PRINT_H = 448;
const B = 16, COLS = PRINT_W / B, ROWS = PRINT_H / B, REACH = 3;
/** How many differing places are compared, and how strongly each counts */
const MOST = 160, SURENESS = 4;

/** RGB or RGBA to grayscale */
export function toGray(p: Uint8Array | Uint8ClampedArray, channels: 3 | 4): Float32Array {
  const out = new Float32Array(p.length / channels);
  for (let i = 0, o = 0; o < out.length; i += channels, o++) out[o] = p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114;
  return out;
}

/** Each block of `a` with its mean removed and scaled to length one, and how much detail it had */
function blocks(a: Float32Array) {
  const unit = new Float32Array(COLS * ROWS * B * B), detail = new Float32Array(COLS * ROWS);
  for (let k = 0; k < COLS * ROWS; k++) {
    const x0 = (k % COLS) * B, y0 = Math.floor(k / COLS) * B, o = k * B * B;
    let m = 0, n = 0;
    for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) m += a[(y0 + y) * PRINT_W + x0 + x];
    m /= B * B;
    for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) { const v = a[(y0 + y) * PRINT_W + x0 + x] - m; unit[o + y * B + x] = v; n += v * v; }
    detail[k] = Math.sqrt(n / (B * B));
    n = Math.sqrt(n) || 1;
    for (let i = 0; i < B * B; i++) unit[o + i] /= n;
  }
  return { unit, detail };
}

/** How alike block k is to the same place in `b`, allowing a few pixels of drift: -1 to 1 */
function alike(unit: Float32Array, k: number, b: Float32Array, reach: number): number {
  const x0 = (k % COLS) * B, y0 = Math.floor(k / COLS) * B, o = k * B * B;
  let best = -1;
  for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
    const X = x0 + dx, Y = y0 + dy;
    if (X < 0 || Y < 0 || X + B > PRINT_W || Y + B > PRINT_H) continue;
    let s = 0, m = 0, n = 0;
    for (let y = 0; y < B; y++) for (let x = 0, i = (Y + y) * PRINT_W + X, u = o + y * B; x < B; x++, i++, u++) { const v = b[i]; s += unit[u] * v; m += v; n += v * v; }
    const d = Math.sqrt(Math.max(0, n - (m * m) / (B * B)));
    if (d > 8) best = Math.max(best, s / d);
  }
  return best;
}

/** Where a set of candidates differ, worked out once and used for every look at the card. */
export interface Differences { candidates: Float32Array[]; detail: Float32Array[]; places: { k: number; w: number }[] }

export function findDifferences(candidates: Float32Array[]): Differences {
  const own = candidates.map(blocks), n = candidates.length, places: { k: number; w: number }[] = [];
  for (let k = 0; k < COLS * ROWS; k++) {
    let differ = 0;
    for (let i = 0; i < n && differ < 1; i++) for (let j = 0; j < n && differ < 1; j++) {
      if (i !== j && own[i].detail[k] > 6) differ = Math.max(differ, own[j].detail[k] > 3 ? Math.min(1, 1 - alike(own[i].unit, k, candidates[j], 1)) : 1);
    }
    if (differ > 0.35) places.push({ k, w: differ });
  }
  // The clearest differences decide; a long tail of faint ones is mostly scanning noise
  places.sort((a, b) => b.w - a.w);
  return { candidates, detail: own.map(o => o.detail), places: places.slice(0, MOST) };
}

/**
 * Which candidate the camera's card is, as chances that add up to 1. `card` is PRINT_W×PRINT_H
 * grayscale, like the candidates. An even split means no difference could be seen.
 */
export function comparePrintings(card: Float32Array, { candidates, detail, places }: Differences): number[] {
  const n = candidates.length, total = new Float64Array(n), mine = blocks(card);
  let seen = 0;
  for (const { k, w } of places) {
    if (mine.detail[k] < 2.5) continue; // washed out by glare or too dark
    const s = candidates.map((c, i) => (detail[i][k] < 5 ? 0.15 : Math.max(0, alike(mine.unit, k, c, REACH)))), mean = s.reduce((a, b) => a + b, 0) / n;
    for (let i = 0; i < n; i++) total[i] += w * (s[i] - mean);
    seen++;
  }
  if (!seen) return candidates.map(() => 1 / n);
  const e = Array.from(total, t => Math.exp(Math.max(-30, Math.min(30, t * SURENESS)))), sum = e.reduce((a, b) => a + b, 0);
  return e.map(v => v / sum);
}
