// Tests the card scanner on real card pictures laid on a table, tilted, dimmed and blurred: that
// the published index loads, and that the right card and printing come back.
//   npm run test:scan
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { colorShift } from "../src/lib/scan/foil";
import { foilFrom, readMark } from "../src/lib/scan/foil-mark";
import { idOf, readIndex, type IndexInfo } from "../src/lib/scan/index-file";
import { Landing } from "../src/lib/scan/landing";
import { Corners, Matcher, cardShape, recognize, trust } from "../src/lib/scan/matcher";
import { PRINT_H, PRINT_W, comparePrintings, findDifferences, toGray } from "../src/lib/scan/printings";
import { inPicks, pickNames, releases } from "../src/lib/scan/sets";
import { straighten, type Quad } from "../src/lib/scan/vision";

let failed = 0;
const ok = (what: string, pass: boolean, detail: unknown = "") => { console.log(`${pass ? "ok  " : "FAIL"} ${what} ${detail}`); if (!pass) failed++; };
let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const info = JSON.parse(readFileSync("public/scan/index.json", "utf8")) as IndexInfo;
const index = readIndex(info, info.files.map(f => { const b = readFileSync(`public/scan/${f.file}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; }));
const net = readFileSync(`public/scan/${info.corners}`), corners = new Corners(new Float32Array(net.buffer.slice(net.byteOffset, net.byteOffset + net.length)));
const m = new Matcher(index.mean, index.project, index.vectors, info.dims, info.scale);
ok("the index covers every printing", info.count > 90_000 && [info.name, info.set, info.number, info.rarity, info.finishes, info.art].every(c => c.length === info.count), info.count);

// The set filter: tabs, and what comes in a box
{
  const all = releases(info.sets, info.boxes ?? {}, "2026-12-24"), of = (code: string) => all.find(r => r.code === code)!, tab = (code: string) => of(code).tab;
  ok("sets are in the right tabs", [["trk", "standard"], ["blb", "standard"], ["neo", "old"], ["blc", "commander"], ["cmr", "commander"], ["sld", "secret"], ["slz", "secret"], ["pblb", "promo"], ["mh3", "other"], ["nau", "soon"], ["tblb", null], ["big", null], ["otp", null]].every(([c, t]) => tab(c!) === t));
  ok("Standard is newest first and has no unreleased set", (l => l.length > 10 && l.every((r, i) => r.released <= "2026-12-24" && (!i || r.released <= l[i - 1].released)))(all.filter(r => r.tab === "standard")));
  const count = (picks: string[]) => { const f = inPicks(info, picks), n: Record<string, number> = {}; for (let i = 0; i < info.count; i++) if (f(i)) { const c = info.sets[info.set[i]][0]; n[c] = (n[c] ?? 0) + 1; } return n; };
  const blb = count(of("blb").picks), otj = count(of("otj").picks);
  ok("a Bloomburrow box: the set and its ten Special Guests", Object.keys(blb).sort().join() === "blb,spg" && blb.spg === 10 && blb.blb > 300, JSON.stringify(blb));
  ok("an Outlaws box: with Breaking News and The Big Score", otj.otp >= 65 && otj.big >= 30 && otj.spg === 10, JSON.stringify(otj));
  ok("two boxes keep their own Special Guests", count([...of("blb").picks, ...of("dsk").picks]).spg === 20);
  ok("a pick without its parts, as saved before", Object.keys(count(["blb"])).join() === "blb");
  ok("a box is one name in the list", pickNames([...of("otj").picks, "potj"], all).map(p => p.code).join() === "OTJ,POTJ");
}

const picture = async (row: number) => {
  const id = idOf(index.ids, row), r = await fetch(`https://cards.scryfall.io/normal/front/${id[0]}/${id[1]}/${id}.jpg`, { headers: { "User-Agent": "CardBrowser/1.0" } });
  if (!r.ok) throw new Error(`Scryfall answered ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
};
const W = 720, H = 1280, N = 48;
/** The card on a wooden table, as the camera would hand it over */
async function photo(jpg: Buffer) {
  const { data: c, info: s } = await sharp(jpg).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(W * H * 3), a = (rnd() - 0.5) * 0.16, wide = W * (0.62 + rnd() * 0.22), k = s.width / wide, cx = W / 2 + (rnd() - 0.5) * 50, cy = H / 2 + (rnd() - 0.5) * 60, light = 0.6 + rnd() * 0.5, cos = Math.cos(a) * k, sin = Math.sin(a) * k;
  const grain = Array.from({ length: H }, () => 0.85 + rnd() * 0.3), table = [70 + rnd() * 120, 60 + rnd() * 90, 40 + rnd() * 80];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x - cx) * cos + (y - cy) * sin + s.width / 2, v = (y - cy) * cos - (x - cx) * sin + s.height / 2, o = (y * W + x) * 3;
    const on = u >= 0 && v >= 0 && u < s.width && v < s.height, i = on ? ((v | 0) * s.width + (u | 0)) * 3 : 0, l = light * (0.85 + (0.3 * x) / W);
    for (let ch = 0; ch < 3; ch++) out[o + ch] = Math.min(255, (on ? c[i + ch] : table[ch] * grain[y]) * l + (rnd() - 0.5) * 8);
  }
  return { data: new Uint8Array(await sharp(out, { raw: { width: W, height: H, channels: 3 } }).blur(0.5 + rnd() * 1.2).ensureAlpha().raw().toBuffer()), width: W, height: H };
}

const rows = Array.from({ length: N }, () => Math.floor(rnd() * info.count)), byArt = new Map<number, number[]>();
info.art.forEach((a, i) => byArt.set(a, [...(byArt.get(a) ?? []), i]));
let card = 0, exact = 0, exactInSet = 0, sure = 0, sureRight = 0, ms = 0;
const wrong: string[] = [];
const jpgs = await Promise.all(rows.map(async (r, i) => { await new Promise(d => setTimeout(d, i * 60)); return picture(r); }));
for (const [i, row] of rows.entries()) {
  const p = await photo(jpgs[i]), t = performance.now();
  m.limit(null);
  const s = recognize(p, m, corners);
  ms += performance.now() - t;
  const best = s?.matches[0];
  if (!s || !best || info.name[best.card] !== info.name[row]) { wrong.push(`${info.names[info.name[row]]} (${best?.score.toFixed(2)})`); if (best && best.score > 0.74) ok("a wrong card isn't trusted", false, info.names[info.name[row]]); continue; }
  card++;
  m.limit(Int32Array.from(info.set.flatMap((x, k) => (x === info.set[row] ? [k] : []))));
  if (m.search(s.embedding, 1)[0].card === row) exactInSet++;
  // Look-alikes, as the worker does it
  const like = (byArt.get(info.art[best.card]) ?? []).map(r => ({ r, s: m.score(s.embedding, r) })).filter(x => x.s > best.score - 0.09).sort((a, b) => b.s - a.s).slice(0, 8).map(x => x.r);
  if (like.length < 2) { if (best.card === row) exact++; continue; }
  const pics = await Promise.all(like.map(async r => toGray(new Uint8Array(await sharp(await picture(r)).resize(PRINT_W, PRINT_H).removeAlpha().raw().toBuffer()), 3)));
  const chance = comparePrintings(toGray(straighten(p, s.quad, PRINT_W, PRINT_H), 3), findDifferences(pics)), top = chance.indexOf(Math.max(...chance));
  if (like[top] === row) exact++;
  if (chance[top] > 0.9) { sure++; if (like[top] === row) sureRight++; }
}
ok("finds the right card", card >= N * 0.95, `${card} of ${N}, ${(ms / N).toFixed(0)} ms each; missed: ${wrong.join(", ") || "none"}`);
ok("finds the printing with the set limited", exactInSet >= card * 0.93, `${exactInSet} of ${card}`);
ok("finds the printing among every set", exact >= card * 0.75, `${exact} of ${card}; sure of ${sure} look-alikes, right about ${sureRight}`);

// Pictures of stuck moments are only kept when a card is there: never of the room
{
  const seen = await Promise.all(jpgs.slice(0, 12).map(async j => cardShape(await photo(j), corners)));
  ok("sees that a card is there", seen.filter(Boolean).length >= 11, `${seen.filter(Boolean).length} of 12`);
  const room = (k: number) => ({ width: W, height: H, data: new Uint8Array(W * H * 4).map((_, i) => { const x = (i >> 2) % W, y = (i / 4 / W) | 0, c = i % 4; // a ceiling, a wall and a striped curtain
    return c === 3 ? 255 : y < 500 + k * 30 + x * 0.1 * k ? 170 + c * -14 + (y >> 5) : x > 180 + k * 40 && x < 460 + k * 30 ? 90 + ((x >> 4) % 5) * 28 + c * 9 : 120 + c * 12; }) });
  ok("and that a room isn't one", [0, 1, 2, 3].every(k => !cardShape(room(k), corners)) && !cardShape({ width: W, height: H, data: new Uint8Array(W * H * 4).fill(120) }, corners));
}

// A second copy landing on the first: seen when something slides over a still card, not when the camera moves
const still = await photo(jpgs[0]), other = await photo(jpgs[1]), at = recognize(still, m, corners)!.quad;
/** The other picture's card part laid over the still one, `from` pixels in from the left */
const sliding = (from: number) => ({ ...still, data: still.data.map((v, i) => { const x = ((i / 4) | 0) % W, y = (i / 4 / W) | 0; return x >= from && x < W - 90 && y > H * 0.15 && y < H * 0.85 ? other.data[i] : v; }) });
const moved = (by: number) => ({ ...still, data: still.data.map((_, i, a) => a[(i + by * W * 4 + a.length) % a.length]) });
const watch = (frames: [typeof still, Quad | null][]) => { const l = new Landing(); return frames.map(([f, q]) => l.see(f, q)).filter(Boolean).length; };
const rest = Array.from({ length: 5 }, (): [typeof still, Quad] => [still, at]);
ok("nothing lands on a card left alone", watch([...rest, ...rest]) === 0);
ok("notices a copy sliding over it", watch([...rest, [sliding(420), null], [sliding(200), at], ...rest]) === 1);
ok("a moved camera isn't a new card", watch([...rest, ...Array.from({ length: 6 }, (_, k): [typeof still, Quad] => [moved(-9 * (k + 1)), at.map((v, i) => (i % 2 ? v + 9 * (k + 1) : v)) as Quad]), ...Array.from({ length: 5 }, (): [typeof still, Quad] => [moved(-54), at.map((v, i) => (i % 2 ? v + 54 : v)) as Quad])]) === 0);

// Foil: colors that move sideways, against light that only gets brighter or warmer
const flat = straighten(await photo(jpgs[0]), [0, 0, W, 0, W, H, 0, H], 40, 56);
const looks = (foil: boolean) => Array.from({ length: 8 }, (_, k) => flat.map((v, i) => {
  const ch = i % 3, px = (i / 3) | 0, x = px % 40, y = (px / 40) | 0;
  return Math.max(0, Math.min(255, v * (0.8 + 0.05 * k) * (ch === 0 ? 1 + k * 0.01 : 1) + (foil ? 45 * Math.sin((x + y) / 7 + k + ch * 2.1) : 0)));
}));
const plain = colorShift(looks(false)), shiny = colorShift(looks(true));
ok("tells moving colors from moving light", plain !== null && shiny !== null && shiny > plain * 4, `${plain?.toFixed(4)} and ${shiny?.toFixed(4)}`);
ok("too few looks is no answer", colorShift(looks(true).slice(0, 3)) === null);

// The mark on the card: foil-only printings have a star before "EN", others a dot. Laid on a table, tilted and blurred, seven looks: what a card gets at one a second
{
  const byName = (set: string, number: string) => info.number.findIndex((n, i) => n === number && info.sets[info.set[i]][0] === set);
  const cards: [string, string, boolean][] = [["m15", "59", false], ["akh", "59", false], ["neo", "1", false], ["blb", "1", false], ["fin", "59", false], ["trk", "59", false], ["dom", "280", true], ["neo", "506", true], ["mkm", "386", true], ["dsk", "386", true], ["fin", "519", true], ["trk", "327", true]];
  const read = await Promise.all(cards.map(async ([set, number, foil], i) => {
    await new Promise(d => setTimeout(d, i * 80));
    const jpg = await picture(byName(set, number)), marks = [];
    for (let k = 0; k < 7; k++) { const p = await photo(jpg), s = recognize(p, m, corners), mark = s && readMark(p, s.quad); if (mark) marks.push(mark); }
    return { name: `${set} ${number}`, foil, said: foilFrom(marks) };
  }));
  ok("reads foil or not off the card", read.every(r => r.said === null || r.said === r.foil) && read.filter(r => r.said !== null).length >= 10, read.filter(r => r.said !== r.foil).map(r => `${r.name}: ${r.said}`).join(", ") || "all 12");
  ok("no mark, no answer", readMark({ width: W, height: H, data: new Uint8Array(W * H * 4).fill(90) }, [60, 100, 660, 100, 660, 940, 60, 940]) === null && foilFrom([]) === null);
  ok("one look, or looks that disagree, are no answer", foilFrom([{ letters: 0.95, star: 0.2 }]) === null && foilFrom([{ letters: 0.95, star: 0.2 }], true) === true && foilFrom([{ letters: 0.95, star: 0.1 }, { letters: 0.95, star: -0.08 }]) === null);
  ok("blurred looks don't count", foilFrom([{ letters: 0.7, star: 0.2 }, { letters: 0.73, star: 0.2 }]) === null);
}
ok("believes a clear match, and one far ahead of the rest", trust(0.8, 0.2) === "clear" && trust(0.8, null) === "clear" && trust(0.57, 0.26) === "likely");
ok("but not a close call, a poor one, or a lead that isn't known", trust(0.8, 0.05) === null && trust(0.62, 0.1) === null && trust(0.62, 0.18) === "doubtful" && trust(0.49, 0.3) === null && trust(0.6, null) === null);
process.exit(failed ? 1 : 0);
