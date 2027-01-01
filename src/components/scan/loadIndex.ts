// The card index for the workers that read cards: downloaded once, then kept in this browser.

import { fileSize, idOf, readIndex, type IndexInfo, type ScanIndex } from "@/lib/scan/index-file";
import { Corners } from "@/lib/scan/matcher";
import type { ScanCard } from "./worker";

const CORNERS_SIZE = 595_728;

export async function loadIndex(tell: (done: number, total: number) => void): Promise<{ info: IndexInfo; index: ScanIndex; corners: Corners; downloaded: number }> {
  const info = await (await fetch("/scan/index.json", { cache: "no-cache" })).json() as IndexInfo;
  const cache = await caches.open("ccs-scan").catch(() => null), urls = [...info.files.map(f => `/scan/${f.file}`), `/scan/${info.corners}`];
  const sizes = [...info.files.map((_, i) => fileSize(info, i)), CORNERS_SIZE], total = sizes.reduce((a, b) => a + b);
  let done = 0, downloaded = 0;
  const files: ArrayBuffer[] = [];
  for (const [i, url] of urls.entries()) {
    const have = await (await cache?.match(url))?.arrayBuffer();
    if (have?.byteLength === sizes[i]) { files.push(have); done += have.byteLength; continue; }
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error("The card index couldn't be downloaded. Check your connection and try again.");
    const all = new Uint8Array(sizes[i]), reader = res.body.getReader();
    let at = 0;
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      if (at + r.value.length > all.length) throw new Error("The card index didn't download completely.");
      all.set(r.value, at); at += r.value.length; done += r.value.length; downloaded += r.value.length;
      tell(done, total);
    }
    if (at !== all.length) throw new Error("The card index didn't download completely.");
    files.push(all.buffer);
    await cache?.put(url, new Response(all.slice())).catch(() => {});
  }
  // Older versions of the files
  for (const k of (await cache?.keys()) ?? []) if (!urls.includes(new URL(k.url).pathname)) await cache?.delete(k);
  const corners = new Corners(new Float32Array(files.pop()!));
  return { info, index: readIndex(info, files), corners, downloaded };
}

export function cardOf({ info, ids }: ScanIndex, row: number): ScanCard {
  const [set, setName] = info.sets[info.set[row]], f = Number(info.finishes[row]);
  return { row, id: idOf(ids, row), name: info.names[info.name[row]], set, setName, number: info.number[row], rarity: info.rarity[row], finishes: [f & 1 && "nonfoil", f & 2 && "foil", f & 4 && "etched"].filter(Boolean) as string[] };
}
