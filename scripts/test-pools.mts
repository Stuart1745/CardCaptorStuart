// Event pools (src/lib/pools.ts) and reading a whole mat (src/lib/scan/mat.ts, dots.ts). No network.
import type { BrewCard } from "../src/lib/brew";
import { DECK_SIZE, basicsIn, byShade, castable, colorsOf, costKey, costsOf, count, deckLines, deckOf, deckSize, foiled, forCollection, intoDeck, intoPool, landsIn, move, newPool, outOfDeck, poolCards, poolLines, record, recordText, shadeOf, suggestBasics, turn, without } from "../src/lib/pools";
import { deckSheet, poolSheet, valueReport } from "../src/lib/printLists";
import { against, bestOf, forecast, matchOdds, verdict } from "../src/lib/poolForecast";
import { PULL, adviseDecks, adviseOn, gradeDeck, landsOf, manaCost, ratingsFrom, wider, withAdvice, type Ratings } from "../src/lib/poolAdvice";
import { adviseSide, roleOf } from "../src/lib/poolSide";
import { mixOf, twoCurves } from "../src/lib/poolMix";
import { answersTo, bringIn, holdBack } from "../src/lib/poolPrimer";
import { ENOUGH, choosing, findings, handText, lessons, marksText, putGame, scoreOf, type Game } from "../src/lib/poolRounds";
import { answers, kindOf, pairings, setCardsFrom, tipFor, watchColor, type SetCard } from "../src/lib/setCards";
import { archetypeOf, colorWords, deckName, fixesMana, goesWith, removes, whyOf, type Says } from "../src/lib/poolWhy";
import { Sums } from "../src/lib/scan/dots";
import { Titles, above, gray, middleOf, shrink, turned } from "../src/lib/scan/mat";
import type { Pixels, Quad } from "../src/lib/scan/vision";

