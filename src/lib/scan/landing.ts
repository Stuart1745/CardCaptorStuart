// Notices a second copy of the same card landing on the first, as a card slinger or a dealing hand
// does. The card looks the same before and after, so the clue is in between: something covers it,
// then all is still again, while the table around it hasn't moved. If that has, the camera moved.

import { straighten, type Pixels, type Quad } from "./vision";

const W = 20, H = 28;
/** Average change in brightness (0-255): enough to say the card was covered, that nothing is moving, and that the table is where it was */
const COVERED = 13, QUIET = 5, AROUND = 9;
/** Frames in a row the card must hold still, and how far its corners may wander meanwhile (share of its width) */
const STILL = 3, WANDER = 0.014;

interface Rest { quad: Quad; view: Float32Array; around: Float32Array }

export class Landing {
  private rest: Rest | null = null;
  private last: Quad | null = null;
  private before: Float32Array | null = null;
  private still = 0;
  private covered = false;

  reset() { this.rest = this.last = this.before = null; this.still = 0; this.covered = false; }

  /** One frame. `quad` is where the card is, or null if it can't be read. True once another copy has landed. */
  see(p: Pixels, quad: Quad | null): boolean {
    const { rest, last, before } = this;
    let moving = false;
    if (rest) {
      const now = view(p, rest.quad);
      moving = !!before && change(now, before) > QUIET;
      this.before = now;
      // A card that only shifted, as in a hand, still looks like itself where it is now
      if (change(now, rest.view) > COVERED && (!quad || change(view(p, quad), rest.view) > COVERED)) this.covered = true;
    }
    const wide = quad ? Math.hypot(quad[2] - quad[0], quad[3] - quad[1]) : 0;
    this.still = !quad || moving ? 0 : last && quad.every((v, i) => Math.abs(v - last[i]) < wide * WANDER) ? this.still + 1 : 1;
    this.last = quad;
    if (!quad || this.still < STILL) return false;
    const next: Rest = { quad, view: view(p, quad), around: around(p) };
    const landed = this.covered && !!rest && change(next.around, rest.around) < AROUND;
    this.rest = next;
    this.before = next.view;
    this.covered = false;
    return landed;
  }
}

/** Small and gray, with the overall brightness taken out: the camera keeps adjusting that */
const even = (v: Float32Array) => { let m = 0; for (const x of v) m += x; m /= v.length; return v.map(x => x - m); };
const change = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
function view(p: Pixels, q: Quad): Float32Array {
  const t = straighten(p, q, W, H, 2), v = new Float32Array(W * H);
  for (let i = 0; i < v.length; i++) v[i] = (t[i * 3] + 2 * t[i * 3 + 1] + t[i * 3 + 2]) / 4;
  return even(v);
}
/** The four corners of the frame, where the card isn't */
function around(p: Pixels): Float32Array {
  const n = 6, size = Math.floor(Math.min(p.width, p.height) * 0.12), v = new Float32Array(4 * n * n);
  for (let c = 0; c < 4; c++) for (let i = 0; i < n * n; i++) {
    let s = 0;
    const x0 = (c % 2 ? p.width - size : 0) + Math.floor(((i % n) * size) / n), y0 = (c > 1 ? p.height - size : 0) + Math.floor((Math.floor(i / n) * size) / n);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) s += p.data[((y0 + y) * p.width + x0 + x) * 4 + 1];
    v[c * n * n + i] = s / 16;
  }
  return even(v);
}
