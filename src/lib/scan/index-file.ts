// The scanner's index as it is published in public/scan (made by scripts/scan-index/build.py).

import { FEATURES } from "./vision";

/** index.json: one entry per printing in every column, in the order of the numbers in the .bin files */
export interface IndexInfo {
  built: string; files: { file: string; count: number }[];
  /** The network that fixes outlines (Corners in matcher.ts) */
  corners: string;
  dims: number; scale: number; count: number;
  names: string[];
  /** The last three are missing only from a set Scryfall no longer lists */
  sets: [code: string, name: string, released: string, kind?: string, parent?: string, standard?: number][];
  /** Cards from other sets in a set's boosters: collector numbers by set (lib/scan/sets.ts) */
  boxes?: Record<string, Record<string, string[]>>;
  name: number[]; set: number[]; number: string[];
  /** C U R M S B, one letter a printing */
  rarity: string;
  /** 1 non-foil, 2 foil, 4 etched, added together; one digit a printing */
  finishes: string;
  /** Printings with the same picture share a number */
  art: number[];
}
export interface ScanIndex { info: IndexInfo; mean: Float32Array; project: Float32Array; vectors: Int8Array; ids: Uint8Array }

/** Bytes in one of the files. The first also starts with how to describe a card. */
export const fileSize = (info: IndexInfo, i: number) => info.files[i].count * (info.dims + 16) + (i ? 0 : FEATURES * 4 * (1 + info.dims));

/** Put the files together: the big one, then what has been added since it was made. */
export function readIndex(info: IndexInfo, files: ArrayBuffer[]): ScanIndex {
  const vectors = new Int8Array(info.count * info.dims), ids = new Uint8Array(info.count * 16), a = FEATURES * 4, b = a + FEATURES * info.dims * 4;
  let row = 0;
  files.forEach((bin, i) => {
    if (bin.byteLength !== fileSize(info, i)) throw new Error("The card index didn't download completely.");
    const at = i ? 0 : b, n = info.files[i].count;
    vectors.set(new Int8Array(bin, at, n * info.dims), row * info.dims);
    ids.set(new Uint8Array(bin, at + n * info.dims), row * 16);
    row += n;
  });
  if (row !== info.count) throw new Error("The card index didn't download completely.");
  return { info, mean: new Float32Array(files[0], 0, FEATURES), project: new Float32Array(files[0], a, FEATURES * info.dims), vectors, ids };
}

export function idOf(ids: Uint8Array, row: number): string {
  const h = Array.from(ids.subarray(row * 16, row * 16 + 16), v => v.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