let bad = 0, good = 0;
const ok = (what: string, yes: boolean, got?: unknown) => { if (yes) good++; else { bad++; console.log(`FAIL ${what}`, got === undefined ? "" : JSON.stringify(got)); } };
const card = (name: string, cost = "", o: Partial<BrewCard> = {}): BrewCard => ({ qty: 1, name, board: "sideboard", type: "Creature", cmc: (cost.match(/\{/g) ?? []).length, o: name, ci: [..."WUBRG"].filter(c => cost.includes(c)).join(""), ...(cost ? { cost } : {}), printing: `id-${name}`, set: "tst", cn: "1", ...o });

// --- Moving cards ---
{
  const bear = card("Bear", "{1}{G}"), pool = intoPool([], [bear, bear, { ...bear, foil: true }, { ...card("Elf", "{G}"), board: "main" }]);
  ok("copies go together, foils apart", pool.length === 3 && pool[0].qty === 2);
  ok("everything new goes in the pool", pool.every(c => c.board === "sideboard"));
  const one = move(pool, pool[0]);
  ok("one copy moves", count(one, "main") === 1 && count(one, "sideboard") === 3 && count(one) === 4, one);
  const two = move(one, one.find(c => c.name === "Bear" && c.board === "sideboard" && !c.foil)!);
  ok("the second joins it", two.find(c => c.board === "main")!.qty === 2 && two.filter(c => c.board === "main").length === 1);
  ok("and back", count(move(two, two.find(c => c.board === "main")!), "main") === 1);
  ok("a card that isn't there changes nothing", move(pool, card("Ghost")) === pool);
  ok("taking out one of two", count(without(pool, pool[0])) === 3);
  const f = foiled(pool, pool[0]); ok("one of two turned foil joins the foil", f.find(c => c.name === "Bear" && c.foil)!.qty === 2 && f.find(c => c.name === "Bear" && !c.foil)!.qty === 1, f);
  ok("and back again", count(foiled(f, f.find(c => c.foil)!)) === 4);
}
// --- Colors ---
ok("one color", shadeOf(card("A", "{2}{W}")) === "W");
ok("several", shadeOf(card("A", "{W}{U}")) === "M" && shadeOf(card("A", "{W/U}{W/U}")) === "M");
ok("none", shadeOf(card("A", "{3}")) === "C");
ok("an artifact that only mentions a color is still colorless", shadeOf(card("A", "{3}", { ci: "R" })) === "C");
ok("lands apart", shadeOf(card("A", "", { type: "Land", ci: "G" })) === "L");
ok("castable", castable(card("A", "{2}{W}"), ["W"]) && !castable(card("A", "{W}{U}"), ["W"]) && castable(card("A", "{W/U}"), ["U"]) && castable(card("A", "{5}"), ["R"]) && castable(card("A", "{2/B}"), ["R"]) && castable(card("A", "{B}"), []));
ok("lands of other colors aren't shown", !castable(card("A", "", { type: "Land", ci: "GU" }), ["G"]));
ok("by color, cheap first", byShade([card("C", "{3}{R}"), card("B", "{R}"), card("A", "{W}")]).map(g => g.shade + g.cards.map(c => c.name).join("")).join() === "WA,RBC");
// --- The list to build from ---
{
  const l = deckLines([card("Ogre", "{3}{R}", { cmc: 4 }), card("Bolt", "{R}", { qty: 2 }), card("Bolt", "{R}", { foil: true, printing: "other" }), card("Front // Back", "{1}{W} // {3}"), card("Dual", "", { type: "Land" }), card("Mountain", "", { type: "Basic Land — Mountain", foil: true }), card("Rock", "{2}")], { R: 8, W: 7 });
  ok("by color, cheap first, every copy on one line", l.map(g => `${g.shade}${g.count}:${g.lines.map(x => x.qty + x.name).join("+")}`).join() === "W1:1Front,R4:3Bolt+1Ogre,C1:1Rock,L17:1Dual+9Mountain+7Plains", l);
  ok("lines have their cost", l[1].lines[0].cost === "{R}" && l[1].lines[1].cmc === 4);
}
// --- Basics ---
{
  const main = (n: number, cost: string) => card(`x${cost}`, cost, { qty: n, board: "main" });
  const b = suggestBasics([main(12, "{1}{W}"), main(11, "{1}{U}")]);
  ok("fills up to 40", basicsIn(b) === 17 && b.W === 9 && b.U === 8, b);
  const s = suggestBasics([main(15, "{1}{R}"), main(7, "{1}{G}"), main(1, "{4}{B}")]);
  ok("a splash gets a land", basicsIn(s) === 17 && s.B === 1 && s.R! > s.G!, s);
  ok("nothing to add when full", basicsIn(suggestBasics([main(40, "{W}")])) === 0);
  ok("nothing for a deck without colors", basicsIn(suggestBasics([main(20, "{3}")])) === 0);
  ok("its own lands count", basicsIn(suggestBasics([main(22, "{1}{W}"), card("Land", "", { type: "Land", board: "main", qty: 2 })])) === 16);
  const p = { ...newPool({ name: " ", kind: "Draft", on: "2026-12-31" }), cards: [main(23, "{1}{W}"), card("side", "{U}")], basics: { W: 17 } };
  ok("deck size and lands", deckSize(p) === DECK_SIZE && landsIn(p) === 17 && p.name === "Draft");
  const d = deckOf(p); ok("as a deck", d.cards!.filter(c => c.board === "main").reduce((n, c) => n + c.qty, 0) === 40 && d.cards!.some(c => c.name === "Plains" && c.qty === 17) && d.format === "Limited");
}
ok("colors, most used first, a splash small", colorsOf([card("a", "{R}", { qty: 9, board: "main" }), card("b", "{G}", { qty: 11, board: "main" }), card("c", "{B}", { board: "main" }), card("d", "{U}")]) === "GRb");
// --- Rounds ---
const r = (won: number, lost: number, drawn = 0) => ({ vs: "", won, lost, drawn });
ok("record", recordText([r(2, 0), r(2, 1), r(1, 2)]) === "2-1" && recordText([r(2, 0), r(1, 1, 1)]) === "1-0-1" && record([]).won === 0);
// --- In and out ---
{
  const known = new Map([["a", { id: "a", name: "Aa", set: "tst", set_name: "Test", collector_number: "7", rarity: "mythic", type_line: "Creature — Bear", cmc: 2, mana_cost: "{1}{G}", color_identity: ["G"], prices: {} }]]) as never;
  const { cards, lost } = poolCards([{ id: "a", qty: 2 }, { id: "gone", qty: 3 }], known);
  ok("cards that can't be looked up are counted", cards.length === 1 && cards[0].qty === 2 && lost === 3);
  ok("undefined never reaches the database", !cards.some(c => Object.values(c).includes(undefined as never)), cards);
  const c = forCollection([...cards.map(x => ({ ...x, board: "main" as const })), ...cards, { ...cards[0], foil: true }], known, "2026-12-31", x => (x.foil ? 3 : 1));
  ok("for the collection: deck and pool together, foil apart", c.length === 2 && c[0].q === 4 && c[0].r === "M" && c[0].p === 1 && c[1].f === "foil" && c[1].p === 3, c);
}
// --- Sums ---
{
  const run = (plain: boolean) => { const s = new Sums(3000, plain), v = s.take(40), m = s.take(40 * 7), o = s.take(8); for (let i = 0; i < 400; i++) s.f[i] = Math.sin(i * 1.3); s.dots(v, m, 7, 40, o); const d = [...s.f.subarray(o, o + 7)]; s.gather(v + 3, 9, 2, 8, o); return [...d, ...s.f.subarray(o, o + 16)]; };
  const a = run(false), b = run(true); ok("WebAssembly and plain sums agree", a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-5), [a, b]);
  let full = false; try { const s = new Sums(8, true); s.take(4000); } catch { full = true; } ok("asking for too much room is refused", full);
}
// --- The mat: made-up cards whose titles are rows of bars, as letters are ---
{
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const W = 146, H = 204, make = () => { const d = new Uint8ClampedArray(W * H * 4).fill(255), light = 150 + rnd() * 80; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; d[o] = d[o + 1] = d[o + 2] = y > 25 ? 60 + 50 * Math.sin(x * 0.11 + y * 0.07) : light; }
    for (let x = 9; x < 60 + rnd() * 50; x += 3 + Math.floor(rnd() * 4)) { const top = 8 + Math.floor(rnd() * 4), tall = 5 + Math.floor(rnd() * 7); for (let y = top; y < top + tall; y++) for (let k = 0; k < 2; k++) { const o = (y * W + x + k) * 4; d[o] = d[o + 1] = d[o + 2] = 20; } } return { data: d, width: W, height: H } as Pixels; };
  const cards = Array.from({ length: 40 }, make), t = new Titles(cards.map((picture, row) => ({ row, picture })));
  // A pile of five, 100 pixels wide, a little askew
  const P = 400, photo: Pixels = { data: new Uint8ClampedArray(P * P * 4).fill(255), width: P, height: P }, w = 100, h = (w * 88) / 63, pile = [3, 17, 8, 30, 21], quads: Quad[] = [];
  for (let i = 0; i < P * P; i++) { const v = 90 + 20 * Math.sin(i * 0.013); photo.data[i * 4] = photo.data[i * 4 + 1] = photo.data[i * 4 + 2] = v; }
  pile.forEach((row, i) => { const a = (i % 2 ? 1 : -1) * 0.02, x0 = 120 + (i % 3) * 2, y0 = 60 + i * 23, c = Math.cos(a), s = Math.sin(a); quads.push([x0, y0, x0 + w * c, y0 + w * s, x0 + w * c - h * s, y0 + w * s + h * c, x0 - h * s, y0 + h * c]);
    for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) { const u = ((x - x0) * c + (y - y0) * s) / w, v = (-(x - x0) * s + (y - y0) * c) / h; if (u < 0 || v < 0 || u >= 1 || v >= 1) continue; const k = (Math.floor(v * H) * W + Math.floor(u * W)) * 4, o = (y * P + x) * 4; for (let n = 0; n < 3; n++) photo.data[o + n] = cards[row].data[k + n] * 0.8; } });
  const g = gray(photo), read: number[] = []; let q = quads[4];
  for (let i = 0; i < 6; i++) { const f = above(g, q, t, r => r, i > 0); if (!f) break; read.push(f.row); q = f.quad; }
  ok("climbs a pile by its titles, nearest first, and stops at the top", read.join() === "30,8,17,3", read);
  ok("and ends where the top card is", Math.hypot(middleOf(q)[0] - middleOf(quads[0])[0], middleOf(q)[1] - middleOf(quads[0])[1]) < 4);
  ok("finds nothing above a card on its own", above(g, quads[0], t, r => r, false) === null);
}
{
  const p: Pixels = { data: new Uint8ClampedArray(6 * 4).map((_, i) => i >> 2), width: 3, height: 2 }, at = (x: Pixels) => Array.from({ length: 6 }, (_, i) => x.data[i * 4]).join("");
  ok("turning a photo", at(turned(p, 1)) === "304152" && at(turned(p, 2)) === "543210" && at(turned(p, 3)) === "251403" && turned(p, 1).width === 2 && at(turned(turned(p, 1), 3)) === at(p));
  const big: Pixels = { data: new Uint8ClampedArray(16 * 4).map((_, i) => (i >> 2) * 4), width: 4, height: 4 }; ok("shrinking averages", shrink(big, 2).data[0] === 10 && shrink(big, 2).width === 2);
}
// --- Lists to print ---
{
  const d = { cards: [card("Zebra", "{W}", { qty: 2, board: "main" }), card("Plains", "", { qty: 9, board: "main", type: "Basic Land — Plains" }), card("Apple", "{G}", { qty: 1, board: "main", printing: "a1" }), card("Apple", "{G}", { qty: 2, board: "main", printing: "a2" }), card("Apple", "{G}"), card("Boss", "", { board: "commander" })] };
  const s = deckSheet(d);
  ok("A to Z, basics last, printings together", s.main.map(l => l.qty + l.name).join() === "3Apple,2Zebra,9Plains", s);
  ok("counts", s.mainCount === 15 && s.sideCount === 1 && s.commander[0].name === "Boss");
  const p = poolSheet({ cards: d.cards.filter(c => c.board !== "commander") }, ["Plains"]);
  ok("a pool: played of opened", p.lines.map(l => `${l.qty}/${l.pool}${l.name}`).join() === "3/4Apple,2/2Zebra,9/9Plains" && p.played === 14, p);
}
{
  const own = (n: string, q: number, o = {}) => ({ n, s: "tst", sn: "Test", cn: "1", r: "R", q, id: n, a: "2026-01-01", ...o }), price: Record<string, number> = { Dear: 50, Mid: 6, Cheap: 0.25 };
  const bins = [{ id: "a", binder: "A", kind: "binder", cards: [own("Dear", 1, { p: 20 }), own("Cheap", 10), own("Dear", 1, { proxy: true })] }, { id: "b", binder: "B", kind: "deck", cards: [own("Dear", 1, { p: 40 }), own("Mid", 2), own("Dear", 1, { f: "foil" }), own("Odd", 3)] }, { id: "w", binder: "Wish", kind: "list", cards: [own("Dear", 4)] }] as never;
  const r = valueReport(bins, c => price[c.n] ?? null, 5);
  ok("dearest first, same copies together over binders", r.rows.map(x => x.card.n + (x.card.f ?? "") + x.qty).join() === "Dear2,Dearfoil1,Mid2" && r.rows[0].binders.join() === "A,B" && r.rows[0].paid === 30, r.rows);
  ok("adds up", r.worth === 50 * 3 + 12 + 2.5 && r.cards === 18 && r.small.cards === 10 && r.unpriced === 3 && r.paid === 60 && r.paidFor === 2, r);
  ok("named, small and unpriced are everything", r.rows.reduce((n, x) => n + x.total, 0) + r.small.worth === r.worth && r.rows.reduce((n, x) => n + x.qty, 0) + r.small.cards + r.unpriced === r.cards);
  ok("wish lists aren't owned", !r.binders.some(b => b.name === "Wish"));
}
// --- A sideboard ---
{
  const says = (text: string, toughness?: string): Says => ({ type: "Creature", text, toughness }), sp = { type: "Instant", cmc: 2 }, cr = { type: "Creature", cmc: 2 };
  ok("artifacts and enchantments", roleOf(sp, says("Destroy target artifact or enchantment.")) === "artifacts" && roleOf(sp, says("Exile up to one target nontoken artifact or creature.")) === "artifacts" && roleOf(sp, says("Exile target artifact card from your graveyard.")) === null && roleOf(sp, says("Destroy target creature.")) === null);
  ok("flyers", roleOf(sp, says("This spell deals 4 damage to target creature with flying.")) === "flyers" && roleOf(cr, says("Reach")) === "flyers" && roleOf(cr, says("Vigilance, reach")) === "flyers" && roleOf(cr, says("Flying", "1")) === null);
  ok("a fast deck", roleOf(cr, says("Defender", "4")) === "fast" && roleOf(sp, says("You gain 4 life.")) === "fast" && roleOf({ type: "Creature", cmc: 5 }, says("", "6")) === null);
  ok("a slow deck", roleOf(sp, says("Target player discards two cards.")) === "slow" && roleOf({ type: "Creature", cmc: 7 }, says("Trample", "7")) === "slow" && roleOf(sp, says("Draw two cards.")) === "slow");
  ok("lands and cards nothing is known of have none", roleOf({ type: "Land", cmc: 0 }, says("You gain 2 life")) === null && roleOf(sp, undefined) === null);
  const P = (n: string, cost = "{1}{W}", o: Partial<BrewCard> = {}) => card(n, cost, { printing: n, ...o }), points: Record<string, [number, number]> = { A: [3, 9], B: [2, 9], C: [1, 9], D: [0.5, 9], Naturalize: [-4, 9], Wall: [-2, 9], Worst: [-5, 9], Fine: [1, 9] }, rate = { set: "tst", from: "sealed", games: 1, cards: points } as Ratings;
  const deck = [P("Fine", "{1}{W}", { qty: 20, board: "main" }), P("Worst", "{1}{W}", { board: "main" })], rest = [P("A"), P("A", "{1}{W}", { foil: true }), P("B"), P("C"), P("D"), P("Naturalize"), P("Wall"), P("Blue", "{U}"), P("Dual", "", { type: "Land" }), P("Plains", "", { type: "Basic Land — Plains" })];
  const s = adviseSide(deck, rest, rate, new Map([["Naturalize", says("Destroy target enchantment.")], ["Wall", says("Defender", "5")]])), names = s.groups.map(g => g.cards.map(c => c.name).join("+"));
  ok("the best few left, then cards for a purpose; each once, in the deck's colors, no lands", names.join() === "A+B+C+D,Naturalize,Wall", names);
  ok("the weakest make room", s.out.map(c => c.name).join() === "Worst,Fine");
  ok("no deck, no sideboard", adviseSide([], rest, rate, new Map()).groups.length === 0);
  ok("a name to start from", deckName({ colors: "WR" }, [{ name: "Artifacts", colors: "RW", desc: "" }]) === "White-Red Artifacts" && deckName({ colors: "UG" }, []) === "Blue-Green");
}
// --- Suggested decks ---
{
  const r = ratingsFrom({ Good: [0.65, 10000], Fair: [0.55, 10000], "Rare // Back": [0.95, 10], Poor: [0.45, 10000] });
  ok("ratings are points against the average", Math.abs(r.Good[0] - 9.6) < 0.2 && Math.abs(r.Fair[0]) < 0.2 && r.Poor[0] < -9, r);
  ok("a card hardly seen stays near the middle, by its front name", r.Rare[0] > 0 && r.Rare[0] < 2, r.Rare);
  // White and blue are good, red has one great card, green is deep but bad
  const cards: BrewCard[] = [], points: Record<string, [number, number]> = {};
  const put = (name: string, cost: string, pts: number, o = {}) => { cards.push(card(name, cost, { printing: name, cmc: (cost.match(/\{\w\}/g) ?? []).length + Number(cost.match(/\{(\d)\}/)?.[1] ?? 1) - 1, type: "Creature — Test", ...o })); points[name] = [pts, 5000]; };
  for (let i = 0; i < 14; i++) { put(`W${i}`, `{${1 + (i % 4)}}{W}`, 2 - i / 10); put(`U${i}`, `{${1 + (i % 4)}}{U}`, 1.5 - i / 10); put(`G${i}`, `{${1 + (i % 4)}}{G}`, -3); }
  put("Dragon", "{4}{R}", 9); put("Twin Dragon", "{3}{R}{R}", 9); put("Either", "{1}{W/B}", 1, { cmc: 2 }); put("Dual", "", 0.2, { type: "Land", ci: "WU" }); put("Wrong Dual", "", 5, { type: "Land", ci: "BR" });
  const rate = { set: "tst", from: "sealed", games: 1, cards: points } as Ratings, a = adviseDecks(cards, rate), best = a[0], has = (x: typeof best, n: string) => x.deck.some(d => d.card.name === n);
  ok("the deep, strong colors win", best.colors === "WU" && !a.some(x => x.colors === "R"), a.map(x => x.colors + (x.splash ?? "") + x.score.toFixed(1)));
  ok("a deck is 40 cards with 17 lands", best.deck.reduce((n, x) => n + x.qty, 0) + Object.values(best.basics).reduce((n, x) => n + x!, 0) === 40 && landsOf(best) === 17, [best.basics, landsOf(best)]);
  ok("its dual is in, another's isn't", has(best, "Dual") && !has(best, "Wrong Dual"));
  ok("no basics of a color it isn't", Object.entries(best.basics).every(([c, n]) => !n || (best.colors + (best.splash ?? "")).includes(c)), best.basics);
  points.Dragon = [30, 5000];
  const s = adviseDecks(cards, rate)[0];
  ok("a splash only for a card worth it, one symbol only, with three lands", s.splash === "R" && has(s, "Dragon") && !has(s, "Twin Dragon") && s.basics.R === 3, [s.colors, s.splash, s.basics]);
  const held = cards.map(c => (c.name === "G3" ? { ...c, board: "main" as const } : c)), k = adviseOn(held, rate, true);
  ok("cards to keep are in every build", k.length > 0 && k.every(x => has(x, "G3")) && !adviseOn(held, rate, false).slice(0, 1).some(x => has(x, "G3")));
  const built = withAdvice(held, best);
  ok("building it moves the cards and loses none", count(built) === count(cards) && count(built, "main") === best.deck.reduce((n, x) => n + x.qty, 0), [count(built), count(cards)]);
  ok("too few cards is no deck", adviseDecks(cards.slice(0, 20), rate).length === 0);
  // The set's pairs, and going wider
  const lifted = adviseDecks(cards, { ...rate, pairs: { WU: [-2, 5000] } }).find(x => x.colors === "WU")!;
  ok("what a pair does beyond its cards counts", lifted.lift === -2 && Math.abs(lifted.score + 2 - adviseDecks(cards, rate).find(x => x.colors === "WU" && x.splash === lifted.splash)!.score) < 1e-9, lifted.score);
  ok("more colors cost more, lands that fix them less", manaCost(2, 0, 9) === 0 && manaCost(2, 1, 0) < manaCost(2, 2, 0) && manaCost(3, 0, 0) < manaCost(4, 0, 0) && manaCost(4, 0, 0) < manaCost(5, 0, 0) && manaCost(3, 0, 8) < manaCost(3, 0, 3) && manaCost(3, 0, 20) > 0);
  const some = (pts: number, each: number, last = 0) => { const l: BrewCard[] = [], p: Record<string, [number, number]> = {}; for (const c of "WUB") for (let i = 0; i < 12; i++) { const n = `${c}${i}`, good = i < each; l.push(card(n, `{${1 + (i % 4)}}{${c}}`, { printing: n, cmc: 2 + (i % 4), type: "Creature — Test", ci: c })); p[n] = [good ? pts : last, 5000]; } return { l, r: { set: "tst", from: "sealed", games: 1, cards: p } as Ratings }; };
  const flat = some(1, 12), three = some(12, 8, -6), f = adviseDecks(flat.l, flat.r), w3 = adviseDecks(three.l, three.r), wf = wider(f)!, ww = wider(w3)!;
  ok("two colors come first when a third adds nothing", f[0].colors.length === 2 && !wf.worth && wf.ahead < 0, [f[0].colors, wf.ahead]);
  ok("three when the pool pulls hard", w3[0].colors === "WUB" && ww.worth && ww.ahead > PULL, [w3[0].colors, ww.ahead]);
  // In words
  const says = (type: string, text: string): Says => ({ type, text });
  ok("what gets rid of a creature", ["Destroy target creature.", "Exile target nontoken creature.", "Shock deals 2 damage to any target.", "Target creature an opponent controls gets -2/-2 until end of turn.", "One or two target creatures you control each deal damage equal to their power to target creature an opponent controls.", "Target creature's owner puts it on their choice of the top or bottom of their library.", "Target creature you control fights target creature you don't control."].every(t => removes(says("Instant", t)))
    && !["Target creature gets +3/+2 until end of turn.", "Destroy target artifact.", "Tea deals 2 damage to target opponent.", "Exile target card from a graveyard.", "Target creature gets -2/-0 until end of turn.", "Counter target spell. (Destroy target creature.)", "Exile up to one target creature you control. Return it.", "Exile target creature card from a graveyard.", "Exile all the cards from your hand."].some(t => removes(says("Instant", t))));
  ok("what fixes mana", fixesMana(says("Land", "{T}: Add one mana of any color.")) && fixesMana(says("Creature", "Basic landcycling {2}")) && !fixesMana(says("Creature", "{T}: Add {G}.")));
  const elves = { name: "Elves and Counters", colors: "GU", desc: "Play W0 early." }, kin = [card("Ann", "", { printing: "1", type: "Creature — Elf Scout" }), card("Bob", "", { printing: "2" }), card("W0", "", { printing: "3" }), card("No", "", { printing: "4" })];
  ok("cards an archetype wants: its kind, its words, those it names", goesWith(elves, kin, new Map([["2", says("Creature", "Put a +1/+1 counter on target creature.")], ["4", says("Instant", "Counter target spell.")]])).map(c => c.name).join() === "Ann,Bob,W0");
  ok("its archetype by colors, in any order", archetypeOf({ colors: "UG" }, [elves]) === elves && archetypeOf({ colors: "WU" }, [elves]) === null && colorWords("GU") === "blue-green");
  const y = whyOf(best, a, cards, rate, new Map()); ok("reasons come as sentences, and none about text when there is none", y.good.length > 0 && [...y.good, ...y.bad].every(t => /\.$/.test(t) && !/undefined|NaN|deal with/.test(t)), y);
  const sp = whyOf(s, adviseDecks(cards, rate), cards, rate, new Map()); ok("a splash says what it's for", sp.good.some(t => t === "The splash of red is for Dragon."), sp);
  const b = suggestBasics([card("A", "{1}{B}{B}", { qty: 20, board: "main" }), card("H", "{U/B}{R/B}", { qty: 3, board: "main" })]);
  ok("a cost with a choice asks for no third color", b.B === 17 && !b.U && !b.R, b);
  ok("nor is the deck that color", colorsOf([card("A", "{B}", { qty: 9, board: "main" }), card("R", "{R}", { qty: 9, board: "main" }), card("H", "{W/B}", { board: "main" })]) === "BR");
}
// --- The curve in two, and the mix ---
{
  const c = twoCurves([card("Bear", "{1}{G}", { qty: 2 }), card("Aura", "{1}{G}", { type: "Enchantment — Aura" }), card("Bolt", "{R}", { type: "Instant" }), card("Wave", "{7}{U}", { type: "Sorcery", cmc: 8 }), card("Giant // Stomp", "{2}{R}", { type: "Creature — Giant // Instant — Adventure", cmc: 3 }), card("Forest", "", { type: "Basic Land — Forest", qty: 9 })]);
  ok("played on your turn above, held below, no lands", c.play.join("") === "00310000" && c.hold.join("") === "01000001" && c.plays === 4 && c.holds === 2, c);
  const says = (type: string, text: string): Says => ({ type, text }), texts = new Map([["f", says("Creature", "Flying")], ["k", says("Instant", "Destroy target creature.")], ["v", says("Creature", "")]]);
  const r: Ratings = { set: "X", from: "sealed", games: 1, cards: { Bird: [5, 900], Kill: [1, 900], Bad: [-3, 900], Ok: [0, 900] } };
  const m = mixOf([{ card: card("Bird", "{U}", { printing: "f" }), qty: 1 }, { card: card("Kill", "{B}", { printing: "k", type: "Instant" }), qty: 3 }, { card: card("Bad", "{B}", { printing: "v" }), qty: 6 }, { card: card("Ok", "{B}", { printing: "v" }), qty: 4 }, { card: card("Forest", "", { type: "Land", printing: "x" }), qty: 17 }], r, texts);
  ok("bombs, removal, evasion, the rest, duds", m.map(p => p.letter + p.n).join() === "B1,R3,E1,A4,D6" && m[4].how === "bad" && m[1].how === "fine", m.map(p => [p.letter, p.n, p.how]));
  ok("without numbers or texts it says less", mixOf([{ card: card("Ok"), qty: 1 }], null, new Map()).map(p => p.letter).join() === "A");
}
// --- What the others may hold, and what to do about it ---
{
  const raw = (name: string, mana_cost: string, type_line: string, oracle_text: string, rarity = "common", pt?: [string, string]) => ({ id: name, name, mana_cost, type_line, oracle_text, rarity, cmc: (mana_cost.match(/\{/g) ?? []).length, ...(pt ? { power: pt[0], toughness: pt[1] } : {}) });
  const set = setCardsFrom([raw("Plains", "", "Basic Land — Plains", ""), raw("Trick", "{G}", "Instant", "Target creature gets +3/+3 until end of turn."), raw("No", "{U}{U}", "Instant", "Counter target spell."), raw("Wipe", "{2}{W}{W}", "Sorcery", "Destroy all creatures.", "rare"), raw("Fire", "{1}{R}", "Instant", "Fire deals 3 damage to target creature."), raw("Dragon", "{4}{R}", "Creature — Dragon", "Flying", "mythic", ["5", "5"]), raw("Bear", "{1}{G}", "Creature — Bear", "", "common", ["2", "2"]), raw("Ghost", "{1}{U}", "Creature — Spirit", "Hexproof", "uncommon", ["2", "2"]), raw("Sign", "{G}{U}", "Creature — Elf", "", "uncommon", ["2", "2"]), raw("Sword", "{2}", "Artifact — Equipment", "Equipped creature gets +2/+2."), raw("Bear", "{1}{G}", "Creature — Bear", "")]);
  const at = (n: string): SetCard => set.find(c => c.n === n)!;
  ok("no basics, each card once", set.length === 9, set.map(c => c.n));
  ok("what a card does to you", ["Trick", "No", "Wipe", "Fire", "Bear", "Sword"].map(n => kindOf(at(n))).join() === "trick,counter,sweeper,removal,,");
  const r: Ratings = { set: "X", from: "sealed", games: 9, cards: { Dragon: [6, 900], Bear: [0, 900] }, met: { UG: 300, WR: 100 } };
  const red = watchColor("R", set, r); ok("a color: its instants by mana, its threats", red.open.map(o => o.mana + o.cards.map(c => c.card.n).join()).join() === "2Fire" && red.threats.map(c => c.n).join() === "Dragon" && watchColor("W", set, r).sweepers[0].n === "Wipe", red);
  const elves = { name: "Ramp Elves", colors: "GU", desc: "Ramp into expensive creatures. Key cards: Flying Aggro Bear." }, p = pairings(set, r, [elves]);
  ok("pairs, the most played first, with their theme", p.length === 10 && p[0].colors === "UG" && p[0].share === 0.75 && p[0].theme === elves && p[0].signs.map(c => c.n).join() === "Sign" && p[0].styles.join() === "big", p[0]);
  const says = (type: string, text: string): Says => ({ type, text }), fire = says("Instant", "Fire deals 3 damage to target creature."), kill = says("Sorcery", "Destroy target creature.");
  ok("damage against toughness", answers(fire, at("Bear")) && !answers(fire, at("Dragon")) && answers(kill, at("Dragon")));
  ok("not what can't be targeted, unless it hits all", !answers(kill, at("Ghost")) && answers(says("Sorcery", "Destroy all creatures."), at("Ghost")));
  ok("what it asks of its target", answers(says("Instant", "Destroy target creature with flying."), at("Dragon")) && !answers(says("Instant", "Destroy target creature with flying."), at("Bear")) && !answers(says("Instant", "Destroy target creature with power 4 or greater."), at("Bear")) && answers(says("Instant", "Destroy target creature with mana value 3 or less."), at("Bear")));
  ok("artifacts need their own", !answers(kill, at("Sword")) && answers(says("Instant", "Destroy target artifact."), at("Sword")) && answers(says("Instant", "Exile target nonland permanent."), at("Sword")));
  ok("only a counterspell stops a spell", answers(says("Instant", "Counter target spell."), at("Wipe")) && !answers(says("Instant", "Counter target creature spell."), at("Wipe")) && !answers(kill, at("Trick")));
  ok("a tip for every card", set.every(c => /\.$/.test(tipFor(c))));
  const texts = new Map([["k", kill], ["f", fire], ["a", says("Instant", "Destroy target artifact.")], ["r", says("Creature", "Reach")]]), deck = [{ card: card("Kill", "{B}", { printing: "k", type: "Sorcery", board: "main" }), qty: 1 }, { card: card("Filler", "{1}{B}", { printing: "z", board: "main", qty: 9 }), qty: 9 }, { card: card("Fire", "{R}", { printing: "f", type: "Instant", board: "main", qty: 9 }), qty: 9 }], rest = [card("Smash", "{R}", { printing: "a", type: "Instant" }), card("Spider", "{R}", { printing: "r" }), card("Green", "{G}", { printing: "r" })];
  const h = holdBack(deck, r, texts, set); ok("the strong kept, the small ones spent", h[0].cards[0].name === "Kill" && /beat you/.test(h[0].title) && h[1].cards[0].name === "Fire" && /freely/.test(h[1].title) && /^10 in 40/.test(h.at(-1)!.say), h);
  ok("nothing to hold is said too", /^None/.test(holdBack([{ card: card("Filler", "{B}", { printing: "r" }), qty: 1 }], r, texts, set).at(-1)!.say));
  ok("brought in by what they play, in your colors", bringIn(["things"], deck, rest, r, texts).map(c => c.name).join() === "Smash" && bringIn(["fly"], deck, rest, r, texts).map(c => c.name).join() === "Spider" && !bringIn(["life"], deck, rest, r, texts).length);
  const a = answersTo(at("Sword"), deck, rest, r, texts); ok("what stops a card: in the deck, and in the pool", a.have.length === 0 && a.bring.map(c => c.name).join() === "Smash" && answersTo(at("Dragon"), deck, rest, r, texts).have.map(c => c.name).join() === "Kill", a);
}
// --- Rounds over time ---
{
  const round = (games: string, colors: string, more = {}) => ({ vs: "", ...scoreOf([...games].map(g => ({ r: g as "w" }))), games: [...games].map((g, i) => ({ r: g as "w", first: i === 0 })), colors, ...more });
  const pool = { id: "1", name: "P", on: "2027-01-01", picks: ["hob"], cards: [card("A", "{B}", { board: "main", qty: 9 })], rounds: [round("ww", "UG"), round("wll", "WR", { hard: ["Dragon"], note: "Mulligan more" }), { vs: "", won: 0, lost: 0, drawn: 0, games: [] }] };
  const l = lessons([pool, { ...pool, id: "2", on: "2027-01-02", rounds: [round("ll", "GU", { hard: ["Dragon"], mine: "WUb" }), { vs: "old", won: 2, lost: 0, drawn: 0 }] }]);
  ok("rounds and games, without the one just started", l.all.won === 2 && l.all.lost === 2 && l.all.gw === 5 && l.all.gl === 4 && recordText(pool.rounds) === "1-1", l.all);
  ok("against a pair, however it was written", l.theirs[0].colors === "UG" && l.theirs[0].t.won === 1 && l.theirs[0].t.lost === 1 && l.theirs.length === 2, l.theirs);
  ok("with the colors played that round", l.mine.map(m => m.colors).join() === "B,WU", l.mine);
  ok("going first and second", l.first.gw === 2 && l.first.gl === 1 && l.second.gw === 1 && l.second.gl === 3, [l.first, l.second]);
  ok("what keeps beating you", l.hard[0].name === "Dragon" && l.hard[0].times === 2 && l.hard[0].lost === 2 && l.notes.length === 1);
  ok("few games lead to no claims about colors", ENOUGH > 9 && findings(l, colorWords).join() === "Dragon has given you trouble 2 times. Keep an answer for it.", findings(l, colorWords));
  ok("a round just started isn't a draw", l.all.drawn === 0 && l.mine.length === 2, l.all);
  const many = lessons([{ ...pool, rounds: [...Array.from({ length: 10 }, () => round("ll", "R")), ...Array.from({ length: 10 }, () => round("ww", "G"))] }]);
  ok("a clear difference is said", findings(many, colorWords).some(t => /^You win 0% of games against red decks and 100%/.test(t)), findings(many, colorWords));
}
// --- Opening hands ---
{
  let g: Game[] = putGame([], 0, { mull: 0 }); ok("a hand before the game has a result", g.length === 1 && !g[0].r && scoreOf(g).won === 0 && handText(g[0]) === "Kept 7");
  g = putGame(g, 0, { lands: 7 }); g = putGame(g, 0, { mull: 1 }); ok("never more lands than cards", g[0].lands === 6 && handText(g[0]) === "1 mulligan, kept 6 with 6 lands and 0 spells", g);
  g = putGame(g, 0, { lands: 2, r: "l", hand: "No blue" }); g = putGame(g, 1, { lands: 1 }); ok("lands alone", handText(g[1]) === "1 land and 6 spells" && g.length === 2);
  g = putGame(g, 1, { lands: undefined }); ok("a last game with nothing in it goes", g.length === 1 && handText({}) === "" && putGame(g, 0, { r: undefined, mull: undefined, lands: undefined, hand: "" }).length === 0);
  const P = (rounds: Game[][]) => ({ id: "1", name: "P", on: "2027-01-01", picks: ["hob"], cards: [], rounds: rounds.map(games => ({ vs: "", ...scoreOf(games), games })) });
  const l = lessons([P([[...g, { r: "w", lands: 3, mull: 0 }, { r: "d", lands: 3 }, { lands: 4 }]])]);
  ok("by lands and mulligans, only games someone won", l.lands.map(h => `${h.label} ${h.t.gw}-${h.t.gl}`).join() === "2 lands 0-1,3 lands 1-0" && l.mulls.map(h => `${h.label} ${h.t.gw}-${h.t.gl}`).join() === "No mulligan 1-0,1 mulligan 0-1", [l.lands, l.mulls]);
  ok("notes on a hand are kept with the others", l.notes.length === 1 && l.notes[0].game === 1 && l.notes[0].text === "No blue");
  const many = lessons([P(Array.from({ length: 10 }, () => [{ r: "l", lands: 2 }, { r: "w", lands: 3 }, { r: "w", lands: 3 }] as Game[]))]);
  ok("hands that lose are said", findings(many, colorWords).some(t => /^You win 0% of games where you keep 2 lands or fewer and 100%/.test(t)) && !findings(l, colorWords).length, findings(many, colorWords));
}
// --- Who chooses, and what happened ---
{
  const g: Game[] = [{ choice: true, r: "w" }, { r: "d" }, { r: "d" }, {}];
  ok("the coin, then the loser, then the same again after a draw", choosing([], 0) === null && choosing(g, 0) === true && choosing(g, 1) === false && choosing(g, 2) === false && choosing(g, 3) === false && choosing([{ r: "l" }], 1) === true && choosing([{}], 1) === null && choosing([{ r: "d" }], 1) === null);
  ok("what happened in words", marksText({ marks: ["op-screw", "me-flood"], theirs: 2 }) === "You flooded, they were mana screwed, they mulliganed to 5" && marksText({}) === "");
  ok("nothing left of a game with its last mark gone", putGame([{ marks: ["close"] }], 0, { marks: [] }).length === 0);
  const P = (games: Game[]) => ({ id: "1", name: "P", on: "2027-01-01", picks: ["hob"], cards: [], rounds: [{ vs: "", ...scoreOf(games), games }] });
  const l = lessons([P([{ r: "l", marks: ["me-flood"] }, { r: "l", marks: ["me-flood", "close"] }, { r: "w", theirs: 1 }, { marks: ["close"] }])]);
  ok("won and lost for each, the most first", l.marks.map(m => `${m.label} ${m.t.gw}-${m.t.gl}`).join() === "You flooded 0-2,It was close 0-1,They mulliganed 1-0" && l.landLosses === 2 && !findings(l, colorWords).length, l.marks);
  ok("lands that lose many games are said", findings(lessons([P(Array.from({ length: 10 }, (_, i) => ({ r: "l", marks: i < 5 ? ["me-screw"] : [] }) as Game))]), colorWords).some(t => t.startsWith("Your lands let you down in 5 of your 10 losses")));
}
// --- Scanning just the deck ---
{
  const pool = { cards: [card("Bolt", "{R}", { qty: 2 }), card("Bolt", "{R}", { foil: true }), card("Bear", "{1}{G}"), card("Old", "{W}", { board: "main" }), card("Plains", "", { type: "Basic Land — Plains" })], basics: { W: 2 } };
  const scan = [card("Bolt", "{R}", { foil: true }), card("Bolt", "{R}"), card("New", "{U}", { qty: 2 }), card("Plains", "", { qty: 5, printing: "box" }), card("Forest", "", { qty: 3 })], d = intoDeck(pool, scan), main = (n: string) => count(d.cards.filter(c => c.name === n), "main");
  ok("from the pool into the deck, the foil as the foil", main("Bolt") === 2 && d.cards.some(c => c.name === "Bolt" && c.foil && c.board === "main") && count(d.cards.filter(c => c.name === "Bolt")) === 3, d.cards);
  ok("new cards are in both", main("New") === 2 && d.fresh === 2 && d.moved === 3, d);
  ok("basics: those in the pool, then the land box", d.basics.W === 4 && d.basics.G === 3 && main("Plains") === 1 && d.land === 5, d.basics);
  ok("what wasn't in the scan is named, and can come out", d.others.map(c => c.name).join() === "Old" && count(outOfDeck(d.cards, d.others).filter(c => c.name === "Old"), "main") === 0 && count(outOfDeck(d.cards, d.others)) === count(d.cards));
  const again = intoDeck(d, scan); ok("the same scan twice changes nothing", again.moved === 0 && again.fresh === 0 && again.land === 0 && deckSize(again) === deckSize(d), again);
  const first = intoDeck({ cards: [], basics: {} }, scan), then = intoPool(first.cards, [card("Bear", "{1}{G}")]); ok("the deck before the pool", count(then, "main") === 4 && count(then) === 5 && first.basics.W === 5);
}
// --- The forecast ---
{
  const deck = (pts: string) => Array.from({ length: 23 }, (_, i) => card(`${pts}${i}`, i < 12 ? "{1}{W}" : "{2}{U}", { board: "main", type: i % 4 ? "Creature" : "Instant" })), r: Ratings = { set: "X", from: "sealed", games: 9, cards: Object.fromEntries(Array.from({ length: 23 }, (_, i) => [[`good${i}`, [2, 900]], [`poor${i}`, [-2, 900]], [`fine${i}`, [0, 900]]] as [string, [number, number]][]).flat()) }, none = new Map();
  const at = (p: string, kind: "Sealed" | "Draft" = "Sealed", x = r) => forecast(deck(p), x, none, kind)!;
  ok("better cards win more, and never beyond what was measured", at("good").game > 0.53 && at("good").game <= 0.58 && at("poor").game < 0.47 && at("poor").game >= 0.42 && Math.abs(at("fine").edge) < 1, [at("good"), at("poor"), at("fine")]);
  ok("drafted decks are better, so the same deck does worse there", at("fine", "Draft").edge < at("fine").edge && at("fine", "Draft").edge > -3);
  ok("guesses are marked", at("fine", "Sealed", { ...r, from: "guess" }).rough && !at("fine").rough && forecast(deck("fine").slice(0, 9), r, none, "Draft") === null && forecast(deck("fine"), null, none, "Draft") === null);
  ok("a third full color costs", gradeDeck([...deck("fine").slice(0, 18), ...Array.from({ length: 5 }, (_, i) => card(`fine${18 + i}`, "{B}"))], r)!.score < gradeDeck(deck("fine"), r)!.score - 2);
  const pool = [...deck("poor"), ...deck("good").map(c => ({ ...c, board: "sideboard" as const }))]; ok("the best build is ahead of a poor one", bestOf(pool, r, none, "Sealed")!.edge > at("poor").edge + 4, bestOf(pool, r, none, "Sealed"));
  ok("rounds are a little surer than games", matchOdds(0.5) === 0.5 && Math.abs(matchOdds(0.6) - 0.648) < 1e-9);
  const a = against([{ won: 2, lost: 1, odds: 0.5 }, { won: 2, lost: 0, odds: 0.6 }, { won: 0, lost: 2 }])!; ok("only rounds with a forecast", a.games === 5 && a.won === 4 && Math.abs(a.expected - 2.7) < 1e-9 && against([{ won: 1, lost: 0 }]) === null && /^Too few/.test(verdict(a)), a);
  ok("luck first, then a verdict", /luck/.test(verdict(against([{ won: 12, lost: 8, odds: 0.5 }])!)) && /^Clearly better/.test(verdict(against([{ won: 16, lost: 4, odds: 0.5 }])!)) && /^Clearly worse/.test(verdict(against([{ won: 4, lost: 16, odds: 0.5 }])!)));
}
// --- The whole pool as a list ---
{
  const l = [card("Ogre", "{3}{R}"), card("Bolt", "{R}", { qty: 2 }), card("Bolt", "{R}", { foil: true, board: "main" }), card("Bear", "{1}{G}"), card("Front // Back", "{1}{W} // {3}", { board: "main" })], p = poolLines(l), at = (c: BrewCard[], n: string) => poolLines(c).flatMap(g => g.lines).find(x => x.name === n)!;
  ok("by color, then cost, with what is in the deck", p.map(g => `${g.label} ${g.main}/${g.count}`).join() === "White 1/1,Red 1/4,Green 0/1" && p[1].lines.map(x => `${x.name} ${x.main}/${x.qty}`).join() === "Bolt 1/3,Ogre 0/1", p);
  ok("only the colors asked for", poolLines(l, ["G"]).map(g => g.label).join() === "Green");
  const two = turn(l, "Bolt"), three = turn(two, "Bolt"), none = turn(three, "Bolt");
  ok("a tap puts one more in, and after the last all come out", at(two, "Bolt").main === 2 && at(three, "Bolt").main === 3 && at(none, "Bolt").main === 0 && count(none) === count(l), [two, three, none]);
  ok("two-faced cards go by their front", at(turn(l, "Front"), "Front").main === 0);
}
// --- What the kit cost ---
{
  const l = [card("A", "", { printing: "a", qty: 2 }), card("A", "", { printing: "a", board: "main" }), card("B", "", { printing: "b", foil: true }), card("C", "", { printing: "c" })], m = costsOf(l, 30, c => ({ a: 1, b: 7 } as Record<string, number>)[c.printing]);
  ok("shared by what they're worth, and it adds up", Math.abs(l.reduce((n, c) => n + m.get(costKey(c))! * c.qty, 0) - 30) < 0.031 && m.get("b|1")! > 6 * m.get("a|0")! && m.get("c|0")! > 0 && m.size === 3, [...m]);
}
console.log(`${good} passed, ${bad} failed`);
if (bad) process.exit(1);
