// Foil or not, from several looks at one card: only for cards whose foil mark can't be read (foil-mark.ts
// is far surer; on the first 87 real cards this one was no better than chance). Foil throws colors that change as the card or phone
// tilts; plain glare only washes a spot toward white. So: line the looks up, and measure how far
// each spot's color moves sideways, not toward gray.

import { THUMB_H, THUMB_W } from "./vision";

/** Colors moving more than this look like foil. Set from the owner's own scans (scripts/usage-report.py). */
export const FOIL_LINE = 0.03;

/** How much colors shift between looks (straightened thumbnails), or null with too few of them. */
export function colorShift(looks: Uint8Array[]): number | null {
  if (looks.length < 4) return null;
  const cells = (THUMB_W / 4) * (THUMB_H / 4), n = looks.length, u = new Float32Array(n * cells), v = new Float32Array(n * cells), use = new Uint8Array(cells).fill(1);
  looks.forEach((t, k) => {
    for (let c = 0; c < cells; c++) {
      let r = 0, g = 0, b = 0;
      const x0 = (c % 10) * 4, y0 = Math.floor(c / 10) * 4;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const i = ((y0 + y) * THUMB_W + x0 + x) * 3; r += t[i]; g += t[i + 1]; b += t[i + 2]; }
      const s = r + g + b;
      if (s > 235 * 48 || s < 25 * 48) use[c] = 0;
      u[k * cells + c] = r / (s + 1); v[k * cells + c] = b / (s + 1);
    }
    // The camera's own color changes move every spot alike
    for (const a of [u, v]) { const m = median(a.subarray(k * cells, (k + 1) * cells)); for (let c = 0; c < cells; c++) a[k * cells + c] -= m; }
  });
  const moved: number[] = [];
  for (let c = 0; c < cells; c++) {
    if (!use[c]) continue;
    let mu = 0, mv = 0;
    for (let k = 0; k < n; k++) { mu += u[k * cells + c] / n; mv += v[k * cells + c] / n; }
    const len = Math.hypot(mu, mv), du = len > 0.01 ? mu / len : 0, dv = len > 0.01 ? mv / len : 0;
    let s = 0;
    for (let k = 0; k < n; k++) { const a = u[k * cells + c] - mu, b = v[k * cells + c] - mv, along = a * du + b * dv; s += a * a + b * b - along * along; }
    moved.push(Math.sqrt(s / n));
  }
  if (moved.length < cells / 3) return null;
  return moved.sort((a, b) => a - b)[Math.floor(moved.length * 0.85)];
}

const median = (a: Float32Array) => Float32Array.from(a).sort()[a.length >> 1];
