// Many dot products at once, four numbers at a time in WebAssembly (scripts/scan-wasm/dots.wat), or one by one where that is missing

const CODE = "AGFzbQEAAAABCQFgBX9/f39/AAMDAgAABQMBAAEHGgMGbWVtb3J5AgAEZG90cwAABmdhdGhlcgABCo8CAsABAgJ/AnsgACADQQJ0aiEGAkADQCACRQ0B/QwAAAAAAAAAAAAAAAAAAAAAIQf9DAAAAAAAAAAAAAAAAAAAAAAhCCAAIQUDQCAHIAX9AAQAIAH9AAQA/eYB/eQBIQcgCCAF/QAEECAB/QAEEP3mAf3kASEIIAVBIGohBSABQSBqIQEgBSAGSQ0ACyAHIAj95AEhByAEIAf9HwAgB/0fAZIgB/0fAiAH/R8DkpI4AgAgBEEEaiEEIAJBAWshAgwACwsLSwEBfwJAA0AgAkUNAUEAIQUDQCAEIAVqIAAgBWr9AAQA/QsEACAFQRBqIgUgA0kNAAsgBCADaiEEIAAgAWohACACQQFrIQIMAAsLCw==";
interface Code { memory: WebAssembly.Memory; dots(vec: number, mat: number, count: number, n: number, out: number): void; gather(from: number, stride: number, rows: number, wide: number, to: number): void }

/** A piece of memory the sums work on. `take` hands out room in it; places are in numbers, not bytes. */
export class Sums {
  readonly f: Float32Array;
  private code: Code | null = null;
  private used = 0;
  constructor(numbers: number, plain = false) {
    if (!plain) try { this.code = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(CODE), c => c.charCodeAt(0)))).exports as unknown as Code; this.code.memory.grow(Math.ceil(numbers / 16384)); } catch { this.code = null; }
    this.f = this.code ? new Float32Array(this.code.memory.buffer) : new Float32Array(numbers + 16);
  }
  take(n: number): number { const at = this.used; this.used += (n + 7) & ~7; if (this.used > this.f.length) throw new Error("No room left"); return at; }
  /** f[out + i] = vec · row i of mat, for rows of n numbers (a multiple of 8) */
  dots(vec: number, mat: number, count: number, n: number, out: number) {
    if (this.code) return this.code.dots(vec * 4, mat * 4, count, n, out * 4);
    const f = this.f;
    for (let i = 0; i < count; i++, mat += n) { let v = 0, w = 0; for (let k = 0; k < n; k += 4) { v += f[vec + k] * f[mat + k] + f[vec + k + 1] * f[mat + k + 1]; w += f[vec + k + 2] * f[mat + k + 2] + f[vec + k + 3] * f[mat + k + 3]; } f[out + i] = v + w; }
  }
  /** Rows of `wide` numbers (a multiple of 4) that are `stride` apart, copied to one after another */
  gather(from: number, stride: number, rows: number, wide: number, to: number) {
    if (this.code) return this.code.gather(from * 4, stride * 4, rows, wide * 4, to * 4);
    for (let y = 0; y < rows; y++) this.f.copyWithin(to + y * wide, from + y * stride, from + y * stride + wide);
  }
}
