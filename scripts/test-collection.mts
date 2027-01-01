// End-to-end test of the card collection: every change to binders, imports, undo, and who may ask.
// The owner's changes call the same functions the route does, because only Google can sign the
// owner's ID token. Nothing real is touched.
//   npm run build && npm run test:collection
import { SITE, docs, finish, ok, put, ready } from "./test-site.mjs";
import type { CollectionBinder, CollectionCard, CollectionOp } from "../src/lib/collection";

try {
  await ready();
  const { addFileOps, applyOps, binderFromManaBox, countOf, newBinderId, newInFile, rowKey, toManaBoxRows, untouched } = await import("../src/lib/collection");
  const { changeCollection, readCollection } = await import("../src/lib/server/collection");
  const uid = "owner1", at = `users/${uid}/collection`;
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const card = (n: number, q: number, more: Partial<CollectionCard> = {}): CollectionCard => ({ n: `Card ${n}`, s: "fdn", sn: "Foundations", cn: String(n), r: "R", q, id: uuid(n), a: "2026-01-02", ...more });
  let made = 0;
  const change = (ops: CollectionOp[], request = `request-${++made}`) => changeCollection(uid, { request, ops });
  const refused = async (ops: unknown) => {
    const before = JSON.stringify([...docs]);
    try { await changeCollection(uid, { request: `request-${++made}`, ops }); return ""; }
    catch (e) { return JSON.stringify([...docs]) === before ? (e as Error).message : "it changed something"; }
  };
  const all = async () => new Map((await readCollection(uid)).map(b => [b.id, b]));
  const total = async () => countOf([...(await all()).values()].flatMap(b => b.cards));
  /** A document as the ManaBox import used to write it */
  const old = (id: string, binder: string, kind: string, cards: CollectionCard[]) => put(`${at}/${id}`, {
    binder: { stringValue: binder }, kind: { stringValue: kind }, cards: { stringValue: JSON.stringify(cards) }, source: { stringValue: "ManaBox CSV export" }, importedAt: { timestampValue: "2026-11-27T21:28:00Z" },
  });
  old("rares", "Rares", "binder", [card(1, 4, { p: 2 }), card(2, 1, { f: "foil" }), card(2, 1, { f: "foil" })]);
  old("sephiroth", "Sephiroth", "deck", [card(3, 1)]);

  // --- Scan groups: what cards cost together, shared out over them ---
  {
    const { addedDays, costGroup, costOps, groupResult, shareCost, shareDay } = await import("../src/lib/scan/groups"), { applyOps } = await import("../src/lib/collection");
    const sum = (q: number[], each: number[]) => Math.round(q.reduce((n, x, i) => n + x * each[i], 0) * 100) / 100;
    ok("a group's cost is shared by worth", JSON.stringify(shareCost([{ q: 1, value: 30 }, { q: 2, value: 5 }], 20)) === "[15,2.5]");
    const many = Array.from({ length: 87 }, (_, i) => ({ q: 1 + (i % 9 === 0 ? 1 : 0), value: i % 7 ? 0.03 + i / 10 : null })), each = shareCost(many, 41);
    ok("and adds up to it, to the cent", sum(many.map(c => c.q), each) === 41 && each.every(p => p >= 0), String(sum(many.map(c => c.q), each)));
    ok("a price filled in by hand stays, and the rest share what is left", JSON.stringify(shareCost([{ q: 1, value: 30, paid: 12 }, { q: 1, value: 1 }, { q: 1, value: 3 }], 20)) === "[12,2,6]" && JSON.stringify(shareCost([{ q: 1, value: 1, paid: 50 }, { q: 1, value: 1 }], 20)) === "[50,0]");
    ok("without any prices it is shared evenly, and free is free", JSON.stringify(shareCost([{ q: 1, value: null }, { q: 1, value: null }], 5)) === "[2.5,2.5]" && shareCost([{ q: 3, value: 9 }], 0)[0] === 0);
    const card = (n: string, a: string, p: number, q = 1): CollectionCard => ({ n, s: "hob", sn: "The Hobbit", cn: n, r: "C", q, id: `00000000-0000-4000-8000-00000000000${n}`, a, p }), was = [{ id: "u", binder: "Unsorted", kind: "binder", rev: 1, cards: [card("1", "2026-12-28", 3), card("2", "2026-12-28", 1, 2), card("3", "2026-12-01", 7)] }, { id: "w", binder: "Wanted", kind: "list", rev: 1, cards: [card("4", "2026-12-28", 1)] }] as CollectionBinder[];
    const days = addedDays(was), dayShares = shareDay(days[0], 10, c => (c.n === "1" ? 6 : 2)), after = applyOps(was, costOps(days[0], dayShares)).get("u")!.cards;
    ok("cards already added can be given a cost, a day at a time", days.length === 2 && days[0].count === 3 && days[0].sets[0] === "The Hobbit" && after.find(c => c.n === "1")!.p === 6 && after.find(c => c.n === "2")!.p === 2 && after.find(c => c.n === "3")!.p === 7, JSON.stringify(after.map(c => [c.n, c.p])));
    const noted = costGroup({ id: "g", name: "Trip", cost: 10, on: "2026-12-28", to: "u" }, [{ ...days[0].cards[0], q: 2, p: 4 }, { ...days[0].cards[0], id: "x", q: 1, p: 2, f: "foil" }, { ...days[0].cards[0], id: "y", q: 1, p: 0, proxy: true }]);
    const did = groupResult(noted, c => (c.proxy ? 0 : c.f ? null : 7.5));
    ok("a group is worth today's prices against its cost", noted.count === 4 && did.worth === 15 && did.gain === 5 && did.unpriced === 1 && did.cards[0].q === 2 && !("a" in noted.cards[0]), JSON.stringify(did));
  }

  // --- Putting cards away: the binder each set goes in ---
  {
    const { family, fileOrder, homes, isPile, mainSet, newHomeName, pilesOf, putAwayOps, rowsOf, START_RULES } = await import("../src/lib/putAway");
    const sets = { hob: { n: "The Hobbit" }, thob: { n: "The Hobbit Tokens", p: "hob" }, fra: { n: "Reality Fracture" }, frc: { n: "Reality Fracture Commander", p: "fra" }, tfrc: { n: "Reality Fracture Commander Tokens", p: "frc" }, spg: { n: "Special Guests" }, dmr: { n: "Dominaria Remastered" }, dsk: { n: "Duskmourn: House of Horror" }, new: { n: "Brand New Set" }, anew: { n: "Brand New Set Art Series", p: "new" }, aaa: { n: "A", p: "bbb" }, bbb: { n: "B", p: "aaa" } };
    let k = 0;
    const c = (s: string, q: number, more: Partial<CollectionCard> = {}): CollectionCard => ({ ...card(500 + ++k, q), s, sn: (sets as Record<string, { n: string }>)[s]?.n ?? s, ...more });
    const b = (id: string, binder: string, cards: CollectionCard[], kind = "binder"): CollectionBinder => ({ id, binder, kind, cards, rev: 1 });
    const waiting = [c("hob", 2, { n: "Smaug" }), c("thob", 1), c("frc", 3, { n: "Sol Ring" }), c("anew", 1), c("new", 1), c("dmr", 1), c("dsk", 1, { n: "Overlord" })];
    const list = [b("unsorted", ".unsorted", waiting), b("tolkien", "Tolkien", [c("hob", 9, { n: "Smaug" }), c("spg", 1)]), b("rf", "Reality fracture!", []), b("duskmourn", "Duskmourn House of Horror", [c("war", 5)]), b("random", "Random Cards", [c("msh", 3), c("dmr", 4), c("war", 4)]),
      b("trade", "Trade binder", [c("new", 50)]), b("deck", "Deck", [c("new", 60), c("frc", 1, { n: "Sol Ring" })], "deck"), b("wants", "Wants", [c("new", 70, { n: "Overlord" })], "list")];
    const at = homes(list, sets, START_RULES, ["unsorted"]);
    ok("a set goes to the binder that is mostly it", at("hob") === "tolkien" && mainSet(list[1]) === "hob");
    ok("or to the one with its name, even an empty one", at("fra") === "rf" && at("dsk") === "duskmourn");
    ok("tokens and commander cards go with their set", at("thob") === "tolkien" && at("frc") === "rf" && at("tfrc") === "rf");
    ok("a set in a mixed binder stays there, but a stray or two say nothing", at("dmr") === "random" && at("spg") === undefined);
    ok("decks, lists and the trade binder are never a set's home", at("new") === undefined && at("nope", "Unheard of") === undefined);
    ok("sets that name each other don't hang it", family("aaa", sets).join() === "aaa,bbb" && at("aaa") === undefined);
    const mine = homes(list, sets, { ...START_RULES, homes: { frc: "deck", hob: "gone", dmr: "wants" } }, ["unsorted"]);
    ok("a set never goes to the trade binder by itself, even if it was once sent there", homes(list, sets, { homes: { hob: "trade", new: "trade" } }, ["unsorted"])("hob") === "tolkien" && homes(list, sets, { homes: { new: "trade" } }, ["unsorted"])("new") === undefined);
    ok("the owner's choice comes first, unless that binder is gone or only a list", mine("frc") === "deck" && mine("tfrc") === "deck" && mine("fra") === "rf" && mine("hob") === "tolkien" && mine("dmr") === "random");
    ok("piles are told by name", isPile({ binder: ".unsorted", kind: "binder" }) && isPile({ binder: "Scanned", kind: "binder" }) && !isPile({ binder: "Unsorted", kind: "deck" }) && !isPile({ binder: "The Hobbit", kind: "binder" }));

    const rows = rowsOf(list[0]);
    const to = (x: CollectionCard) => { const id = at(x.s, x.sn); return id ? { id, name: list.find(y => y.id === id)!.binder } : { name: newHomeName(x.s, x.sn, sets) }; };
    const piles = pilesOf(rows, to, [{ why: "trade", to: { id: "trade", name: "Trade binder" }, q: { [rows[0].key]: 1 } }]);
    ok("each card is in one pile, split when a copy is traded", countOf(piles.flatMap(p => p.cards)) === countOf(waiting) && piles[0].why === "trade" && piles[0].cards[0].q === 1 && piles.find(p => p.to.id === "tolkien")!.cards.find(x => x.n === "Smaug")!.q === 1, JSON.stringify(piles.map(p => [p.to.name, countOf(p.cards)])));
    ok("a set and its art cards share one new binder", piles.filter(p => !p.to.id).map(p => `${p.to.name} ${countOf(p.cards)}`).join() === "Brand New Set 2");
    const after = applyOps(list, putAwayOps(piles, list)), owned = (l: Iterable<CollectionBinder>) => countOf([...l].filter(x => x.kind !== "list").flatMap(x => x.cards));
    ok("putting everything away empties the pile and loses nothing", after.get("unsorted")!.cards.length === 0 && owned(after.values()) === owned(list) && after.get("brand-new-set")!.cards.length === 2 && countOf(after.get("trade")!.cards) === 51);
    const byNumber = [c("hob", 1, { cn: "10" }), c("hob", 1, { cn: "9" }), c("hob", 1, { cn: "9a" })].sort(fileOrder("number", () => "")).map(x => x.cn).join(), byColor = [c("hob", 1, { cn: "1", n: "x" }), c("hob", 1, { cn: "2", n: "y" }), c("hob", 1, { cn: "3", n: "z" })];
    const colors = new Map([[byColor[0].id, "WU"], [byColor[1].id, "G"], [byColor[2].id, "W"]]);
    ok("filed by number as people count, or by color", byNumber === "9,9a,10" && byColor.sort(fileOrder("color", id => colors.get(id))).map(x => x.n).join("") === "zyx", byNumber);
  }

  // --- Commander staples: owned, to gather, and still to get ---
  {
    const { STAPLE_GROUPS, STAPLE_BINDER, chosenStaples, gatherOps, readStaples, stapleStates } = await import("../src/lib/staples");
    const { START_RULES, homes, pilesOf, putAwayOps, rowsOf, stapleBinder } = await import("../src/lib/putAway");
    const { readFileSync } = await import("node:fs");
    const real = readStaples(JSON.parse(readFileSync("public/build/staples.json", "utf8"))), named = (n: string) => real.find(s => s.n === n);
    ok("the staples list is whole", real.length === 500 && new Set(real.map(s => s.o)).size === 500 && real.every(s => /^[0-9a-f-]{36}$/.test(s.o) && /^[0-9a-f-]{36}$/.test(s.id) && /^[WUBRG]*$/.test(s.colors) && STAPLE_GROUPS.includes(s.group)) && real[0].rank === 1);
    ok("and in groups that make sense", named("Sol Ring")?.group === "Ramp" && named("Farseek")?.group === "Ramp" && named("Command Tower")?.group === "Lands" && named("Swords to Plowshares")?.group === "Removal and counterspells" && named("Demonic Tutor")?.group === "Tutors" && named("Blasphemous Act")?.group === "Board wipes" && !real.some(s => s.n === "Forest"));
    const all = readStaples({ on: "2026-12-29", cards: ["Ring", "Boots", "Bolt // Flash", "Swamp Thing", "Proxy", "Swap", "Nope"].map((n, i) => `${n}|||R|o${i}|p${i}`) });
    ok("only so many count, without the ones left out", chosenStaples(all, { top: 3, hide: ["o1"] }).map(s => s.n).join() === "Ring,Bolt // Flash");
    const b = (id: string, binder: string, cards: CollectionCard[], kind = "binder"): CollectionBinder => ({ id, binder, kind, cards, rev: 1 }), c = (k: number, n: string, q = 1, more: Partial<CollectionCard> = {}) => ({ ...card(700 + k, q), n, ...more });
    const list = [b("box", "Commander Staples", [c(1, "Ring"), c(9, "Mine")]), b("fdn", "Foundations", [c(2, "Ring", 4), c(3, "Bolt // Flash", 1, { f: "foil" }), c(4, "Bolt // Flash", 2)]), b("unsorted", ".unsorted", [c(5, "Bolt // Flash", 3, { f: "foil" })]), b("deck", "Deck", [c(6, "Boots")], "deck"), b("trade", "Trade", [c(7, "Swap")]), b("want", "Want", [c(8, "Nope")], "list"), b("px", "Proxies", [c(10, "Proxy", 1, { proxy: true })])];
    const home = stapleBinder(list, undefined), at = (l: CollectionBinder[], h = home) => stapleStates(all, l, START_RULES, h), was = at(list);
    ok("each staple is in the binder, free to gather, only in a deck or for trade, or missing", home?.id === "box" && was.map(x => x.at).join() === "in,deck,free,none,none,deck,none", was.map(x => x.at).join());
    ok("a card not filed yet is the one to gather, else a plain copy", was[2].pull!.from === "unsorted" && at(list.filter(x => x.id !== "unsorted"))[2].pull!.key === rowKey(list[1].cards[2]) && was[2].q === 6 && was[0].where[0].binder === "Commander Staples");
    const fresh = list.filter(x => x.id !== "box"), free = at(fresh, undefined).filter(x => x.pull).map(x => x.pull!), after = applyOps(fresh, gatherOps(free, fresh, undefined));
    const box = [...after.values()].find(x => x.binder === STAPLE_BINDER)!;
    ok("gathering makes the binder and moves one of each", box.cards.map(x => `${x.n} ${x.q}`).sort().join() === "Bolt // Flash 1,Ring 1" && countOf([...after.values()].flatMap(x => x.cards)) === countOf(fresh.flatMap(x => x.cards)) && at([...after.values()], box).filter(x => x.at === "free").length === 0);
    ok("the staples binder is never a set's home", homes([b("s", "Staples", [c(11, "x", 9)])], {}, START_RULES)("fdn") === undefined);
    const rows = rowsOf(list[2]), piles = pilesOf(rows, () => ({ id: "fdn", name: "Foundations" }), [{ why: "trade", to: { name: "Trade" }, q: { [rows[0].key]: 1 } }, { why: "staples", to: { id: "box", name: "Commander Staples" }, q: { [rows[0].key]: 1 } }]);
    ok("putting away: one to trade, one to staples, the rest with its set", piles.map(p => `${p.why} ${countOf(p.cards)}`).join() === "trade 1,staples 1,set 1");
    const two = applyOps(list.filter(x => x.id !== "trade"), putAwayOps([{ key: "a", why: "trade", to: { name: "New one" }, cards: [{ ...rows[0], q: 1 }] }, { key: "b", why: "set", to: { name: "New one" }, cards: [{ ...rows[0], q: 2 }] }], list));
    ok("two piles for one new binder make it once", countOf([...two.values()].find(x => x.binder === "New one")!.cards) === 3 && !two.get("unsorted")!.cards.length);
  }

  // --- Land and mana rock cycles ---
  {
    const { chosenStaples, cycleFor, readCycles, readStaples } = await import("../src/lib/staples");
    const { readFileSync } = await import("node:fs");
    const cycles = readCycles(JSON.parse(readFileSync("public/build/cycles.json", "utf8"))), of = (k: string) => cycles.find(c => c.k === k)!;
    ok("the cycles are whole", cycles.length >= 50 && new Set(cycles.map(c => c.k)).size === cycles.length && cycles.every(c => c.cards.length >= 5 && c.about && c.cards.every(s => /^[0-9a-f-]{36}$/.test(s.o) && /^[0-9a-f-]{36}$/.test(s.id))));
    const pairs = ["fetch", "shock", "dual", "surveil", "bond", "verge", "check", "slow", "fast", "pain", "filter", "filter2", "path", "snarl", "bike", "scry", "bounce", "restless", "signet", "talisman"];
    ok("one land or rock for every pair of colors", pairs.every(k => of(k).cards.length === 10 && new Set(of(k).cards.map(s => s.colors)).size === 10 && of(k).cards.every(s => s.colors.length === 2)), pairs.filter(k => of(k).cards.length !== 10).join());
    ok("for a deck's colors: what it can use, and no more", cycleFor(of("shock"), "GB").map(s => s.n).join() === "Overgrown Tomb" && cycleFor(of("shock"), "WUB").length === 3 && cycleFor(of("rock"), "W").length === of("rock").cards.length && cycleFor(of("medallion"), "R")[0].n === "Ruby Medallion");
    const all = readStaples({ on: "", cards: ["Ring|||R|o1|p", `Steam Vents|UR|L||${of("shock").cards.find(s => s.n === "Steam Vents")!.o}|p`] }), got = chosenStaples(all, { top: 1, hide: [of("shock").cards[0].o], cycles: ["shock"] }, cycles);
    ok("a cycle can count as staples, each card once, without what was left out", got.length === 10 && got[0].n === "Ring" && got.filter(s => s.n === "Steam Vents").length === 1 && got.find(s => s.n === "Steam Vents")!.rank === 2 && chosenStaples(all, { top: 1, hide: [] }, cycles).length === 1);
  }

  // --- Ordering: printings, stores in order, links, and what is on its way ---
  {
    const S = await import("../src/lib/shopping"), { asWhich, cheapest, sameWhich, takes, whichSays } = await import("../src/lib/wants");
    type P = import("../src/lib/wants").WantPrint; type L = import("../src/lib/shopping").Line; type O = import("../src/lib/shopping").Offer;
    const print = (k: number, set: string, cn: string, prices: P["prices"], more: Partial<P> = {}): P => ({ id: uuid(k), name: "Sol Ring", set, set_name: set.toUpperCase(), collector_number: cn, rarity: "uncommon", released_at: "2024-01-01", finishes: ["nonfoil", ...(prices.usd_foil ? ["foil"] : [])], tcgplayer_id: 1000 + k, prices, ...more });
    const prints = [print(1, "cmm", "703", { usd: "2.00", usd_foil: "6.00" }), print(2, "c21", "263", { usd: "1.50" }), print(3, "sld", "1", { usd: "0.90" }), print(4, "wc99", "x", { usd: "0.10" }, { border_color: "gold" })];
    const ref = (k: number) => { const p = prints[k - 1]; return { id: p.id, s: p.set, sn: p.set_name, cn: p.collector_number }; };
    ok("any printing, only some, or any but some", cheapest({}, prints)?.id === uuid(3) && cheapest({ some: [ref(1), ref(2)] }, prints)?.id === uuid(2) && cheapest({ not: [ref(3)] }, prints)?.id === uuid(2) && cheapest({ not: [ref(3), ref(2)], f: "foil" }, prints)?.usd === 6 && !takes({ not: [ref(3)] }, prints[3]) && takes({ some: [ref(4), ref(1)] }, prints[3]));
    ok("choices are kept as what they are", asWhich("only", [ref(1)]).only?.id === uuid(1) && asWhich("only", [ref(1), ref(2)]).some?.length === 2 && !asWhich("any", [ref(1)]).some && sameWhich({ some: [ref(1), ref(2)] }, { some: [ref(2), ref(1)] }) && !sameWhich({}, { not: [ref(1)] }) && whichSays({ not: [ref(3)] }) === "any printing but SLD");
    const line = (more: Partial<L> = {}): L => ({ key: "a", n: "Sol Ring", o: uuid(9), q: 1, c: "LP", img: uuid(1), ...more });
    const shelf = { [uuid(1)]: [["mtg/cmm/sol-ring", 2.49, 1, 1.99, 2, 1.5, 9, 1, 9], ["mtg/cmm/sol-ring-foil", 7, 0, 5, 1, 4, 0, 3, 0], null], [uuid(3)]: [["mtg/sld/sol-ring", 0.8, 0, 0.7, 0, 0.6, 4, 0.5, 0], null, null] } as import("../src/lib/shopping").KingdomShelf;
    const at = (l: L) => S.offersFor(l, prints, shelf), ck = (l: L) => at(l).filter(o => o.store === "ck").map(o => `${o.c} ${o.usd}`).sort().join();
    ok("only copies in stock, in the condition wanted or better", ck(line({ f: "normal" })) === "LP 1.99,NM 2.49" && ck(line({ c: "NM" })) === "NM 2.49" && ck(line({ c: "MP", not: [ref(1)] })) === "MP 0.6" && ck(line({ f: "foil" })) === "LP 5");
    const rules = { ...S.START_BUYING }, plan = (l: L[], r = rules, more: (l: L) => O[] = () => []) => { const p = S.planOrder(l, x => [...more(x), ...at(x)], r); return [...S.STORES.flatMap(s => p.at[s].map(b => `${s} ${b.q}x${b.offer.usd ?? "?"}`)), ...p.short.map(x => `short ${x.q}`), ...p.out.map(() => "out")].join(); };
    ok("the first store that has it, the cheapest first, the rest from the next", plan([line({ q: 5, f: "normal" })]) === "ck 2x1.99,ck 1x2.49,tcg 2x0.9", plan([line({ q: 5, f: "normal" })]));
    ok("two lines never take the same copy", plan([line({ q: 2, f: "normal" }), line({ key: "b", q: 2, f: "normal" })]) === "ck 2x1.99,ck 1x2.49,tcg 1x0.9");
    ok("stores in any order, or not at all", plan([line()], { ...rules, order: ["tcg", "ck", "local"] }) === "tcg 1x0.9" && plan([line()], { ...rules, off: ["ck"] }) === "tcg 1x0.9" && plan([line({ only: ref(4) })], { ...rules, off: ["tcg"] }) === "short 1" && plan([line({ at: "none" })]) === "out");
    ok("a card can go to one store whatever the order", plan([line({ at: "tcg" })]) === "tcg 1x0.9");
    ok("a store that asks far more can be passed over, but not for cents", plan([line({ f: "normal" })], { ...rules, over: 50 }) === "tcg 1x0.9" && plan([line({ only: ref(1), f: "normal" })], { ...rules, over: 10 }) === "ck 1x1.99" && plan([line({ c: "NM", only: ref(1), f: "normal" })], { ...rules, over: 10 }) === "ck 1x2.49");
    const has = (l: L) => S.localOffers(l, prints, undefined, "shop.example.com");
    ok("what I found at the local store comes first", plan([line({ q: 3, f: "normal", found: { q: 1, usd: 1 } })], rules, has) === "local 1x1,ck 2x1.99" && plan([line({ found: { q: 1 } })], rules, has) === "local 1x?" && plan([line({ found: { q: 0 } })], rules, has) === "ck 1x1.99");
    const listing = (title: string, v: string, usd: number, q: number, grade = "Near Mint") => ({ title, handle: "h", variants: [{ id: v, q, title: grade, price: { amount: usd * 100, currency: "USD" }, availability: { available: q > 0 } }] });
    const search = [listing("Sol Ring [CMM - 0703]", "11", 1.8, 2), listing("Sol Ring [CMM - 703]", "12", 1, 1, "Damaged"), listing("Sol Ring [SLD - 1]", "13", 0.5, 1), listing("Sol Ring (Extended Art) [XYZ - 5]", "14", 0.4, 0)];
    const shelfOf = (l: L) => S.localOffers(l, prints, search, "shop.example.com");
    ok("or what its search found, by printing and condition", shelfOf(line()).map(o => o.v).join() === "11,13" && shelfOf(line({ not: [ref(3)] })).map(o => `${o.v} ${o.id === uuid(1)}`).join() === "11 true" && shelfOf(line({ c: "DM" })).length === 3);
    const picks = S.planOrder([line({ q: 3, not: [ref(3)] })], shelfOf, rules).at.local;
    ok("its cart is filled in", S.cartLink("shop.example.com", picks) === "https://shop.example.com/cart/11:3" && S.cartLink("shop.example.com", S.planOrder([line({ found: { q: 1 } })], has, rules).at.local) === null);

    const buy = (n: number, more: Partial<O> = {}, l: Partial<L> = {}) => ({ line: line({ key: String(n), n: `Card's ${n} // Back`, ...l }), q: 1, offer: { store: "tcg" as const, id: uuid(n), s: "cmm", sn: "CMM", cn: String(n), usd: 1, q: 99, t: 5000 + n, ...more } });
    const mass = S.massEntries([buy(1), buy(1), buy(2), buy(3, { f: "foil" }), buy(4, {}, { c: "NM" }), buy(5, { t: undefined })]), urls = mass.flatMap(m => m.links.map(l => l.url));
    ok("Mass Entry gets exact printings, a list for each finish and condition", mass.map(m => `${m.foil} ${m.c} ${m.cards}`).join() === "false NM 1,false LP 4,true LP 1" && urls[1] === "https://www.tcgplayer.com/massentry?productline=Magic&c=2-5001%7C%7C1-5002" && urls[2].endsWith("c=1%20Card%27s%205%20%5BCMM%5D"), urls.join("\n"));
    const long = S.kingdomLinks(Array.from({ length: 400 }, (_, i) => buy(i, { store: "ck" })));
    ok("the deck builder gets names, in as many links as it takes", long.length > 1 && long.every(l => l.url.length < 8000) && long.reduce((n, l) => n + l.lines, 0) === 400 && decodeURIComponent(long[0].url.split("?c=")[1]).startsWith("1 Card's 0\n1 Card's 1\n"));

    const g = S.readGrades("1 Sol Ring (CMM) 703 NM\n2 Arcane Signet LP+\n1 Lim-Dul's Vault\n1 Mana Crypt [Moderately Played]\n1 Island *F* HP");
    ok("a pasted line can say its condition", g.text.split("\n").map(x => x.trim()).join("|") === "1 Sol Ring (CMM) 703|2 Arcane Signet|1 Lim-Dul's Vault|1 Mana Crypt|1 Island *F*" && [...g.grades].join("|") === "0,NM|1,LP|3,MP|4,HP", JSON.stringify([g.text, [...g.grades]]));

    const order = S.orderOf("ck", "Card Kingdom", [{ ...buy(1, { usd: 30, c: "LP", r: "R" }, { want: "w1" }), q: 2 }, buy(2, { usd: 15, c: "NM" })], "2026-12-31", "id1", 100, "Deck");
    ok("shipping is shared out over the cards", order.lines[0].usd === 40 && order.lines[1].usd === 20 && order.lines[0].want === "w1");
    const some = S.arrive(order, [1, 0], "2027-01-04"), rest = S.arrive(some.order, [5, 1], "2027-01-05"), way = S.onTheWay([some.order]);
    ok("part of an order comes, then the rest", some.cards.length === 1 && some.cards[0].q === 1 && some.cards[0].p === 40 && some.cards[0].c === "light_played" && some.cards[0].r === "R" && S.isOpen(some.order) && rest.cards.map(c => c.q).join() === "1,1" && !S.isOpen(rest.order) && rest.order.done === "2027-01-05" && rest.wants.get("w1") === 1);
    ok("what is on its way isn't bought twice", way.want.get("w1") === 1 && way.deck("Deck").get(uuid(9)) === 2 && S.onTheWay([rest.order]).want.size === 0 && S.onTheWay([{ ...some.order, done: "x" }]).want.size === 0);
    ok("saved rules survive a new store or a bad one", S.readRules({ order: ["tcg", "nope" as never] }).order.join() === "tcg,local,ck" && S.readRules(null).c === "LP");
  }

  // --- What other stores pay ---
  {
    const { NO_RATES, priceBy, storeOffer } = await import("../src/lib/storePrices");
    const { readPriceList } = await import("../src/lib/server/cardKingdom");
    const rates = { ...NO_RATES, name: "Test store", ranges: [{ from: 1, cash: 40, credit: 50 }, { from: 20, cash: 60, credit: 75 }], bulkUnder: 1, bulk: { thousand: { cash: 4, credit: 5 }, rare: { cash: 0.1, credit: 0.15 }, foil: { cash: 0.05, credit: 0.06 } }, languages: ["en", "ja"] };
    const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 1e-9, pays = (c: Partial<CollectionCard>, market: number | null) => storeOffer(rates, card(1, 1, c), market);
    ok("a store's percentages, by range", near(pays({}, 10)?.cash, 4) && near(pays({}, 10)?.credit, 5) && near(pays({}, 100)?.cash, 60));
    ok("condition counts before the range is picked", near(pays({ c: "light_played" }, 21)?.cash, 21 * 0.9 * 0.4) && near(pays({ c: "poor" }, 100)?.credit, 22.5));
    ok("played below the lowest range isn't bought", pays({ c: "poor" }, 2)?.cash === 0);
    ok("bulk pays a flat amount", near(pays({ r: "C" }, 0.2)?.cash, 0.004) && near(pays({ r: "M", c: "poor" }, 0.2)?.credit, 0.15) && near(pays({ r: "C", f: "foil" }, 0.2)?.cash, 0.05) && pays({}, 0.99)!.bulk && !pays({}, 1)!.bulk);
    ok("no offer for a proxy or another language, none known without a price", pays({ proxy: true }, 50)?.cash === 0 && pays({ l: "de" }, 50)?.credit === 0 && near(pays({ l: "ja" }, 50)?.cash, 30) && pays({}, null) === null);
    const entry = (id: number, more: object) => ({ id, sku: "x", scryfall_id: uuid(id), name: 'A "quoted" },{ name', variation: "", edition: "Foundations", is_foil: "false", price_retail: "2.00", qty_retail: 1, price_buy: "1.00", qty_buying: 3, condition_values: { nm_price: "2.00", nm_qty: 0, ex_price: "1.60", ex_qty: 4, vg_price: "1.20", vg_qty: 0, g_price: "0.80", g_qty: 0 }, url: `mtg/x-${id}`, ...more });
    const text = JSON.stringify({ meta: { created_at: "x" }, data: [entry(1, {}), entry(1, { is_foil: "true", price_retail: "5.00", price_buy: "2.50", qty_buying: 0 }), entry(1, { is_foil: "true", variation: "Foil Etched", price_retail: "7.00" }), entry(2, { edition: "Mystery Booster/The List", price_retail: "9.00" }), entry(2, {}), entry(3, { scryfall_id: null })] });
    for (const size of [1, 7, 100_000]) {
      const list = await readPriceList((async function* () { for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size); })());
      ok(`reads Card Kingdom's list in pieces of ${size}`, list.size === 2 && JSON.stringify(list.get(uuid(1))) === "[2,5,7,1,0,1,3,0,3]" && list.get(uuid(2))![0] === 2);
      const rows = Object.fromEntries(list);
      if (size === 1) ok("a foil is priced as a foil, and only then", priceBy("kingdom", card(1, 1, { f: "foil" }), null, rows, null) === 5 && priceBy("kingdomPays", card(1, 1, { f: "foil" }), null, rows, null) === 0 && priceBy("kingdom", card(2, 1, { f: "foil" }), null, rows, null) === null && priceBy("cash", card(1, 1), null, rows, null) === null);
    }
    {
      const { readShelf } = await import("../src/lib/server/cardKingdom"), shelf = new Map<string, string>(), about: { made?: string } = {};
      await readPriceList((async function* () { for (let i = 0; i < text.length; i += 11) yield text.slice(i, i + 11); })(), shelf, about);
      ok("and what it has in each condition", [...shelf.keys()].join() === `${uuid(1)}0,${uuid(1)}1,${uuid(1)}2,${uuid(2)}0` && JSON.stringify(readShelf(shelf.get(`${uuid(1)}0`)!)) === '["mtg/x-1",2,0,1.6,4,1.2,0,0.8,0]' && about.made === "x", JSON.stringify([...shelf]));
    }
    ok("a list cut short is refused", await readPriceList((async function* () { yield text.slice(0, -40); })()).then(() => false, () => true));
    const r = await fetch(`${SITE}/api/card-kingdom`, { method: "POST", body: JSON.stringify({ ids: [uuid(1)] }) });
    ok("strangers can't ask for prices", r.status === 403);
  }

  // --- Trades ---
  {
    const { addGot, evenUp, extrasWorth } = await import("../src/lib/trade");
    const cash = (side: "give" | "get", each: number) => ({ id: side, side, kind: "cash" as const, name: "", q: 1, each });
    const sides = (l: ReturnType<typeof evenUp>) => `${extrasWorth(l, "give")}/${extrasWorth(l, "get")}`;
    ok("evens up with cash from whoever is short", sides(evenUp([], 10, 24.5, "n")) === "14.5/0" && sides(evenUp([], 24.5, 10, "n")) === "0/14.5");
    ok("takes cash back before asking the other side", sides(evenUp([cash("give", 20)], 35, 15, "n")) === "0/0" && sides(evenUp([cash("give", 5)], 35, 15, "n")) === "0/15");
    ok("adds to cash that is there, and leaves other things alone", sides(evenUp([cash("give", 5), { id: "b", side: "get", kind: "sealed", name: "Box", q: 2, each: 100 }], 5, 212.1, "n")) === "212.1/200");
    const got = (n: number, q: number, more = {}) => ({ ...card(n, q, more), finishes: ["nonfoil", "foil"] });
    const all2 = addGot([got(1, 1)], [got(1, 2), got(1, 1, { f: "foil" }), got(2, 1, { signed: false }), got(2, 1)]);
    ok("the same card twice is one line", all2.map(c => `${c.cn}${c.f ?? ""}x${c.q}`).join() === "1x3,1foilx1,2x2");
    const bad = await fetch(`${SITE}/api/tcg-prices?set=../x`);
    ok("low and high prices need a set code", bad.status === 400);
  }

  // --- The life counter ---
  {
    const L = await import("../src/lib/life");
    const g = L.newLife(["Ann", "Bo", "Cy", "Di"].map((name, i) => ({ name, deck: i ? "" : "Elves", deckId: i ? undefined : "elves-1", two: i === 1 })), 40, true, "2026-12-26T18:00:00.000Z");
    let l = L.addHit(L.addHit(L.addLife(g, 0, -3), 0, 1, 0, 1), 0, 1, 1, 20);
    ok("commander damage comes off the total, each commander apart", l.seats[0].life === 16 && L.outBecause(l.seats[0]) === null && g.seats[0].life === 40);
    ok("21 from one of them is lethal", L.outBecause(L.addHit(l, 0, 1, 1, 1).seats[0]) === "21 commander damage");
    ok("taking it off gives the life back, and not more than was there", L.addHit(L.addHit(l, 0, 1, 0, -1), 0, 1, 0, -1).seats[0].life === 17);
    ok("10 poison, or no life", L.outBecause(L.addCounter(g, 2, "poison", 10).seats[2]) === "10 poison" && L.outBecause(L.addLife(g, 2, -41).seats[2]) === "-1 life" && L.addCounter(g, 2, "tax", -1).seats[2].counters.tax === 0);
    const dead = L.addLife(g, 1, -40), angel = L.say(dead, 1);
    ok("someone can be kept in, taken out, and put back", L.outBecause(angel.seats[1]) === null && L.outBecause(L.say(angel, 1).seats[1]) === "0 life" && L.say(angel, 1).seats[1].say === undefined && L.outBecause(L.say(g, 1).seats[1]) !== null && L.outBecause(L.say(L.say(g, 1), 1).seats[1]) === null);
    l = L.goFirst(g, 2);
    const turns = (x: typeof l, n: number) => Array.from({ length: n }, () => { x = L.passTurn(x); return `${x.turn}r${x.round}`; }).join();
    ok("turns go around, and a round ends where it began", turns(l, 5) === "3r1,0r1,1r1,2r2,3r2", turns(l, 5));
    ok("skipping anyone who is out, the first player too", turns(L.addLife(L.addLife(l, 0, -40), 2, -40), 3) === "3r1,1r1,3r2", turns(L.addLife(L.addLife(l, 0, -40), 2, -40), 3));
    ok("nobody's turn until someone goes first", L.passTurn(g) === g);
    ok("a marker is with one player, or none", L.hold(L.hold(g, "monarch", 1), "monarch", 2).holds.monarch === 2 && L.hold(L.hold(g, "monarch", 1), "monarch", 1).holds.monarch === undefined);
    const two = L.addLife(L.addLife(g, 0, -40), 1, -40);
    ok("the last one in wins", L.lastOne(two) === null && L.lastOne(L.say(two, 2)) === 3);
    const log = L.toGame(L.passTurn(l), 3, new Date("2026-12-26T19:05:00Z"), "2026-12-26"), { problemWith, tidy } = await import("../src/lib/games");
    ok("it fills in the game log", problemWith(tidy(log)) === null && log.minutes === 65 && log.turns === 1 && log.first === 2 && JSON.stringify(log.players[0]) === '{"name":"Ann","deck":"Elves","deckId":"elves-1"}', JSON.stringify(log));
    ok("a clock left running isn't believed, nor turns nobody counted", L.toGame(g, null, new Date("2026-12-28T00:00:00Z"), "2026-12-28").minutes === undefined && L.toGame(g, null, new Date(), "x").turns === undefined);
    for (const n of [2, 3, 4, 5, 6]) for (const sides of [true, false]) {
      const p = L.places(n, sides), cells = p.flatMap(c => (c.wide ? [`1/${c.row}`, `2/${c.row}`] : [`${c.col}/${c.row}`]));
      ok(`${n} players fill the screen${sides ? ", by the sides" : ""}`, p.length === n && new Set(cells).size === cells.length && cells.length === 2 * Math.max(...p.map(c => c.row)));
    }
  }

  // --- The shared trade binder ---
  {
    const { findWanted, forTrade, packWanted, readWanted, tradeKey } = await import("../src/lib/tradeBinder");
    const { openShare, readShare, saveShare, stopShare } = await import("../src/lib/server/tradeBinder");
    const { rowKey: rk } = await import("../src/lib/collection");
    const u = "trader1", own = (id: string, kind: string, cards: CollectionCard[]) => put(`users/${u}/collection/${id}`, { binder: { stringValue: `Secret ${id}` }, kind: { stringValue: kind }, cards: { stringValue: JSON.stringify(cards) } });
    own("trades", "binder", [card(1, 1, { p: 12.34, a: "2025-05-05" }), card(1, 2, { p: 9.87 }), card(2, 1, { f: "foil", c: "good", l: "ja", signed: true }), card(3, 1, { proxy: true })]);
    own("mine", "binder", [card(1, 1, { p: 1 }), card(4, 1)]);
    own("wish", "list", [card(5, 1)]);
    const set = { title: "For trade", note: "Looking for <b>lands</b>", prices: true, binders: ["trades", "wish", "gone"] };
    ok("nothing is shared to begin with", await readShare(u) === null);
    const bad = await Promise.all([{ ...set, binders: [] }, { ...set, title: " " }, { ...set, uid: "someone" }, null].map(b => saveShare(u, b).then(() => "", e => (e as Error).message)));
    ok("bad settings are refused, in words", bad.every(Boolean) && /at least one binder/.test(bad[0]) && await readShare(u) === null, bad.join(" / "));
    const s = await saveShare(u, set), seen = await openShare(s.id);
    ok("shared cards: copies together, no proxies, no list", seen?.cards.map(c => `${c.n}x${c.q}`).join() === "Card 1x3,Card 2x1", JSON.stringify(seen));
    ok("nothing private in them", !/12\.34|9\.87|2025-05-05|2026-01-02|Secret|trades|trader1/.test(JSON.stringify(seen)) && Object.keys(forTrade([{ id: "x", binder: "x", kind: "binder", rev: 0, cards: [{ ...card(1, 1), later: "private" } as CollectionCard] }], ["x"])[0]).join() === "k,n,s,sn,cn,r,q,id");
    const page = await fetch(`${SITE}/trades/${s.id}`), html = await page.text();
    ok("anyone with the link can open it", page.status === 200 && html.includes("Card 1") && html.includes("noindex") && !html.includes("<b>lands"), String(page.status));
    ok("and finds nothing private in the page", !/12\.34|9\.87|2025-05-05|2026-01-02|Secret|trader1/.test(html) && !html.includes("Card 4"));
    const again = await saveShare(u, { ...set, title: "New name", binders: ["mine"] });
    ok("changing it keeps the link", again.id === s.id && (await openShare(s.id))?.title === "New name" && (await openShare(s.id))?.cards.map(c => c.n).join() === "Card 1,Card 4");
    await saveShare(u, set);
    const wanted = [{ k: tradeKey(card(1, 1)), q: 4 }, { k: tradeKey(card(2, 1, { f: "foil", c: "good", l: "ja", signed: true })), q: 1 }];
    ok("a list survives being a link", JSON.stringify(readWanted(new URL(`https://x/?give=${packWanted(wanted)}`).searchParams.get("give")!)) === JSON.stringify(wanted) && !readWanted("x*1,,*,<script>*2").length);
    const f = findWanted([...wanted, { k: tradeKey(card(9, 1)), q: 2 }], await readCollection(u), ["trades"]);
    ok("finds the copies asked for, the shared ones first", f.short === 2 && f.give.map(g => `${g.from}${g.q}`).join() === "trades1,trades2,mine1,trades1" && f.give[0].key === rk(card(1, 1, { p: 12.34, a: "2025-05-05" })), JSON.stringify(f));
    for (const method of ["GET", "POST", "DELETE"]) ok(`strangers can't ${method} the settings`, (await fetch(`${SITE}/api/collection/share`, { method, ...(method === "GET" ? {} : { body: "{}" }) })).status === 403);
    await stopShare(u);
    ok("stopped, the link is dead, and a new one is different", await openShare(s.id) === null && (await fetch(`${SITE}/trades/${s.id}`)).status === 404 && (await fetch(`${SITE}/trades/..%2Fusers`)).status === 404 && (await saveShare(u, set)).id !== s.id);
  }

  // --- Price history ---
  // --- Answers worked out ahead of time ---
  {
    const now = { integerValue: String(Date.now()) }, ready = (is: unknown) => ({ at: now, json: { stringValue: JSON.stringify(is) } });
    put("ready/boxes", ready({ "ZZZ|Play Booster Box": { price: { is: { set: "ZZZ", marketPrice: 123 } }, ev: { none: "MTGJSON has no set ZZZ" } } }));
    put("ready/sets", ready([{ code: "zzz", name: "Test Set", set_type: "expansion", released_at: "2026-01-02", card_count: 300, digital: false }]));
    const get = async (p: string) => { const r = await fetch(`${SITE}${p}`); return { status: r.status, cache: r.headers.get("cache-control") ?? "", is: await r.json() as Record<string, unknown> }; };
    const [price, ev, sets, codes] = await Promise.all([get("/api/market-price?set=zzz&type=Play%20Booster%20Box"), get("/api/box-ev?set=ZZZ,SPG&type=Play%20Booster%20Box"), get("/api/sets"), get("/api/sets?codes=ZZZ")]);
    ok("a box's price is ready", price.status === 200 && price.is.marketPrice === 123 && /s-maxage/.test(price.cache), JSON.stringify(price));
    ok("and so is that there is none, which is remembered too", ev.status === 404 && /no set ZZZ/.test(String(ev.is.error)) && /s-maxage/.test(ev.cache), JSON.stringify(ev));
    ok("the sets are ready", (sets.is.sets as { code: string }[])?.[0]?.code === "ZZZ" && /s-maxage/.test(sets.cache) && (codes.is.releases as Record<string, string>).ZZZ === "2026-01-02", JSON.stringify([sets, codes]));

    const { kingdomPrices } = await import("../src/lib/storePrices"), kept = new Map<string, string>(), KEY = "ccs-card-kingdom-v1";
    Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } });
    const run = async (ids: string[]) => { const asked: string[][] = [], shown: unknown[] = []; await kingdomPrices(ids, async a => { asked.push(a); return { a: [2] }; }, r => shown.push(structuredClone(r))); return JSON.stringify([asked, shown]); };
    ok("Card Kingdom is asked the first time", await run(["a", "b"]) === '[[["a","b"]],[{"a":[2],"b":[]}]]');
    ok("then remembered", await run(["a", "b"]) === '[[],[{"a":[2],"b":[]}]]' && await run(["a", "c"]) === '[[["c"]],[{"a":[2],"b":[]},{"a":[2],"b":[],"c":[]}]]');
    kept.set(KEY, JSON.stringify({ at: 5, rows: { a: [1], z: [9] } }));
    ok("old prices are shown while new ones are asked for", await run(["a"]) === '[[["a","z"]],[{"a":[1],"z":[9]},{"a":[2],"z":[]}]]' && JSON.parse(kept.get(KEY)!).at > 5, kept.get(KEY));
  }

  {
    const { halfOf, movers, packGrid, packKeys, packPrice, readHistory, unpackGrid, unpackKeys, unpackPrice, withTotals, worthOver } = await import("../src/lib/priceHistory");
    const { recordPrices } = await import("../src/lib/server/priceHistory");
    const { listDocs } = await import("../src/lib/server/firestore");
    ok("prices survive being packed", [0.01, 0.5, 19.99, 399.99, 400, 1234, 9999].every(v => unpackPrice(packPrice(v)) === v) && unpackPrice(packPrice(null)) === null && unpackPrice(packPrice(0.004)) === 0.01 && unpackPrice(packPrice(1e9))! > 25_000);
    const grid = Uint16Array.from({ length: 600 }, (_, i) => (i * 7919) % 65_536);
    ok("a grid comes back the same", String(await unpackGrid(await packGrid(grid, 6), 6)) === String(grid));
    const keys = [`${uuid(1)}|`, `${uuid(2)}|foil`, "0a1b2c3d-1111-4abc-8def-0123456789ab|etched"];
    ok("so do the cards' keys", unpackKeys(packKeys(keys)).join() === keys.join());
    ok("half years", halfOf("2026-06-30") === "2026-1" && halfOf("2026-07-01") === "2026-2");

    // Record a stretch of days for an account of its own
    const u = "prices1", there = `users/${u}/collection`, own = (cards: CollectionCard[], id = "b", kind = "binder") => put(`${there}/${id}`, { binder: { stringValue: id }, kind: { stringValue: kind }, cards: { stringValue: JSON.stringify(cards) } });
    let asked = 0;
    const at = (day: number) => async (ids: string[]) => { asked += ids.length; return new Map(ids.map(i => [i, [day, day * 10, null] as [number, number, null]])); };
    const date = (i: number) => new Date(Date.UTC(2026, 5, 1 + i)).toISOString().slice(0, 10);
    own([card(1, 2, { p: 1, a: "2026-05-01" }), card(2, 1, { f: "foil", a: "2026-06-20", p: 5 }), card(9, 1, { proxy: true })]);
    own([card(3, 4)], "wants", "list");
    for (let i = 0; i < 45; i++) { if (i === 40) own([card(1, 1, { p: 1, a: "2026-05-01" }), card(4, 1, { a: date(40) })]); await recordPrices(u, date(i), at(i + 1)); }
    const before = asked;
    ok("a day is recorded once", !(await recordPrices(u, date(44), at(99))) && asked === before);
    ok("nor is an earlier day added late", !(await recordPrices(u, date(43), at(99))));
    const kept = new Map((await listDocs<never>(`users/${u}/prices`)).map(d => [d.id, d.data as never]));
    ok("daily, and by half year", [...kept.keys()].sort().join() === "2026-1,2026-2,days,index", [...kept.keys()].join());
    const h = await readHistory(kept.get("index")!, [kept.get("2026-1")!, kept.get("2026-2")!, kept.get("days")!], new Set([1, 2, 3, 4].map(n => `${uuid(n)}|${n === 2 ? "foil" : ""}`)));
    ok("five weeks of days, and a day a week before that", h.dates.length === 35 + 2 && h.dates.slice(0, 3).join() === [date(0), date(7), date(10)].join(), h.dates.slice(0, 4).join());
    ok("each day has its price", h.prices.get(`${uuid(1)}|`)!.join() === [1, 8, ...Array.from({ length: 35 }, (_, i) => i + 11)].join() && h.prices.get(`${uuid(2)}|foil`)![0] === 10, h.prices.get(`${uuid(1)}|`)!.join());
    ok("wanted cards are kept too, but not counted", h.prices.has(`${uuid(3)}|`) && h.totals[date(0)][0] === 2 * 1 + 10 && h.totals[date(0)][2] === 3, JSON.stringify(h.totals[date(0)]));
    ok("a card added later starts when it did", h.since.get(`${uuid(4)}|`) === h.dates.indexOf(date(40)) && h.prices.get(`${uuid(4)}|`)![0] === 41);
    const mine = [card(1, 1, { p: 1, a: "2026-05-01" }), card(4, 1, { a: date(40), p: 3 })], none = () => null, end = h.dates.length - 1;
    const grew = worthOver(mine, h, "grew", none), still = worthOver(mine, h, "same", none);
    ok("cards count from the day they were added", grew[0].worth === 1 && grew[0].paid === 1 && grew[end].worth === 90 && grew[end].paid === 4 && grew[h.dates.indexOf(date(39))].worth === 40);
    ok("or the whole way, if they had a price at the start", still[0].worth === 1 && still[end].worth === 45 && worthOver(mine, h, "same", none, end)[end].worth === 90);
    ok("a card added after the last recorded day is in the last one", worthOver([card(5, 2, { a: "2027-01-01" })], h, "grew", () => 3).map(p => p.worth).join("") === `${"0".repeat(end)}6`);
    ok("recorded days win over working it out", withTotals(grew, h.totals)[0].worth === 12 && withTotals(grew, h.totals)[end].worth === 90);
    const m = movers([card(1, 1), card(1, 2, { c: "good" }), card(4, 1)], h, date(20));
    ok("what moved, by copies, and only with a price back then", m.up.length === 1 && m.up[0].q === 3 && m.up[0].from === 21 && m.up[0].to === 45 && !m.down.length, JSON.stringify(m));
    const was = JSON.stringify([...docs]);
    ok("a day without prices isn't recorded", await recordPrices(u, date(50), async () => new Map()).then(() => false, () => JSON.stringify([...docs]) === was));
    const both = await Promise.all([recordPrices(u, date(51), at(60)), recordPrices(u, date(51), at(60))]);
    ok("asked twice at once, it is recorded once", both.filter(Boolean).length === 1, both.join());
    const r = await fetch(`${SITE}/api/prices/record`, { method: "POST" }), t = await r.text();
    ok("anyone may ask for the day to be recorded, and learns nothing", r.status === 200 && t === '{"recorded":false,"ready":false}', `${r.status} ${t}`);
    ok("but only the owner can start a record", (await fetch(`${SITE}/api/prices/record`, { method: "POST", headers: { Authorization: "Bearer x.y.z" } })).status === 403 && ![...docs.keys()].some(k => k.startsWith("priceOwners/")));
  }

  // --- The want list ---
  {
    const { alertFor, atTarget, byCloseness, cheapest, priced, printsOf } = await import("../src/lib/wants");
    type P = Parameters<typeof cheapest>[1][number]; type W = Parameters<typeof priced>[0];
    const { checkWants } = await import("../src/lib/server/wants");
    const { sendTo, sendToAll } = await import("../src/lib/server/push");
    const { getDoc, listDocs } = await import("../src/lib/server/firestore");
    const print = (id: number, usd: number | null, more: Partial<P> = {}, foil: number | null = null): P => ({ id: uuid(id), name: "Card", oracle_id: uuid(900), set: `s${id}`, set_name: `Set ${id}`, collector_number: "1", rarity: "rare", released_at: "2026-01-01", finishes: [], prices: { usd: usd === null ? null : String(usd), usd_foil: foil === null ? null : String(foil) }, ...more });
    const list = [print(1, 9), print(2, 5, {}, 4), print(3, 0.5, { set_type: "memorabilia" }), print(4, 0.6, { border_color: "gold" }), print(5, 0.7, { lang: "ja" }), print(6, 0.8, { oversized: true }), print(7, null)];
    ok("the cheapest that can be played, in the finish wanted", cheapest({}, list)?.usd === 4 && cheapest({}, list)?.f === "foil" && cheapest({ f: "normal" }, list)?.usd === 5 && cheapest({ f: "foil" }, list)?.id === uuid(2));
    const only = (n: number) => ({ only: { id: uuid(n), s: "", sn: "", cn: "" } });
    ok("or just the printing asked for, whatever it is", cheapest(only(1), list)?.usd === 9 && cheapest(only(3), list)?.usd === 0.5 && cheapest(only(7), list) === undefined && cheapest({ ...only(1), f: "foil" }, list) === undefined);
    const want = (more: Partial<W> = {}): W => ({ id: "w", n: "Card", o: uuid(900), q: 1, a: "2026-01-01", img: uuid(1), target: 5, ...more });
    const days = [6, 5, 4.9, 5.1, 4.8, 5.3, null, 5]; let w = want(); const met: number[] = [];
    days.forEach((usd, i) => { const r = priced(w, [print(1, usd)], `2026-01-0${i + 1}`); w = r.want; if (r.met) met.push(i); });
    ok("says so when a price is met, once, and again only after it was clearly above", met.join() === "1,7", met.join());
    ok("remembers the lowest", w.low?.usd === 4.8 && w.low.on === "2026-01-05");
    ok("no target, no alert", !priced(want({ target: undefined }), [print(1, 1)], "2026-01-01").met && !atTarget(want()));
    ok("words for one and for many", alertFor([{ n: "Sol Ring", usd: 1, target: 1.5, sn: "Commander" }]).title === "Sol Ring is $1.00" && alertFor([1, 2, 3, 4, 5].map(i => ({ n: `C${i}`, usd: i, target: 9, sn: "" }))).body === "C1 $1.00, C2 $2.00, C3 $3.00, and 2 more");
    ok("those at their price first, then the closest", [want({ id: "far", target: 1, now: { usd: 9 } as never }), want({ id: "none", target: undefined }), want({ id: "near", now: { usd: 6 } as never }), want({ id: "there", now: { usd: 5 } as never })].sort(byCloseness).map(x => x.id).join() === "there,near,far,none");
    const asked: string[] = [], many = await printsOf(Array.from({ length: 20 }, (_, i) => uuid(i)), async p => { asked.push(decodeURIComponent(p)); return { data: [print(asked.length, 1)], has_more: asked.length === 1 }; });
    ok("asks for many cards at once, page by page, within Scryfall's limit", asked.length === 3 && many.get(uuid(900))!.length === 3 && asked.every(a => a.split("&q=")[1].length <= 1000));

    // The daily check, for an account of its own
    const u = "wants1", putWant = (id: string, o: number, target: number) => put(`users/${u}/wants/${id}`, { n: { stringValue: `Want ${id}` }, o: { stringValue: uuid(o) }, q: { integerValue: "1" }, a: { stringValue: "2026-01-01" }, img: { stringValue: uuid(1) }, target: { integerValue: String(target) } });
    let price = 10, looked = 0, sent: { title: string; body: string }[] = [], answer = { sent: 1, gone: 0, failed: 0 };
    const get = async () => { looked++; return { data: [print(1, price, { oracle_id: uuid(901) }), print(2, 50, { oracle_id: uuid(902) })], has_more: false }; };
    const send = async (_: string, n: { title: string; body: string }) => { sent.push(n); return answer; }, check = (day: string) => checkWants(u, day, get, send);
    ok("nothing wanted, nothing asked", !(await check("2026-02-01")) && looked === 0);
    putWant("a", 901, 8); putWant("b", 902, 8);
    const read = async (id: string) => (await getDoc<W>(`users/${u}/wants/${id}`))!.data;
    ok("prices each card once a day", await check("2026-02-01") && !(await check("2026-02-01")) && looked === 1 && (await read("a")).now?.usd === 10 && (await read("a")).on === "2026-02-01" && (await read("a")).target === 8 && !sent.length);
    price = 7; answer = { sent: 0, gone: 0, failed: 1 };
    ok("an alert that doesn't get through is an error", await check("2026-02-02").then(() => false, () => true) && sent.length === 1 && sent[0].title === "Want a is $7.00", JSON.stringify(sent));
    answer = { sent: 1, gone: 0, failed: 0 };
    ok("and is sent the next time, without pricing again", !(await check("2026-02-02")) && looked === 2 && sent.length === 2 && !(await check("2026-02-02")) && sent.length === 2);
    ok("not again while it stays there", await check("2026-02-03") && sent.length === 2 && (await read("a")).hit === "2026-02-02");
    const was = JSON.stringify([...docs]);
    ok("when Scryfall doesn't answer, nothing is changed", await checkWants(u, "2026-02-04", async () => { throw new Error("down"); }, send).then(() => false, () => JSON.stringify([...docs]) === was));
    ok("a card taken off meanwhile stays off", await checkWants(u, "2026-02-04", async () => { docs.delete(`users/${u}/wants/b`); return get(); }, send) && !docs.has(`users/${u}/wants/b`) && (await read("a")).on === "2026-02-04");
    price = 20; await check("2026-02-05"); price = 6; sent = [];
    await Promise.all([check("2026-02-06"), check("2026-02-06")].map(p => p.catch(() => {})));
    ok("asked twice at once, prices are saved once", (await read("a")).hit === "2026-02-06" && sent.length >= 1 && sent.every(s => s.title === "Want a is $6.00"), JSON.stringify(sent));

    // Sending: what Google answers decides what happens to the device
    const real = globalThis.fetch, codes: Record<string, number[]> = { good: [200], old: [404], busy: [503, 200], bad: [400] }, calls: { token: string; body: string }[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (!String(url).startsWith("https://fcm.googleapis.com/")) return real(url, init);
      const { message } = JSON.parse(String(init!.body)); calls.push({ token: message.token, body: message.data.body });
      return new Response("{}", { status: codes[message.token].length > 1 ? codes[message.token].shift() : codes[message.token][0] });
    }) as typeof fetch;
    const note = { title: "T", body: "B", url: "/collection/wants", tag: "wants" };
    for (const t of ["good", "old", "bad"]) put(`users/${u}/devices/${t}`, { token: { stringValue: t }, name: { stringValue: t }, at: { stringValue: "x" } });
    const count = await sendToAll(u, note);
    ok("sends to every device, and forgets one that is gone", count.sent === 1 && count.gone === 1 && count.failed === 1 && (await listDocs(`users/${u}/devices`)).map(d => d.id).sort().join() === "bad,good", JSON.stringify(count));
    ok("tries again when Google is busy, not when it refuses", await sendTo("busy", note) === "sent" && calls.filter(c => c.token === "busy").length === 2 && calls.filter(c => c.token === "bad").length === 1);
    globalThis.fetch = real;
    const r = await fetch(`${SITE}/api/alerts/test`, { method: "POST", body: JSON.stringify({ device: "a".repeat(32) }) });
    ok("strangers can't send a test alert", r.status === 403);
    const sw = await fetch(`${SITE}/sw.js`);
    ok("the service worker is served, and not kept", sw.status === 200 && /javascript/.test(sw.headers.get("content-type") ?? "") && /max-age=0/.test(sw.headers.get("cache-control") ?? ""), String(sw.headers.get("cache-control")));
  }

  // --- The local store's shelf ---
  {
    const { copiesOnShelf, hostOf, readTitle } = await import("../src/lib/storeStock");
    const { searchStore, toListing } = await import("../src/lib/server/storeSearch");
    type L = Parameters<typeof copiesOnShelf>[1][number]; type W = import("../src/lib/wants").Want;
    const item = (title: string, ...v: [string, number, boolean?][]): L => ({ title, handle: "h", url: `https://shop.example.com/products/h?x=1`, variants: v.map(([t, usd, available = true]) => ({ title: t, price: { amount: Math.round(usd * 100), currency: "USD" }, availability: { available } })) });
    const best = (want: Parameters<typeof copiesOnShelf>[0], l: L[], domain: string) => { const all = copiesOnShelf(want, l, domain).sort((x, y) => x.usd - y.usd); return all[0] ? { ...all[0], n: all.length } : null; };
    ok("reads a listing's title", JSON.stringify(readTitle("Azusa, Lost but Seeking (Foil Etched) [CMM - 554]")) === JSON.stringify({ name: "Azusa, Lost but Seeking", set: "CMM", number: "554", notes: "Foil Etched" }) && readTitle("Forest (0296) [TLA - 296]")?.name === "Forest" && readTitle("Ragnarok (100)") === null && JSON.stringify(readTitle("Sol Ring [3ED]")) === JSON.stringify({ name: "Sol Ring", set: "3ED", number: "", notes: "" }));
    const shelf = [item("Sol Ring [CMM - 396]", ["Near Mint", 2, false], ["Lightly Played", 1.5]), item("Sol Ring (Surge Foil) [40K - 0249]", ["Near Mint", 1]), item("Sol Ring (Oversized) [XYZ - 1]", ["Near Mint", 0.1]), item("Sol Ring [CMM - 396]", ["Near Mint, Foil", 1.2], ["Near Mint Japanese", 0.2]), item("Sol Ringer [CMM - 397]", ["Near Mint", 0.3]), item("Sol Ring playmat", ["Default Title", 0.5]), item("Sol Ring [LIST - 12]", ["Near Mint Non-Foil", 3]), item("Sol Ring [3ED]", ["", 16])];
    const find = (more: Partial<W>) => best({ n: "Sol Ring", ...more }, shelf, "shop.example.com"), only = (s: string, cn: string) => ({ only: { id: "", s, sn: "", cn } }), not = (s: string, cn: string) => ({ not: [{ id: "", s, sn: "", cn }] });
    ok("finds the cheapest that can be played and is in stock", find({})?.usd === 1 && find({})?.n === 5 && find({})?.u === "https://shop.example.com/products/h?x=1", JSON.stringify(find({})));
    ok("in the finish wanted", find({ f: "normal" })?.t === "CMM #396, Lightly Played" && find({ f: "foil", ...only("cmm", "396") })?.usd === 1.2 && find({ f: "foil", ...only("plst", "CMD-12") }) === null);
    ok("or the printing wanted, however the store writes its number", find(only("40k", "249"))?.usd === 1 && find(only("plst", "CMD-12"))?.usd === 3 && find(only("c21", "263")) === null);
    ok("a printing ruled out stays out, even when the store gives no number", find(not("40k", "249"))?.usd === 1.2 && find(not("3ed", "274"))?.n === 4);
    ok("both faces' names, accents and apostrophes", !!best({ n: "Fire // Ice" }, [item("Fire // Ice [MH2 - 290]", ["Near Mint", 1])], "a.b") && !!best({ n: "Brazen Borrower // Petty Theft" }, [item("Brazen Borrower [ELD - 39]", ["Near Mint", 1])], "a.b") && !!best({ n: "Lim-D\u00fbl's Vault" }, [item("Lim-Dul\u2019s Vault [ALL - 107]", ["Near Mint", 1])], "a.b"));
    ok("a link never leaves the store", ["javascript:alert(1)", "https://evil.com/p"].every(url => best({ n: "X" }, [{ ...item("X [A - 1]", ["", 1]), url }], "a.com")?.u === "https://a.com/products/h"));
    ok("only a site's address is one", hostOf(" https://www.Shop.com/collections/all?x ") === "www.shop.com" && ["localhost", "127.0.0.1", "a.internal", "shop.com:8080", "u@shop.com", "[::1]", "metadata.google.internal", ""].every(a => hostOf(a) === null), ["localhost", "127.0.0.1", "a.internal", "shop.com:8080", "u@shop.com", "[::1]", ""].map(hostOf).join());

    // As the catalog answers: a page at a time, other cards after the right ones
    const real = globalThis.fetch, sent: { url: string; body: { params: { arguments: { catalog: { query: string; filters: { shops: string[] }; pagination: { cursor?: string } } } } } }[] = [];
    const product = (title: string, ...options: string[]) => ({ title, handle: "h", variants: [{ id: "gid://shopify/ProductVariant/77", title, url: "https://shop.example.com/products/h?variant=77&utm_source=shopify", price: { amount: 150, currency: "USD" }, availability: { available: true }, options: options.map(label => ({ name: "x", label })) }] });
    let pages: object[][] = [], status = 200, wrong: object | null = null;
    globalThis.fetch = (async (url: string, o: RequestInit) => { const body = JSON.parse(String(o.body)); sent.push({ url, body }); const at = Number(body.params.arguments.catalog.pagination.cursor ?? 0); return new Response(JSON.stringify({ result: { structuredContent: { products: wrong ? undefined : pages[at], messages: wrong ? [wrong] : [], pagination: { has_next_page: at + 1 < pages.length, cursor: String(at + 1) } } } }), { status }); }) as typeof fetch;
    pages = [[product("Sol Ring [CMM - 1]", "Near Mint", "English", "Normal"), product("Sol Ring [CMM - 2]", "Lightly Played", "Foil")], [product("Sol Ring [CMM - 3]"), product("Flickering Hound [FRA - 7]")], [product("Sol Ring [CMM - 4]")]];
    const got = await searchStore("shop.example.com", "Sol Ring");
    ok("asks the catalog about one store, and stops where the card stops", sent.length === 2 && sent.every(x => x.url === "https://catalog.shopify.com/api/ucp/mcp" && x.body.params.arguments.catalog.filters.shops.join() === "shop.example.com") && got.map(l => l.title.slice(-2, -1)).join("") === "123", JSON.stringify(got.map(l => l.title)));
    const c = copiesOnShelf({ n: "Sol Ring" }, got, "shop.example.com");
    ok("reads condition, finish, price and the number for the cart", c[0].t === "CMM #1, Near Mint" && c[0].c === "NM" && !c[0].foil && c[1].c === "LP" && c[1].foil && c[0].usd === 1.5 && c[0].v === "77" && c[0].u.endsWith("utm_source=shopify") && toListing({ title: "X" }).variants!.length === 0, JSON.stringify(c));
    const asked = sent.length; pages = [[]]; await searchStore("shop.example.com", "Fire // Ice");
    ok("a card it doesn't have is one question", sent.length === asked + 1 && sent.at(-1)!.body.params.arguments.catalog.query === "Fire Ice");
    const no = () => searchStore("shop.example.com", "Sol Ring").then(() => "", (e: Error) => e.message);
    wrong = { type: "error", content: "No such store" }; const said = await no(); wrong = null; status = 429;
    ok("a refusal is one, and it stops there", said.includes("No such store") && (await no()).includes("429") && sent.length === asked + 3);
    globalThis.fetch = real;
    const r = await Promise.all([fetch(`${SITE}/api/store-search`, { method: "POST", body: JSON.stringify({ names: ["Sol Ring"] }) }), fetch(`${SITE}/api/card-kingdom/stock`, { method: "POST", body: JSON.stringify({ ids: [uuid(1)] }) })]);
    ok("strangers can't search it, or ask for Card Kingdom's stock", r.every(x => x.status === 403));
    const profile = await (await fetch(`${SITE}/ucp-agent.json`)).json();
    ok("what the site can do is published: search, nothing else", JSON.stringify(profile.ucp.payment_handlers) === "{}" && Object.keys(profile.ucp.capabilities).every(k => k.includes(".catalog.")));
  }

  // --- Backups ---
  {
    const { compare, toKeep } = await import("../src/lib/backups");
    const { backUp, backups, compareBackup, putBack } = await import("../src/lib/server/backups");
    const u = "back1", dir = `users/${u}/backups`, on = (d: string, t = "14:37:00") => new Date(`2026-03-${d}T${t}Z`);
    const own = (ops: CollectionOp[]) => changeCollection(u, { request: `backups-${++made}`, ops }), read = async () => new Map((await readCollection(u)).map(b => [b.id, b]));
    const shape = async () => JSON.stringify([...(await read()).values()].map(b => [b.id, b.binder, b.kind, b.cards]).sort());
    ok("nothing to back up in an empty collection", !(await backUp(u, "day", on("01"))) && !(await backups(u)).length);
    await own([{ op: "create", id: "a", name: "Alpha" }, { op: "create", id: "b", name: "Beta", kind: "deck" }, { op: "create", id: "w", name: "Wants", kind: "list" }, { op: "add", to: "a", cards: [card(1, 3), card(2, 1)] }, { op: "add", to: "b", cards: [card(3, 1, { f: "foil", p: 2 })] }, { op: "add", to: "w", cards: [card(4, 9)] }]);
    const first = await shape();
    ok("one a day, counting only owned cards", await backUp(u, "day", on("02")) && !(await backUp(u, "day", on("02", "20:37:00"))) && (await backups(u))[0].cards === 5 && (await backups(u))[0].id === "2026-03-02");
    ok("and only when something changed", !(await backUp(u, "day", on("03"))) && !(await backUp(u, "asked", on("03"))));
    const was = (await read()).get("a")!;
    await own([{ op: "remove", picks: [{ from: "a", key: rowKey(was.cards[0]), q: 2 }] }, { op: "add", to: "a", cards: [card(7, 1)] }, { op: "delete", id: "b", moveTo: null }, { op: "create", id: "n", name: "New" }, { op: "add", to: "n", cards: [card(8, 2)] }]);
    const second = await shape();
    const d = await compareBackup(u, "2026-03-02"), of = (id: string) => { const x = d.find(x => x.id === id); return x && `${x.then}/${x.now}/${x.back}/${x.away}`; };
    ok("says what is different, binder by binder", of("a") === "4/3/2/1" && of("b") === "1/null/1/0" && of("n") === "null/2/0/2" && !of("w") && d.length === 3, JSON.stringify(d));
    await putBack(u, "2026-03-02", "b", on("04"));
    ok("one binder can be put back, leaving the others", (await read()).get("b")?.cards[0].f === "foil" && (await read()).has("n") && (await read()).get("a")!.cards.length === 3);
    await putBack(u, "2026-03-02", undefined, on("04", "15:00:00"));
    ok("or all of it, exactly", await shape() === first);
    const list = await backups(u), before = list.filter(b => b.why === "before");
    ok("what was there is backed up first, so going back can be taken back", before.length === 2 && list[0].id === "2026-03-04-150000");
    await putBack(u, "2026-03-04-143700", undefined, on("05"));
    ok("all the way", await shape() === second);
    ok("nothing to put back, nothing done", await putBack(u, "2026-03-04-143700", undefined, on("05")).then(() => "", e => (e as Error).message) === "Nothing is different from that backup." && await putBack(u, "../../x").then(() => "", e => (e as Error).message) === "That backup isn't kept anymore.");
    await own([{ op: "rename", id: "n", name: "Beta" }]);
    ok("two binders never get the same name", /called "Beta"/.test(await putBack(u, "2026-03-02", "b", on("06")).then(() => "", e => (e as Error).message)));
    const part = docs.get(`${dir}/2026-03-02/parts/0`)!; docs.delete(`${dir}/2026-03-02/parts/0`);
    const now = await shape();
    ok("a damaged one is refused, and nothing is changed", /damaged/.test(await putBack(u, "2026-03-02", undefined, on("06")).then(() => "", e => (e as Error).message)) && await shape() === now);
    put(`${dir}/2026-03-02/parts/0`, part.fields);
    // Random text, which gzip can't shrink
    const noise = () => Buffer.from(crypto.getRandomValues(new Uint8Array(110))).toString("base64");
    for (let k = 1; k <= 4; k++) await own([{ op: "create", id: `big${k}`, name: `Big ${k}` }, { op: "add", to: `big${k}`, cards: Array.from({ length: 2000 }, (_, i) => card(k * 10_000 + i, 1, { n: noise(), id: crypto.randomUUID() })) }]);
    const big = await shape(); await backUp(u, "day", on("07")); await own([{ op: "delete", id: "big1", moveTo: null }]);
    await putBack(u, "2026-03-07", undefined, on("08"));
    ok("a big collection takes several parts", docs.has(`${dir}/2026-03-07/parts/1`) && await shape() === big, String([...docs.keys()].filter(k => k.startsWith(`${dir}/2026-03-07/`)).length));
    await own([{ op: "delete", id: "big2", moveTo: null }]); await backUp(u, "day", new Date("2026-07-01T14:37:00Z"));
    ok("old ones go, with their parts", (await backups(u)).map(b => b.id).join() === "2026-07-01,2026-03-08-143700" && [...docs.keys()].filter(k => k.startsWith(`${dir}/`)).every(k => /2026-07-01|2026-03-08/.test(k)), (await backups(u)).map(b => b.id).join());
    const days = Array.from({ length: 800 }, (_, i) => new Date(Date.parse("2026-12-27") - i * 86_400_000).toISOString().slice(0, 10)), kept = [...toKeep(days, "2026-12-27")].sort().reverse();
    ok("two weeks of days, two months of weeks, two years of months", days.slice(0, 14).every(x => kept.includes(x)) && kept.length >= 14 + 6 + 21 && kept.length <= 14 + 8 + 25 && kept.at(-1)! < "2025-01-31" && toKeep(["2020-01-01"], "2026-12-27").size === 1, `${kept.length} ${kept.at(-1)}`);
    ok("a renamed binder is a difference", compare([{ id: "a", binder: "A", kind: "binder", cards: [] }], [{ id: "a", binder: "B", kind: "binder", cards: [] }])[0].renamed === "B");
    const asked = await Promise.all([fetch(`${SITE}/api/collection/backups`), fetch(`${SITE}/api/collection/backups?id=2026-03-08`), fetch(`${SITE}/api/collection/backups`, { method: "POST", body: "{}" })]);
    ok("strangers can't see or restore backups", asked.every(r => r.status === 403));
  }

  // --- The game log ---
  {
    const { byDeck, byPlayer, newestFirst, podsOf, problemWith, tidy } = await import("../src/lib/games");
    const decks = [{ id: "a", name: "Aang", pods: ["Final", "Kitchen"] }, { id: "b", name: "Bolas now", pods: ["Kitchen"] }, { id: "c", name: "Cloud", pods: ["Final"] }];
    const game = (id: string, winner: number | null, ...players: [string, string?, string?][]) => ({ id, on: `2026-12-0${id}`, at: `2026-12-0${id}T20:00:00Z`, winner, players: players.map(([name, deckId, deck]) => ({ name, deck: deck ?? "", ...(deckId ? { deckId } : {}) })) });
    const games = newestFirst([game("1", 0, ["sam ", "a"], ["Kim", "b", "Bolas"], ["Lee", "", "Goblins"], ["Pat"]), game("2", 1, ["Sam", "a"], ["Kim", "b"]), game("3", null, ["Sam", "", "aang"], ["Lee", "", "goblins"])]);
    const p = byPlayer(games), d = byDeck(games, decks), of = (l: typeof p, label: string) => { const t = l.find(x => x.label === label); return t && `${t.wins}/${t.games}/${t.even}`; };
    ok("a player's record, however the name was typed", of(p, "Sam") === "1/3/1.25" && of(p, "Kim") === "1/2/0.75" && of(p, "Pat") === "0/1/0.25", JSON.stringify(p));
    ok("a deck's record, under its name now", of(d, "Aang") === "1/3/1.25" && of(d, "Bolas now") === "1/2/0.75" && of(d, "goblins") === "0/2/0.75" && d.length === 3, JSON.stringify(d));
    ok("a pod's games are those with only its decks", podsOf(games[2], decks).join() === "Kitchen" && podsOf(games[0], decks).length === 0 && podsOf(game("4", 0, ["x", "a"], ["y", "b"], ["z", "c"]), decks).length === 0);
    const t = tidy({ players: [{ name: "", deck: "" }, { name: " Sam ", deck: "" }, { name: "", deck: "" }, { name: "Kim", deck: "x" }], winner: 3, first: 1 });
    ok("empty rows go, and the winner stays the winner", t.players.map(x => x.name).join() === "Sam,Kim" && t.winner === 1 && t.first === 0 && tidy({ ...t, winner: -1 }).winner === -1);
    const fine = { on: "2026-12-01", players: [{ name: "Sam", deck: "" }, { name: "Kim", deck: "" }], winner: 0 as number | null };
    ok("says what is missing", problemWith(fine) === null && problemWith({ ...fine, winner: null }) === null && !!problemWith({ ...fine, winner: -1 }) && !!problemWith({ ...fine, players: fine.players.slice(1) }) && !!problemWith({ ...fine, players: [fine.players[0], { name: "sam", deck: "" }] }) && !!problemWith({ ...fine, on: "" }));
  }

  // --- Only the owner ---
  for (const [what, init] of Object.entries({ "read": {}, "read with a made-up token": { headers: { Authorization: "Bearer x.y.z" } }, "change": { method: "POST", body: "{}" } })) {
    const r = await fetch(`${SITE}/api/collection`, init), t = await r.text();
    ok(`strangers can't ${what}`, r.status === 403 && !t.includes("Rares") && r.headers.get("cache-control") === "private, no-store", t);
  }

  // --- Reading what the old import left ---
  let now = await all();
  ok("reads old binders", now.size === 2 && now.get("rares")!.rev === 0 && now.get("rares")!.importedAt === "2026-11-27T21:28:00Z" && untouched([...now.values()]));

  // --- Moving ---
  const one = rowKey(card(1, 0, { p: 2 })), foil = rowKey(card(2, 0, { f: "foil" }));
  const part = await change([{ op: "create", id: "trade", name: " Trade " }, { op: "move", picks: [{ from: "rares", key: one, q: 1 }, { from: "rares", key: foil, q: 2 }], to: "trade" }]);
  now = await all();
  ok("moves part of a stack", countOf(now.get("rares")!.cards) === 3 && countOf(now.get("trade")!.cards) === 3 && now.get("trade")!.binder === "Trade");
  ok("identical rows are one stack", now.get("trade")!.cards.length === 2 && now.get("trade")!.cards.find(c => c.f)?.q === 2);
  ok("answers with only what changed", part.changed.map(b => b.id).sort().join() === "rares,trade" && part.deleted.length === 0 && JSON.stringify(part.changed.find(b => b.id === "trade")) === JSON.stringify(now.get("trade")));
  const doc = docs.get(`${at}/trade`)!.fields as Record<string, { integerValue?: string }>;
  ok("counts are kept", doc.count.integerValue === "3" && doc.rows.integerValue === "2" && doc.paid.integerValue === "2");
  ok("knows it was changed here", !untouched([...now.values()]));
  ok("moving within a binder changes nothing", (await change([{ op: "move", picks: [{ from: "trade", key: one, q: 1 }], to: "trade" }]), countOf((await all()).get("trade")!.cards)) === 3);

  // --- Refusals leave everything alone ---
  const pick = { from: "rares", key: one, q: 1 };
  for (const [what, ops] of Object.entries({
    "more than there are": [{ op: "move", picks: [{ ...pick, q: 9 }], to: "trade" }],
    "the same copies twice": [{ op: "remove", picks: [{ ...pick, q: 2 }, { ...pick, q: 2 }] }],
    "a card that isn't there": [{ op: "remove", picks: [{ ...pick, key: "nope" }] }],
    "a binder that isn't there": [{ op: "move", picks: [pick], to: "nope" }],
    "a second step that fails": [{ op: "remove", picks: [pick] }, { op: "move", picks: [pick], to: "nope" }],
    "a name in use": [{ op: "create", id: "x", name: "trade" }],
    "renaming to a name in use": [{ op: "rename", id: "rares", name: "TRADE" }],
    "an ID in use": [{ op: "create", id: "trade", name: "Other" }],
    "an empty name": [{ op: "create", id: "x", name: "  " }],
    "moving its cards into itself": [{ op: "delete", id: "trade", moveTo: "trade" }],
    "a path as an ID": [{ op: "create", id: "../decks", name: "x" }],
    "no copies": [{ op: "remove", picks: [{ ...pick, q: 0 }] }],
    "half a card": [{ op: "add", to: "trade", cards: [card(1, 0.5)] }],
    "a made-up field": [{ op: "add", to: "trade", cards: [{ ...card(1, 1), evil: 1 }] }],
    "an unknown change": [{ op: "drop" }],
    "nothing": [],
  })) { const why = await refused(ops); ok(`refuses ${what}`, why && !/it changed|undefined|database/.test(why), why); }

  // --- The same request twice, and many at once ---
  const add: CollectionOp[] = [{ op: "add", to: "rares", cards: [card(5, 1)] }];
  await change(add, "sent-twice");
  const again = await change(add, "sent-twice");
  ok("a request sent twice is done once", (await all()).get("rares")!.cards.find(c => c.id === uuid(5))?.q === 1 && again.changed[0]?.id === "rares");
  const n = await total();
  await Promise.all(Array.from({ length: 6 }, (_, i) => change([{ op: "add", to: "rares", cards: [card(5, 1)] }], `at-once-${i}`)));
  ok("changes at the same moment all count", await total() === n + 6, String(await total()));

  // --- Editing and removing ---
  const five = rowKey(card(5, 0));
  await change([{ op: "edit", pick: { from: "rares", key: five, q: 2 }, card: card(5, 2, { f: "foil", p: 3.5, c: "good" }) }]);
  const rares = (await all()).get("rares")!;
  ok("changes some copies of a stack", rares.cards.find(c => rowKey(c) === five)?.q === 5 && rares.cards.find(c => c.id === uuid(5) && c.f)?.p === 3.5);
  await change([{ op: "remove", picks: [{ from: "rares", key: five, q: 5 }] }]);
  ok("removes a stack", !(await all()).get("rares")!.cards.some(c => rowKey(c) === five));

  // --- Undo ---
  /** What the page sends to undo a change */
  const undo = (before: Map<string, CollectionBinder>, r: { changed: CollectionBinder[]; deleted: string[] }): CollectionOp[] => {
    const was = (id: string) => { const b = before.get(id); return b ? { id, binder: b.binder, kind: b.kind, cards: b.cards } : null; };
    return [{ op: "restore", binders: [...r.changed.map(b => ({ id: b.id, rev: b.rev, was: was(b.id) })), ...r.deleted.map(id => ({ id, rev: null, was: was(id) }))] }];
  };
  const cardsOnly = (m: Map<string, CollectionBinder>) => JSON.stringify([...m.values()].map(b => [b.id, b.binder, b.kind, b.cards.map(c => Object.entries(c).sort())]).sort());
  for (const [what, ops] of Object.entries<CollectionOp[]>({
    "a delete that moved cards": [{ op: "delete", id: "trade", moveTo: "rares" }],
    "a delete with its cards": [{ op: "delete", id: "trade", moveTo: null }],
    "a new binder": [{ op: "create", id: "new", name: "New" }],
    "a move": [{ op: "move", picks: [{ from: "trade", key: foil, q: 1 }], to: "rares" }],
    "a rename": [{ op: "rename", id: "rares", name: "Good stuff" }],
  })) {
    const before = await all(), r = await change(ops), after = await all();
    ok(`${what} happens`, cardsOnly(after) !== cardsOnly(before));
    const back = undo(before, r);
    await change(back, `undo-${what.replaceAll(" ", "-")}`);
    ok(`undoes ${what}`, cardsOnly(await all()) === cardsOnly(before), `${cardsOnly(await all())}\n${cardsOnly(before)}`);
    await change(back, `undo-${what.replaceAll(" ", "-")}`).catch(() => {});
    ok(`undoing ${what} twice is harmless`, cardsOnly(await all()) === cardsOnly(before));
  }
  const before = await all(), r = await change([{ op: "add", to: "rares", cards: [card(7, 1)] }]);
  await change([{ op: "add", to: "rares", cards: [card(8, 1)] }]);
  ok("won't undo over a later change", /can't be undone/.test(await refused(undo(before, r))));
  await change([{ op: "delete", id: "trade", moveTo: null }], "gone-twice");
  ok("deleting twice is harmless", (await change([{ op: "delete", id: "trade", moveTo: null }], "gone-twice")).deleted.join() === "trade");

  // --- Bringing in a ManaBox file ---
  const row = (binder: string, c: CollectionCard) => ({ "Binder Name": binder, "Binder Type": "binder", ...toManaBoxRows([{ id: "", binder, kind: "binder", cards: [c] }])[0] }) as unknown as Record<string, string>;
  const asText = (rows: Record<string, unknown>[]) => rows.map(x => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, String(v)])));
  now = await all();
  const mine = [...now.values()], copy = binderFromManaBox(asText(toManaBoxRows(mine)));
  const flat = (list: { binder: string; cards: CollectionCard[] }[]) => JSON.stringify(list.map(b => [b.binder, b.cards.map(c => rowKey(c) + c.q + c.n + c.cn + c.r + c.sn).sort()]).sort());
  ok("export and import come out the same", flat(copy) === flat(mine));
  ok("nothing is new in its own export", newInFile(mine, copy).length === 0);
  const moved = [...applyOps(mine, [{ op: "create", id: "m", name: "Moved" }, { op: "move", picks: now.get("rares")!.cards.map(c => ({ from: "rares", key: rowKey(c), q: c.q })), to: "m" }]).values()];
  ok("cards moved since don't count as new", newInFile(moved, copy).length === 0);
  const more = binderFromManaBox([...asText(toManaBoxRows(mine)), row("Rares", card(1, 2, { p: 9, a: "2026-12-20" })), row("Fresh", card(20, 1))]);
  const fresh = newInFile(moved, more);
  ok("finds only the new copies", countOf(fresh.flatMap(b => b.cards)) === 3 && fresh.find(b => b.binder === "Rares")?.cards[0].p === 9, JSON.stringify(fresh));
  const n2 = await total();
  await change(addFileOps(mine, fresh));
  now = await all();
  ok("adds them, making the missing binder", await total() === n2 + 3 && now.get("fresh")?.cards.length === 1);
  const preImport = await all(), swap = await change([{ op: "replaceAll", binders: [{ id: "rares", binder: "Rares", kind: "binder", cards: [card(1, 1)] }] }]);
  now = await all();
  ok("matching a file replaces everything", now.size === 1 && await total() === 1 && untouched([...now.values()]) && !!now.get("rares")!.importedAt);
  await change(undo(preImport, swap));
  ok("and can be undone", cardsOnly(await all()) === cardsOnly(preImport) && untouched([...(await all()).values()]));

  // --- Size ---
  const many = Array.from({ length: 3000 }, (_, i) => card(1000 + i, 1));
  await change([{ op: "create", id: "bulk", name: "Bulk" }, { op: "add", to: "bulk", cards: many }]);
  ok("a big binder is fine", countOf((await all()).get("bulk")!.cards) === 3000);
  ok("a binder too big to save is refused", /too full/.test(await refused([{ op: "add", to: "bulk", cards: Array.from({ length: 6000 }, (_, i) => card(9000 + i, 1)) }])));
  ok("new binder IDs", newBinderId("Rares!", ["rares", "rares-2"]) === "rares-3" && newBinderId("カード", []) === "unnamed");

  // --- Lists, languages, and changing many cards at once ---
  docs.clear();
  await change([{ op: "create", id: "own", name: "Own" }, { op: "create", id: "want", name: "Want", kind: "list" }, { op: "add", to: "own", cards: [card(1, 3), card(2, 1, { f: "foil", c: "played" })] }, { op: "add", to: "want", cards: [card(9, 1)] }]);
  now = await all();
  ok("a list is kept as one", now.get("want")!.kind === "list" && now.get("own")!.kind === "binder");
  const [c1, c2] = [rowKey(card(1, 0)), rowKey(card(2, 0, { f: "foil", c: "played" }))];
  await change([{ op: "change", picks: [{ from: "own", key: c1, q: 2 }, { from: "own", key: c2, q: 1 }], set: { l: "ja", c: null, signed: true, p: 1.5 } }]);
  const own = (await all()).get("own")!.cards;
  ok("changes some copies of a stack and leaves the rest", own.length === 3 && countOf(own) === 4 && own.find(c => c.id === uuid(1) && !c.l)?.q === 1 && own.find(c => c.id === uuid(1) && c.l === "ja" && c.signed && c.p === 1.5)?.q === 2);
  ok("null puts a thing back to normal, and the rest is left alone", own.some(c => c.id === uuid(2) && c.f === "foil" && !("c" in c) && c.l === "ja"));
  await change([{ op: "change", picks: own.filter(c => c.l).map(c => ({ from: "own", key: rowKey(c), q: c.q })), set: { l: null, signed: false, p: null } }]);
  ok("copies that end up alike become one stack", (await all()).get("own")!.cards.filter(c => c.id === uuid(1)).length === 1);
  ok("refuses to change more than there are", (await refused([{ op: "change", picks: [{ from: "own", key: c1, q: 9 }], set: { l: "ja" } }])).includes("only 3 left"));
  ok("refuses made-up fields", (await refused([{ op: "change", picks: [{ from: "own", key: c1, q: 1 }], set: { id: uuid(5) } }])).startsWith("That change wasn't understood"));
  const csv = toManaBoxRows([{ id: "x", binder: "X", kind: "binder", cards: [card(1, 1, { l: "ja" }), card(2, 1)] }]).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v)])));
  ok("language survives export and import", csv[0].Language === "ja" && binderFromManaBox(csv)[0].cards[0].l === "ja" && !("l" in binderFromManaBox(csv)[0].cards[1]));
  ok("a wanted card isn't an owned one", countOf(newInFile([{ kind: "list", cards: [card(9, 1)] }], [{ id: "b", binder: "B", kind: "binder", cards: [card(9, 1)] }]).flatMap(b => b.cards)) === 1);

  // --- Box results ---
  {
    const R = await import("../src/lib/boxResults");
    const pull = (n: number, q: number, more = {}) => ({ id: uuid(n), n: `Card ${n}`, s: "fdn", cn: String(n), r: "R", q, ...more });
    const today: Record<string, number | null> = { [uuid(1)]: 10, [uuid(2)]: 0.4, [uuid(3)]: null, [uuid(4)]: null };
    const now = (c: { id: string }) => today[c.id] ?? null;
    const first = { cards: [pull(1, 1, { each: 12 }), pull(2, 3, { each: 1.5 }), pull(3, 1, { each: 2 }), pull(4, 1)] }, second = { cards: [pull(1, 1), pull(1, 1, { f: "foil" as const })] };
    const w = R.worthOf([first, second], now);
    ok("only cards worth a dollar count, and the last price stands in for none", w.worth === 32 && Math.abs(w.all - 33.2) < 1e-9 && w.cards === 8 && w.unpriced === 1);
    ok("what they were worth when recorded", w.then === 12 + 4.5 + 2 + 20);
    ok("best pulls: copies together, foils apart, dearest first", w.best.length === 3 && w.best[0].q === 2 && w.best[2].n === "Card 3");
    const box = { total: 30, cost: 120, market: 150 };
    ok("packs cost their share of the box, or what was typed", R.costOf([{ packs: 3 }, { packs: 6, paid: 20 }], box).cost === 32 && R.costOf([{ packs: 3, paid: 0 }], box).cost === 0);
    const sealed = R.costOf([{ packs: 3 }], { total: 30, market: 150 });
    ok("without a price paid, today's sealed price, and it says so", sealed.cost === 15 && sealed.sealed && !R.costOf([{ packs: 3 }], box).sealed && !R.costOf([{ packs: 3, paid: 5 }], { total: 30, market: 150 }).sealed && R.costOf([{ packs: 3 }], { total: 30 }).cost === null);
    ok("never takes off more packs than the box has", R.takeOff(3, 30) === 3 && R.takeOff(5, 2) === 2 && R.takeOff(5, 2, 3) === 5 && R.takeOff(9, 2, 3) === 5 && R.takeOff(1, 0) === 0);
    const filled = { packs: 3, on: "2026-12-26", cards: 40 };
    ok("asks for what is missing", R.openingProblem(filled, "2026-12-26") === null && !!R.openingProblem({ ...filled, packs: 0 }, "2026-12-26") && !!R.openingProblem({ ...filled, on: "2026-12-27" }, "2026-12-26") && !!R.openingProblem({ ...filled, cards: 0 }, "2026-12-26"));
    ok("notices more cards than the packs hold", R.tooMany(60, 3, 14) && !R.tooMany(42, 3, 14) && !R.tooMany(10, 3, 14) && !R.tooMany(60, 3, undefined));
    const opening = { id: "o", boxId: "b", on: "2026-12-26", at: "2026-12-26T12:00:00Z", packs: 3, took: 3, paid: undefined, cards: [R.pullOf(card(1, 2, { f: "foil", p: 9 }), 4.5), R.pullOf(card(2, 1), null)] }, back = R.fromDoc("o", R.toDoc(opening));
    ok("comes back as it was saved, without empty fields", back.cards.length === 2 && back.cards[0].each === 4.5 && back.cards[0].f === "foil" && !("p" in back.cards[0]) && !("paid" in back) && back.took === 3 && !("id" in R.toDoc(opening)));
    const shelf = [{ id: "a", binder: "A", kind: "binder", rev: 0, cards: [card(1, 2), card(2, 1, { a: "2026-02-01" }), card(3, 1, { s: "spg" }), card(4, 1, { s: "spg", a: "2026-05-05" }), card(6, 1, { proxy: true })] }, { id: "w", binder: "W", kind: "list", rev: 0, cards: [card(5, 9)] }, { id: "d", binder: "D", kind: "deck", rev: 0, cards: [card(7, 60)] }];
    const days = R.daysOf(shelf, "fdn", ["spg"]);
    ok("groups cards by day and binder, with bonus cards, without lists or proxies", days.length === 3 && days[0].on === "2026-02-01" && days.find(d => d.key === "a|2026-01-02")!.count === 3 && days.some(d => d.key === "d|2026-01-02"));
    ok("tells how many rares a day has", R.daysOf([{ ...shelf[0], cards: [card(1, 2), card(2, 1, { r: "M" }), card(3, 5, { r: "C" })] }], "fdn")[0].rares === 3);
    ok("new cards go where the set already is, not to a deck", R.homeOf(shelf, "fdn") === "a" && R.homeOf(shelf, "tla") === undefined);
  }

  // --- Deck checks ---
  {
    const { canLead, canPair, checkDeck, factsFor, ownLimit, sizeOff } = await import("../src/lib/deckCheck");
    type Fact = import("../src/lib/deckCheck").FactCard;
    const legal = { commander: "legal", modern: "legal", brawl: "legal", standardbrawl: "legal" };
    const fact = (n: number, more: Partial<Fact> = {}): Fact => ({ id: uuid(n), name: `Card ${n}`, type_line: "Creature — Elf", oracle_text: "", color_identity: ["G"], legalities: legal, released_at: "2020-01-01", ...more });
    const lead = fact(1, { type_line: "Legendary Creature — Elf", color_identity: ["B", "G"] }), land = fact(2, { type_line: "Basic Land — Forest" });
    const run = (facts: Fact[], list: [n: number, qty: number, board?: string][], format = "Commander") => checkDeck({ id: "d", name: "D", format, thumbnail: "", colors: [], cards: list.map(([n, qty, board = "main"]) => ({ qty, name: facts.find(f => f.id === uuid(n))?.name ?? `Card ${n}`, board: board as "main", type: "", cmc: 0, printing: uuid(n) })) }, new Map(facts.map(f => [f.id, f])), "2026-12-26");
    const titles = (r: ReturnType<typeof run>) => r.problems.map(p => p.title).join("|");
    const good = run([lead, land, fact(3)], [[1, 1, "commander"], [2, 98], [3, 1]]);
    ok("a good deck is ready to play", !good.problems.length && good.fine.join() === "100 cards,all legal in Commander,all in your commander's colors,no extra copies");
    ok("counts the cards, commander included", titles(run([lead, land], [[1, 1, "commander"], [2, 98]])) === "1 card short" && titles(run([lead, land], [[1, 1, "commander"], [2, 101]])) === "2 cards too many");
    ok("other formats only have a least", titles(run([land], [[2, 75]], "Modern")) === "" && titles(run([land], [[2, 59]], "Modern")) === "1 card short" && titles(run([land], [[2, 60], [2, 16, "sideboard"]], "Modern")) === "1 card too many in the sideboard" && sizeOff({ format: "Other", cards: [] }) === 0);
    const with3 = (more: Partial<Fact>, qty = 1) => run([lead, land, fact(3, more)], [[1, 1, "commander"], [2, 99 - qty], [3, qty]]);
    ok("banned, not legal and not out yet are told apart", titles(with3({ legalities: { commander: "banned" } })) === "Banned in Commander" && titles(with3({ legalities: { commander: "not_legal" } })) === "Not legal in Commander" && titles(with3({ legalities: { commander: "not_legal" }, released_at: "2027-02-05" })) === "Not out yet" && !titles(with3({ name: "Griselbrand", legalities: { commander: "banned" } })));
    ok("a gold-bordered copy is a note, not a ban", (r => !r.problems.length && r.notes.length === 1)(with3({ border_color: "gold", legalities: { commander: "not_legal" } })));
    const blue = with3({ color_identity: ["U", "G"] });
    ok("names cards outside the commander's colors", titles(blue) === "Outside your commander's colors" && blue.problems[0].cards[0].note === "blue" && blue.problems[0].detail.includes("black and green") && !titles(with3({ color_identity: [] })));
    ok("one of each, unless the card says otherwise", titles(with3({}, 2)) === "Too many copies" && !titles(with3({ oracle_text: "A deck can have any number of cards named Card 3." }, 30)) && !titles(with3({ oracle_text: "A deck can have up to nine cards named Card 3." }, 9)) && titles(with3({ oracle_text: "A deck can have up to nine cards named Card 3." }, 10)) === "Too many copies" && ownLimit(land) === Infinity);
    ok("four of each elsewhere, sideboard included", titles(run([land, fact(3)], [[2, 57], [3, 3], [3, 2, "sideboard"]], "Modern")) === "Too many copies" && !titles(run([land, fact(3)], [[2, 57], [3, 3], [3, 1, "sideboard"]], "Modern")));
    ok("a deck needs a commander that can be one", titles(run([land], [[2, 100]])) === "No commander" && titles(run([fact(1), land], [[1, 1, "commander"], [2, 99]])) === "Can't be a commander");
    ok("who can be a commander", canLead(fact(5, { type_line: "Legendary Planeswalker — Jace", oracle_text: "Jace can be your commander." })) && !canLead(fact(5, { type_line: "Legendary Planeswalker — Jace" })) && canLead(fact(5, { type_line: "Legendary Planeswalker — Jace" }), "Brawl") && canLead(fact(5, { type_line: "Legendary Artifact — Vehicle", power: "4" })) && !canLead(fact(5, { type_line: "Legendary Artifact" })));
    const p = (oracle_text: string, name = "X", type_line = "Legendary Creature — Human") => fact(6, { oracle_text, name, type_line });
    ok("who can be commanders together", canPair(p("Partner (You can have two commanders if both have partner.)"), p("Flying\nPartner")) && !canPair(p("Partner"), p("Flying")) && canPair(p("Partner—Survivors (x)"), p("Partner—Survivors")) && !canPair(p("Partner—Survivors"), p("Partner")) && canPair(p("Partner with Y (x)", "X"), p("Partner with X", "Y")) && !canPair(p("Partner with Y", "X"), p("Partner with Q", "Z")) && canPair(p("Friends forever (x)"), p("Partner—Friends forever (x)"))
      && canPair(p("Choose a Background (x)"), p("", "B", "Legendary Enchantment — Background")) && canPair(p("Doctor's companion (x)"), p("", "D", "Legendary Creature — Time Lord Doctor")));
    const token = { id: uuid(9), component: "token", name: "Elf", type_line: "Token Creature — Elf" }, elf = fact(9, { name: "Elf", oracle_id: "elf", type_line: "Token Creature — Elf", power: "1", toughness: "1", colors: ["G"] });
    const makers = [lead, land, fact(3, { all_parts: [token, { id: uuid(3), component: "combo_piece", name: "Card 3", type_line: "Card" }], oracle_text: "Put a +1/+1 counter on it. Roll a d20." }), fact(4, { all_parts: [{ ...token, id: uuid(10) }, { id: uuid(11), component: "combo_piece", name: "Foretell", type_line: "Card" }, { id: uuid(12), component: "combo_piece", name: "Other", type_line: "Creature" }] })];
    const asked: string[][] = [], facts = await factsFor([3, 4].map(n => ({ qty: 1, name: `Card ${n}`, board: "main" as const, type: "", cmc: 0, printing: uuid(n) })), async ids => { asked.push(ids); return new Map([...makers, elf, { ...elf, id: uuid(10) }].filter(f => ids.includes(f.id)).map(f => [f.id, f])); });
    ok("looks up the tokens, and nothing else that is linked", asked.length === 2 && asked[1].join() === `${uuid(9)},${uuid(10)}`);
    const t = run([...makers, elf, { ...elf, id: uuid(10) }], [[1, 1, "commander"], [2, 97], [3, 1], [4, 1]]);
    ok("one token with two printings is listed once, with its makers", t.tokens.length === 1 && t.tokens[0].about === "1/1 green" && t.tokens[0].from.join() === "Card 3,Card 4" && facts.size === 4);
    ok("counters and dice", t.extras.map(e => e.name).sort().join() === "+1/+1 counters,a d20");
    ok("cards that couldn't be looked up are owned up to", (r => !r.fine.includes("all legal in Commander") && r.notes[0].startsWith("1 card couldn't"))(run([lead, land], [[1, 1, "commander"], [2, 98], [3, 1]])));
  }

  // --- Owned cards that jump ---
  {
    const { jumpAlert, jumps } = await import("../src/lib/jumps"), { checkJumps } = await import("../src/lib/server/jumps"), { recordPrices } = await import("../src/lib/server/priceHistory"), { commit } = await import("../src/lib/server/firestore");
    const { priceKey } = await import("../src/lib/priceHistory");
    const week = (rows: Record<number, number[]>, dates: string[]) => ({ dates, prices: new Map(Object.entries(rows).map(([n, r]) => [priceKey({ id: uuid(Number(n)) }), Float32Array.from(r)])), since: new Map(Object.keys(rows).map(n => [priceKey({ id: uuid(Number(n)) }), 0])), totals: {} });
    const days = ["2026-03-01", "2026-03-08"], own = [card(1, 2), card(2, 1), card(3, 1), card(4, 1)], rule = { up: 25, least: 2 };
    const first = jumps(own, week({ 1: [10, 13], 2: [1, 2.5], 3: [100, 110], 4: [10, 5] }, days), {}, rule);
    ok("a jump is both enough percent and enough dollars", first.news.map(j => j.n).join() === "Card 1" && first.news[0].q === 2 && first.told[priceKey({ id: uuid(1) })] === 13, JSON.stringify(first));
    const again = (to: number, told = first.told) => jumps(own, week({ 1: [10, to] }, days), told, rule);
    ok("not told twice, but told when it jumps again from there", again(13.5).news.length === 0 && again(16).news.length === 0 && again(17).news.length === 1);
    ok("falling back starts it over", Object.keys(again(10).told).length === 0 && again(13, again(10).told).news.length === 1);
    ok("what the alert says", jumpAlert(first.news).title === "Card 1 is up to $13.00" && jumpAlert(first.news).body === "It was $10.00 a week ago. You have 2." && jumpAlert([1, 2, 3, 4, 5].map(n => ({ n: `C${n} // B`, q: 1, from: 1, to: 9, f: "foil" as const }))).body.endsWith("C3 (foil) $1.00 to $9.00, and 2 more"));
    const u = "jumps1"; let sent: { title: string }[] = [], answer = { sent: 1, gone: 0, failed: 0 };
    const send = async (_: string, n: { title: string }) => { sent.push(n); return answer; }, at = (usd: number) => async (ids: string[]) => new Map(ids.map(id => [id, [usd, null, null] as [number, null, null]]));
    put(`users/${u}/collection/b`, { binder: { stringValue: "B" }, kind: { stringValue: "binder" }, cards: { stringValue: JSON.stringify([card(1, 3)]) } });
    await recordPrices(u, "2026-03-01", at(10));
    ok("off until it is turned on", !(await checkJumps(u, "2026-03-01", send)) && !docs.has(`users/${u}/alerts/jumps`));
    await commit([{ set: `users/${u}/settings/jumps`, data: rule }]);
    ok("a day without prices isn't looked at", !(await checkJumps(u, "2026-03-02", send)));
    await recordPrices(u, "2026-03-08", at(20)); answer = { sent: 0, gone: 0, failed: 1 };
    ok("an alert that fails is an error", await checkJumps(u, "2026-03-08", send).then(() => false, () => true) && sent.length === 1);
    answer = { sent: 1, gone: 0, failed: 0 }; sent = [];
    await checkJumps(u, "2026-03-08", send); await checkJumps(u, "2026-03-08", send);
    ok("then it is sent once", sent.length === 1 && sent[0].title === "Card 1 is up to $20.00");
    await recordPrices(u, "2026-03-09", at(21)); await checkJumps(u, "2026-03-09", send);
    ok("and not the day after", sent.length === 1);
  }

  // --- Card lookup ---
  {
    const s = await import("../src/lib/cardSearch"), ask = (p: string) => s.scryfallQuery(s.readQuery(new URLSearchParams(p)));
    ok("nothing asked is no search", ask("") === null && ask("sort=usd") === null && ask("mine=1") === "game:paper");
    ok("filters join what was typed", ask("q=elf&colors=GW&type=Creature&format=commander&max=2.50") === "elf id<=WG t:creature legal:commander usd<=2.50 game:paper");
    ok("or stays inside what was typed", ask("q=t:elf or t:goblin&colors=r") === "(t:elf or t:goblin) id<=R game:paper" && ask("q=doctor") === "doctor game:paper");
    ok("what isn't a choice is left out", ask("q=a&type=Cat&format=x&max=1 or 2&colors=xyz&sort=zz") === "a game:paper" && ask("q=a&format=toString") === "a game:paper");
    const back = { q: "a b&c", colors: "UB", type: "Land", format: "modern", max: "3", sort: "usd" as const, mine: true };
    ok("a search survives the address bar", JSON.stringify(s.readQuery(new URLSearchParams(s.writeQuery(back)))) === JSON.stringify(back) && s.writeQuery(s.NO_QUERY) === "");
    ok("symbols are cut out of the text", JSON.stringify(s.splitSymbols("{T}: Add {W/U}. {not one}")) === JSON.stringify([{ symbol: "T", text: "{T}" }, { text: ": Add " }, { symbol: "W/U", text: "{W/U}" }, { text: ". {not one}" }]));
    ok("symbol pictures", s.symbolImage("W/U").endsWith("/WU.svg") && s.symbolImage("∞").endsWith("/INFINITY.svg") && s.symbolImage("2/W").endsWith("/2W.svg"));
    const shelf = [{ id: "b", binder: "B", kind: "binder", rev: 0, cards: [card(1, 2, { n: "Front // Back" }), card(2, 1, { n: "Front // Back", proxy: true }), card(3, 1, { n: "Front // Back" })] }, { id: "w", binder: "W", kind: "list", rev: 0, cards: [card(1, 9, { n: "Front // Back" })] }] as CollectionBinder[];
    const n = s.ownedCounts(shelf), at = s.copiesOf(shelf, "Front // Back", uuid(3));
    ok("owned copies leave out lists and proxies", s.ownedOf(n, "front") === 3 && s.ownedOf(n, "Back") === 0 && s.ownedOf(null, "front") === 0);
    ok("this printing comes first, and proxies are listed", at.length === 3 && at[0].card.id === uuid(3) && at.some(c => c.card.proxy));
    const l = s.legalityOf({ name: "Griselbrand", legalities: { commander: "banned", modern: "banned", vintage: "restricted" } });
    ok("a fresh unbanning counts", l[0].format === "Commander" && l[0].status === "legal" && l[1].status === "banned" && l[2].status === "restricted" && l.length === 3);
    const set = (code: string, released_at: string, more = {}) => ({ code, name: code, set_type: "expansion", released_at, card_count: 10, digital: false, ...more });
    const b = s.browseSets([set("new", "2027-02-01"), set("far", "2027-06-01"), set("now", "2026-12-26"), set("old", "2020-01-01"), set("dig", "2027-01-01", { digital: true }), set("tok", "2027-01-01", { parent_set_code: "new" }), set("sld", "2027-01-01", { set_type: "box" })], "2026-12-26", 1);
    ok("sets to come are soonest first, and a set is out on its day", b.soon.map(x => x.code).join() === "new,far" && b.out.map(x => x.code).join() === "now");
    ok("decks that run it, by its front", s.runs({ cards: [{ name: "front" }] }, "Front // Back") && !s.runs({}, "Front"));
    ok("only a card ID opens a card", s.CARD_ID.test("6904ea20-e504-47da-95a0-08739fdde260") && !s.CARD_ID.test("../sets") && (await fetch(`${SITE}/cards/nope`)).status === 404 && (await fetch(`${SITE}/cards`)).status === 200);
  }

  // --- Practice: playing a deck out alone ---
  {
    const g = await import("../src/lib/hands");
    const c = (name: string, qty: number, board: string, type: string, cmc: number) => ({ name, qty, board: board as "main", type, cmc });
    const d = { format: "Commander", cards: [c("Boss", 1, "commander", "Legendary Creature", 3), c("Forest", 30, "main", "Basic Land — Forest", 0), c("Cave", 8, "main", "Land", 0), c("Elf", 41, "main", "Creature", 1), c("Bolt", 20, "main", "Instant", 1)] };
    const everyone = [...g.libraryOf(d).map(x => x.n), 10000].sort((a, b) => a - b).join(), all = (p: ReturnType<typeof g.newHand>) => g.ZONES.flatMap(z => p[z]).filter(x => !x.token).map(x => x.n).sort((a, b) => a - b).join();
    let p = g.keep(g.mulligan(g.newHand(d)));
    const into = (name: string) => { const x = p.library.find(y => y.card.name === name)!; p = g.move(p, x.n, "hand"); return x.n; };
    ok("the commander waits in the command zone, through a mulligan too", p.command.length === 1 && g.isLeader(p.command[0]) && p.life === 40 && g.startLife({ format: "Modern" }) === 20 && all(p) === everyone);
    for (const l of ["Cave", "Forest", "Forest", "Forest", "Forest"]) p = g.play(p, into(l));
    const before = p, boss = p.command[0];
    p = g.play(p, boss.n, g.costOf(p, boss));
    ok("casting taps that many lands, basics first, and the game before is untouched", g.openLands(p).map(x => x.card.name).join() === "Cave,Forest" && p.table.length === 6 && !p.command.length && g.openLands(before).length === 5 && before.command.length === 1);
    p = g.move(p, boss.n, "command");
    ok("a commander costs 2 more each time it is cast again", g.costOf(p, p.command[0]) === 5 && g.costOf(g.move(g.play(p, boss.n), boss.n, "command"), boss) === 7);
    ok("no tax from the hand", g.costOf(g.move(p, boss.n, "hand"), boss) === 3);
    const bolt = into("Bolt"); p = g.play(p, bolt, 1);
    ok("an instant goes to the graveyard", g.zoneOf(p, bolt) === "graveyard" && g.openLands(p).length === 1 && all(p) === everyone);
    const top = p.library[0], n = p.turn; p = g.nextTurn(p);
    ok("a turn untaps and draws", g.openLands(p).length === 5 && p.turn === n + 1 && p.hand.at(-1) === top);
    const elf = into("Elf"); p = g.mark(g.tap(g.play(p, elf), elf), elf, () => ({ counters: 2 }));
    ok("a card leaving the table loses its counters and is untapped", p.table.at(-1)!.counters === 2 && p.table.at(-1)!.tapped === true && JSON.stringify(Object.keys(g.move(p, elf, "hand").hand.at(-1)!)) === '["n","card"]');
    p = g.addTokens(g.addTokens(p, g.tokenNamed("Soldier 1/1"), 2), p.table.at(-1)!.card);
    const tokens = p.table.filter(x => x.token), less = g.move(p, tokens[0].n, "graveyard");
    ok("tokens are told apart, and are gone once they leave", new Set(tokens.map(x => x.n)).size === 3 && less.table.length === p.table.length - 1 && less.graveyard.length === p.graveyard.length && !g.isLeader(tokens[0]) && all(p) === everyone);
    const a = p.library[0].n, b = p.library[1].n;
    ok("the top card goes under, or a deeper one on top", g.move(p, a, "library").library.at(-1)!.n === a && g.move(p, b, "library", true).library[0].n === b && all(g.reshuffle(g.move(p, a, "library"))) === everyone);
    const empty = g.nextTurn({ ...p, library: [] });
    ok("an empty library draws nothing, and an unknown card moves nothing", empty.hand.length === p.hand.length && g.move(p, 99999, "exile") === p && g.play(p, 99999) === p);
  }

  // --- Practice hands ---
  {
    const { chance, draw, keep, libraryOf, mulligan, newHand, play, takeBack, toBottom, jobsOf } = await import("../src/lib/hands");
    const c = (name: string, qty: number, board: string, type = "Creature", tags?: string[]) => ({ name, qty, board: board as "main", type, cmc: 2, tags });
    const d = { format: "Commander", cards: [c("Boss", 1, "commander"), c("Forest", 38, "main", "Basic Land — Forest", ["Land"]), c("Elf", 60, "main", "Creature", ["Ramp", "Token"]), c("Sol", 1, "main", "Artifact", ["Ramp"]), c("Side", 4, "sideboard")] };
    const all = (p: ReturnType<typeof newHand>) => [...p.library, ...p.hand, ...p.table].map(x => x.n).sort((a, b) => a - b).join();
    const everyone = libraryOf(d).map(x => x.n).join(), h = newHand(d);
    ok("the commander and sideboard aren't shuffled in", libraryOf(d).length === 99 && h.hand.length === 7 && h.library.length === 92 && all(h) === everyone);
    ok("the first mulligan is free in Commander only", [0, 1, 2, 3].map(n => toBottom(n, d)).join() === "0,0,1,2" && [0, 1, 2].map(n => toBottom(n, { format: "Modern" })).join() === "0,1,2");
    const m = mulligan(mulligan(h)), gone = m.hand[3], k = keep(m, [gone.n]);
    ok("a mulligan draws seven and puts some under the library", m.hand.length === 7 && m.mulligans === 2 && k.hand.length === 6 && k.library.at(-1) === gone && all(k) === everyone);
    const t = draw(draw(k, true), false), first = k.library[0];
    ok("draws from the top, and only a turn's draw counts a turn", t.turn === 1 && t.hand.length === 8 && t.hand[6] === first && all(t) === everyone);
    const pl = play(t, first.n);
    ok("plays a card and takes it back", pl.table[0].n === first.n && pl.hand.length === 7 && all(takeBack(pl, first.n)) === everyone && !takeBack(pl, first.n).table.length);
    ok("odds: known answers", Math.abs(chance(52, 4, 5, 1) - 0.341158) < 1e-6 && Math.abs(chance(60, 24, 7, 0, 7) - 1) < 1e-9 && chance(99, 0, 7, 1) === 0 && Math.abs(chance(10, 10, 20, 10) - 1) < 1e-9);
    let hits = 0; const N = 20000;
    for (let i = 0; i < N; i++) { const l = newHand(d).hand.filter(x => x.card.type.includes("Land")).length; if (l >= 2 && l <= 4) hits++; }
    ok("odds: 20,000 dealt hands agree", Math.abs(hits / N - chance(99, 38, 7, 2, 4)) < 0.015, `${hits / N} and ${chance(99, 38, 7, 2, 4)}`);
    ok("what the cards do, most first", jobsOf(d).map(j => `${j.job} ${j.cards}`).join() === "Ramp 61,Token 60");
  }

  // --- Names of split and two-faced cards ---
  {
    const { askName, cardKey } = await import("../src/lib/cardName");
    ok("Scryfall is asked for the front of a split card, however it is written", ["Fire // Ice", "Fire / Ice", "Fire/Ice", "Fire", "Who // What // When"].map(askName).join() === "Fire,Fire,Fire,Fire,Who" && cardKey("Fire/Ice") === cardKey("Fire // Ice"));
    ok("a name with slashes of its own stays whole", askName("SP//dr, Piloted by Peni") === "SP//dr, Piloted by Peni" && askName(" Sol Ring ") === "Sol Ring");
    const { resolveDecklist, parseDecklist } = await import("../src/lib/decks"), real = globalThis.fetch;
    // Like the real one, it only knows the front name
    globalThis.fetch = (async (_: string, o: { body: string }) => ({ ok: true, json: async () => ({ data: JSON.parse(o.body).identifiers.filter((i: { name?: string }) => i.name === "Fire").map(() => ({ id: "f", name: "Fire // Ice", card_faces: [{ name: "Fire" }, { name: "Ice" }] })) }) })) as unknown as typeof fetch;
    const r = await resolveDecklist(parseDecklist("1 Fire // Ice")).finally(() => { globalThis.fetch = real; });
    ok("a decklist finds a split card by its full name", r.cards[0]?.name === "Fire // Ice" && !r.notFound.length, JSON.stringify(r.notFound));
  }

  // --- What can I build? ---
  {
    const { commanderIdeas, draftFor, draftText, matchPrecons, poolOf, readFacts } = await import("../src/lib/deckIdeas");
    const { parseDecklist } = await import("../src/lib/decks");
    const seen: string[] = [], number = (n: string) => (seen.includes(n) ? seen.indexOf(n) : seen.push(n) - 1);
    const own = (n: string, q = 1, more: Partial<CollectionCard> = {}): CollectionCard => ({ id: uuid(number(n)), n, s: "abc", sn: "", cn: "1", r: "C", a: "2026-01-01", q, ...more });
    const bin = (kind: string, cards: CollectionCard[], id = kind) => ({ id, binder: id, kind, rev: 0, cards });
    const pool = poolOf([bin("binder", [own("Elf A", 2, { f: "foil" }), own("Elf A"), own("Fake", 1, { proxy: true })]), bin("deck", [own("In Deck")]), bin("list", [own("Wanted")])], false);
    ok("what counts as there to build with", [...pool.keys()].join() === "elf a" && pool.get("elf a")!.q === 3 && !pool.get("elf a")!.copy.f && poolOf([bin("deck", [own("In Deck")])], true).size === 1);
    const pre = matchPrecons({ names: ["Boss // Back", "Elf A", "Forest", "Other"], decks: [{ f: "X", n: "X", s: "abc", d: "2026-01-01", c: [0], l: "1 2x30 3" }, { f: "Y", n: "Y", s: "abc", d: "2020-01-01", c: [1], l: "1x4 2x30" }] }, pool);
    ok("precons: basics count, copies are counted, the closest comes first", pre.map(p => `${p.id} ${p.have}/${p.total}`).join() === "Y 33/35,X 31/33" && pre[1].missing.map(m => m.name).join() === "Boss // Back,Other" && pre[0].missing[0].qty === 2, JSON.stringify(pre.map(p => [p.id, p.have, p.total, p.missing])));
    const spell = (n: string, colors: string, does = "", types = "", kind = "C", mv = 2) => `${n}|${colors}|${kind}|${mv}|10|${does}|${types}`;
    const lots = (n: number, make: (i: number) => string) => Array.from({ length: n }, (_, i) => make(i));
    const lines = [spell("Elf Boss", "BG", "", "0"), spell("Loner", "R"), ...lots(40, i => spell(`Elf ${i}`, "G", "", "0")), ...lots(20, i => spell(`Token ${i}`, "B", "t")), ...lots(12, i => spell(`Ramp ${i}`, "G", "R")), ...lots(30, i => spell(`Red ${i}`, "R", "t", "0")), ...lots(500, i => spell(`Unowned ${i}`, "", "t")), spell("Shapeshifter", "", "", "*"), spell("Dual", "BG", "P", "", "L", 0), spell("Forest", "G", "", "", "B", 0)];
    const facts = readFacts({ kinds: { t: "Tokens" }, types: ["Elf", "Goblin"], cards: lines, commanders: ["Elf Boss|t|0", "Loner||"] });
    const mine = poolOf([bin("binder", lines.filter(l => !l.startsWith("Unowned")).map(l => own(l.split("|")[0])))], false), ideas = commanderIdeas(facts, mine);
    ok("commanders: only in their colors, and by what they ask for", ideas.length === 1 && ideas[0].fits === 61 && ideas[0].reasons.map(r => `${r.label} ${r.cards}`).join() === "Elves 41,Tokens 20", JSON.stringify(ideas.map(i => [i.name, i.fits, i.reasons])));
    const d = draftFor("Elf Boss", facts, mine), groups = (g: string) => d.filter(c => c.group === g).reduce((n, c) => n + c.qty, 0);
    ok("a draft is 99 cards from owned cards, with ramp and lands", d.reduce((n, c) => n + c.qty, 0) === 99 && groups("Ramp") === 10 && groups("Lands") === 37 && new Set(d.map(c => c.name)).size === d.length && !d.some(c => /Red|Unowned|Elf Boss/.test(c.name)) && d.some(c => c.name === "Dual") && d.some(c => c.name === "Swamp"), JSON.stringify(d.map(c => [c.qty, c.name])));
    ok("elves before tokens: the rarer want says more", d.filter(c => c.name.startsWith("Elf ")).length === 40);
    const read = parseDecklist(draftText(ideas[0], d));
    ok("the draft reads back as a deck, tagged and with its printings", read.reduce((n, l) => n + l.qty, 0) === 100 && read[0].board === "commander" && read.find(l => l.name === "Ramp 0")?.tags?.[0] === "Ramp" && read.find(l => l.name === "Elf 0")?.set === "abc");
    const small = draftFor("Elf Boss", facts, poolOf([bin("binder", [own("Elf Boss"), own("Elf 0")])], false));
    ok("too few cards makes a short draft, not made-up cards", small.filter(c => c.group !== "Lands").length === 1 && small.reduce((n, c) => n + c.qty, 0) === 38);
    {
      const { allLeaders, buysFor, candidatesFor, ideasFor, landColors, withBuys } = await import("../src/lib/deckIdeas");
      const size = (l: { qty: number }[]) => l.reduce((n, c) => n + c.qty, 0), price = (n: string) => (n === "Unowned 0" ? undefined : n === "Unowned 1" ? 40 : 1);
      const none = poolOf([bin("binder", [own("Elf 0"), own("Ramp 0")])], false), all = allLeaders(facts), idea = ideasFor(["Elf Boss"], facts, none)[0];
      ok("any commander: listed without owning it", all.map(l => `${l.name}:${l.asks.join("+")}`).join() === "Elf Boss:Tokens+Elves,Loner:" && idea.fits === 1 && !idea.copy && ideasFor(["Elf Boss"], facts, mine)[0].copy !== undefined, JSON.stringify([all, idea]));
      const lands = landColors([{ kind: "land", cards: [{ n: "Dual", colors: "BG" }, { n: "Fetch", colors: "UB" }] }, { kind: "rock", cards: [{ n: "Rock", colors: "R" }] }]);
      const f2 = readFacts({ kinds: { t: "Tokens" }, types: ["Elf", "Goblin"], cards: [...lines, spell("Fetch", "", "P", "", "L", 0), spell("Rhystic Study", "", "Dt")], commanders: ["Elf Boss|t|0"] });
      ok("a land for other colors is no use, owned or to buy", !draftFor("Elf Boss", f2, poolOf([bin("binder", [own("Fetch"), own("Dual")])], false), lands).some(c => c.name === "Fetch") && draftFor("Elf Boss", f2, poolOf([bin("binder", [own("Fetch"), own("Dual")])], false), lands).some(c => c.name === "Dual"));
      const start = draftFor("Elf Boss", f2, none, lands), can = candidatesFor("Elf Boss", f2, none, f2.names, lands);
      ok("to buy: not what is owned, not other colors, no Game Changer unless asked", can.length > 50 && !can.some(c => /^(Elf 0|Ramp 0|Elf Boss|Fetch|Rhystic Study|Red .*|Forest)$/.test(c.name)) && can.some(c => c.name === "Dual" && c.slot === "Lands") && candidatesFor("Elf Boss", f2, none, f2.names, lands, true).some(c => c.name === "Rhystic Study"));
      const buys = buysFor(start, can, price, 20, 2), full = withBuys(start, buys), rich = withBuys(start, buysFor(start, can, price, Infinity, 2));
      ok("to buy: stays in the budget, never a card without a price", buys.length === 20 && buys.reduce((n, b) => n + b.price, 0) <= 20 && !buys.some(b => b.card.name === "Unowned 0") && new Set(buys.map(b => b.card.name)).size === 20);
      ok("to buy: fills a short draft first, and never past 99", size(full) === size(start) + buys.filter(b => !b.out).length && size(rich) <= 99 && rich.filter(c => c.group === "Lands").reduce((n, c) => n + c.qty, 0) === 37, JSON.stringify([size(start), size(full), size(rich)]));
      const whole = draftFor("Elf Boss", facts, mine), better = buysFor(whole, [{ name: "Great", group: "Fits the commander", slot: "theme", score: 9 }, { name: "Same", group: "Fits the commander", slot: "theme", score: 0.1 }], () => 1, 50, 2);
      ok("to buy: in a full draft only a clearly better card, for the weakest one", better.length === 1 && better[0].card.name === "Great" && !!better[0].out && size(withBuys(whole, better)) === 99 && !withBuys(whole, better).some(c => c.name === better[0].out));
      ok("the draft with cards to buy reads back as a deck", parseDecklist(draftText(idea, rich)).reduce((n, l) => n + l.qty, 0) === size(rich) + 1);
    }
    const { readFileSync } = await import("node:fs");
    const real = JSON.parse(readFileSync("public/build/cards.json", "utf8")) as { cards: string[]; commanders: string[]; types: string[] }, pc = JSON.parse(readFileSync("public/build/precons.json", "utf8"));
    ok("the real card file is whole", real.cards.length > 30000 && real.cards.every(l => l.split("|").length === 7) && real.commanders.length > 3000 && matchPrecons(pc, new Map()).every(p => p.total === 100 || p.total === 101) && pc.decks.length > 150);
  }

  // --- The deck builder, and taking a deck apart ---
  {
    const br = await import("../src/lib/brew"), { apartPiles } = await import("../src/lib/deckApart"), { putAwayOps, START_RULES } = await import("../src/lib/putAway"), { applyOps } = await import("../src/lib/collection"), { readFacts, suggestionsFor, landColors } = await import("../src/lib/deckIdeas"), { parseDecklist } = await import("../src/lib/decks");
    type BC = import("../src/lib/brew").BrewCard;
    const bc = (name: string, more: Partial<BC> = {}): BC => ({ qty: 1, name, board: "main", type: "Creature", cmc: 2, o: `o-${name}`, ci: "G", printing: uuid(7), set: "fdn", cn: "7", ...more });
    const names = (l: BC[]) => l.map(c => `${c.board[0]}${c.qty} ${c.name}`).join();
    const boss = bc("Boss", { board: "commander", ci: "GW" }), elf = bc("Elf"), forest = bc("Forest", { type: "Basic Land — Forest", qty: 3 }), deck = [boss, elf, forest];
    const put = br.addCards(deck, [elf, forest, bc("Boss"), bc("New", { qty: 4 }), bc("Relentless Rats", { qty: 9 })], "Commander");
    ok("builder: one of each in a commander deck, any number of lands and rats", names(put.cards) === "c1 Boss,m1 Elf,m6 Forest,m1 New,m9 Relentless Rats" && put.had.map(c => c.name).join() === "Elf,Boss", names(put.cards));
    ok("builder: other formats count up", names(br.addCards(deck, [elf], "Modern").cards) === "c1 Boss,m2 Elf,m3 Forest");
    const maybe = br.addCards(deck, [bc("Maybe", { board: "sideboard", tags: ["Ramp"] })], "Commander").cards, taken = br.addCards(maybe, [bc("Maybe")], "Commander").cards;
    ok("builder: a card comes out of the maybeboard when it goes in", names(maybe).endsWith("s1 Maybe") && names(taken).endsWith("m1 Maybe") && taken.length === 4 && taken[3].tags?.[0] === "Ramp");
    ok("builder: taking out, and moving between boards", names(br.setCard(deck, elf, { qty: 0 })) === "c1 Boss,m3 Forest" && names(br.setCard(maybe, { name: "Maybe", board: "sideboard" }, { board: "main" })).endsWith("m1 Maybe") && br.setCard(deck, bc("Nobody"), { qty: 2 }) === deck);
    const two = br.lead(deck, elf, false), pair = br.lead(deck, elf, true);
    ok("builder: a new commander takes over, or they lead together", names(two) === "c1 Elf,m1 Boss,m3 Forest" && br.identityOf(two) === "G" && names(pair) === "c1 Elf,c1 Boss,m3 Forest" && br.identityOf(pair) === "WG" && br.identityOf([elf]) === null);

    // What is there to use: a card in another deck that is together isn't
    const own = (n: string, q = 1, more: Partial<CollectionCard> = {}) => card(100 + n.length, q, { n, ...more }), bin = (binder: string, kind: string, cards: CollectionCard[]): CollectionBinder => ({ id: binder.toLowerCase(), binder, kind, rev: 1, cards });
    const all = [bin("Box", "binder", [own("Elf"), own("Fake", 1, { proxy: true })]), bin("Dragons", "deck", [own("Boss"), own("Elf")]), bin("My brew", "deck", [own("New")]), bin("Wish", "list", [own("Dream")])];
    const want = [boss, elf, bc("New"), bc("Dream"), bc("Fake"), forest, bc("Perhaps", { board: "sideboard" })], h = br.haves(want, all, "my brew"), miss = br.missingOf(h), shelf = br.shelfOf(all, "My brew");
    ok("builder: a card in another deck isn't free", miss.busy.map(x => `${x.card.name}<${x.decks[0].binder}`).join() === "Boss<Dragons" && h.get(br.haveKey(boss))!.have === 0 && br.stockOf(shelf, "Boss")!.free === 0 && br.stockOf(shelf, "Boss")!.decks[0] === "Dragons");
    ok("builder: free copies, this deck's own cards and basic lands count", ["Elf", "New", "Forest"].every(n => h.get(br.haveKey(bc(n)))!.missing === 0) && br.stockOf(shelf, "Elf")!.free === 1 && br.stockOf(shelf, "New")!.free === 1);
    ok("builder: lists, proxies and the maybeboard aren't missing cards to own", miss.none.map(x => x.card.name).sort().join() === "Dream,Fake" && !br.stockOf(shelf, "Dream"));

    // Decks on the hub hold their cards, also when the collection doesn't say so
    {
      const { inDecks } = await import("../src/lib/deckPlaces");
      const site = (id: string, name: string, cards: BC[], apart?: string) => ({ id, name, cards, ...(apart ? { apart } : {}) }), at = (n: string, id: number, q = 1, more: Partial<CollectionCard> = {}) => card(id, q, { n, ...more });
      const shelves = [bin("Set", "binder", [at("Sol Ring", 1), at("Sol Ring", 2, 2), at("Twin", 3), at("Sword", 5, 1, { f: "foil" }), at("Sword", 5), at("Loose", 6), at("Copy", 7, 1, { proxy: true })]), bin("Old name", "deck", [at("Loose", 6)]), bin("Linked", "deck", [at("Bird", 8)]), bin("Wish", "list", [at("Twin", 3, 9)])];
      const hub = [site("a", "Any", [bc("Sol Ring", { printing: uuid(99) }), bc("Twin", { printing: uuid(3) }), forest]), site("b", "Exact", [bc("Sol Ring", { printing: uuid(1) }), bc("Sword", { printing: uuid(5), foil: true }), bc("Loose", { printing: uuid(98) }), bc("Copy", { printing: uuid(7) }), bc("Twin", { printing: uuid(3), board: "sideboard" })]), site("c", "Linked", [bc("Sword", { printing: uuid(5) })]), site("d", "Gone", [bc("Sword", { printing: uuid(5) })], "2026-12-31")];
      const after = inDecks(shelves, hub), show = (l: CollectionBinder[], name: string) => l.find(b => b.binder === name)?.cards.map(c => `${c.q} ${c.n} ${Number(c.id.slice(-3))}${c.f ? "f" : ""}`).join() ?? "none", free = (l: CollectionBinder[], n: string) => br.stockOf(br.shelfOf(l, "New deck"), n)?.free;
      ok("decks on the hub hold their own printings first, then any copy", show(after, "Exact") === "1 Sol Ring 1,1 Sword 5f" && show(after, "Any") === "1 Twin 3,1 Sol Ring 2" && show(after, "Set") === "1 Sol Ring 2,1 Sword 5,1 Loose 6,1 Copy 7", JSON.stringify(after.map(b => [b.binder, show(after, b.binder)])));
      ok("nothing is lost, and the collection itself isn't changed", countOf(after.filter(b => b.kind !== "list").flatMap(b => b.cards)) === countOf(shelves.filter(b => b.kind !== "list").flatMap(b => b.cards)) && show(shelves, "Set").startsWith("1 Sol Ring 1,2 Sol Ring 2") && show(after, "Wish") === "9 Twin 3");
      ok("so they aren't free for a deck being built", free(after, "Sol Ring") === 1 && free(after, "Twin") === 0 && br.stockOf(br.shelfOf(after, "New deck"), "Twin")!.decks[0] === "Any" && free(after, "Sword") === 1);
      ok("a deck that is taken apart, or worked on, holds nothing back", show(after, "Gone") === "none" && show(inDecks(shelves, hub, "a"), "Any") === "none" && free(inDecks(shelves, hub, "a"), "Twin") === 1 && inDecks(shelves, [hub[2], hub[3]]) === shelves);
    }

    // Finding cards
    const from = br.startFind({ cards: deck, format: "Commander" }), q = (more: Partial<typeof from>) => br.findQuery({ ...from, ...more });
    ok("builder: a search starts in the commander's colors", q({}).startsWith("id<=wg legal:commander game:paper") && br.filtersOn(from, from) === 0 && !br.findQuery(br.startFind({ cards: [], format: "Casual" })).includes("legal:") && q({ ci: "" }).includes("id<=c") && !q({ ci: null }).includes("id<="), q({}));
    const full = q({ q: "a or b", text: 'draw a card, "tap"', types: ["Creature", "Artifact"], legendary: true, sub: "Elf, Wizard", colors: "GW", how: "all", mv: ["2", "4"], usd: ["", "5"], power: ["x", ""], rarity: ["rare"], set: "fdn dsk", keywords: ["Flying", "Haste"], does: ["ramp", "draw"], changers: "not" });
    ok("builder: every filter is asked for", ['(a or b)', 'o:"draw a card" o:"tap"', "(t:creature or t:artifact) t:legendary t:elf t:wizard", "c>=gw", "mv>=2 mv<=4 usd<=5 r:rare (set:fdn or set:dsk)", 'kw:"flying" kw:"haste" (otag:ramp or otag:draw) -is:gamechanger'].every(x => full.includes(x)) && !full.includes("pow"), full);
    ok("builder: filters are counted", br.filtersOn({ ...from, types: ["Land"], usd: ["", "5"], sort: "usd", q: "x" }, from) === 2 && br.findPath({ ...from, sort: "usd" }, 2).includes("order=usd&dir=desc&page=2") && br.findPath(from, 1).includes("order=edhrec&dir=asc"));

    // Packages and lists
    const pack = { cards: [bc("Elf"), bc("Rock", { ci: "" }), bc("Bolt", { ci: "R" })] }, did = br.packageFor(pack, { cards: deck, format: "Commander" });
    ok("builder: a package goes in without other colors and what is there", did.add.map(c => c.name).join() === "Rock" && did.had[0].name === "Elf" && did.off[0].name === "Bolt");
    const known = new Map(["Sol Ring", "Elf // Tree"].flatMap(n => [[n.toLowerCase(), n], [n.split(" // ")[0].toLowerCase(), n]] as const));
    ok("builder: card names come out of any text", JSON.stringify(br.namesIn("Creatures (12)\nSol Ring\n+52% synergy\n3 Elf\n1 sol ring (cmr) 5\nSomething else", n => known.get(n.toLowerCase()))) === '[{"name":"Sol Ring","qty":1},{"name":"Elf // Tree","qty":3}]');
    const kept = br.unpackCards(br.packCards([{ ...boss, tags: ["Ramp"], foil: true }]))[0];
    ok("builder: kept small and read back whole", kept.image!.includes(uuid(7)) && kept.foil === true && kept.scryfallUri!.endsWith("/fdn/7") && !br.packCards([kept]).includes("scryfall.com") && br.unpackCards("{oops").length === 0);
    const text = br.brewText([...deck, bc("Perhaps", { board: "sideboard" })]), read = parseDecklist(text);
    ok("builder: its text reads back", read.map(l => `${l.board[0]}${l.qty} ${l.name}`).join() === "c1 Boss,m1 Elf,m3 Forest,s1 Perhaps" && read[0].set === "fdn", text);
    const hub = br.hubDeck({ id: "x", name: " Mine ", format: "Commander", cards: [...deck, bc("Perhaps", { board: "sideboard" })], made: "", at: "" }, { cards: [{ name: "Elf", key: true }] } as never);
    ok("builder: on the hub it is a plain deck, with its key cards", hub.name === "Mine" && hub.commander === "Boss" && hub.colors.join("") === "WG" && hub.cards.length === 3 && !!hub.cards[1].key && !("o" in hub.cards[0]) && !hub.decklistText!.includes("Perhaps"));
    ok("builder: jobs, curve and lands are counted", (t => t.size === 5 && t.lands === 3 && t.curve[2] === 1 && t.jobs[0].n === 0 && t.average === 2)(br.tally(deck)));

    // Suggestions
    const line = (n: string, colors: string, does = "", types = "", kind = "C", played = 10) => `${n}|${colors}|${kind}|2|${played}|${does}|${types}`;
    const facts = readFacts({ kinds: { t: "Tokens" }, types: ["Elf"], cards: [line("Elf Boss", "BG", "", "0"), line("Elf A", "G", "", "0"), line("Maker", "B", "t"), line("Rampy", "", "R"), line("Red", "R", "t"), line("In it", "G", "t"), line("Dual", "BG", "P", "", "L"), line("Fetch", "", "P", "", "L"), line("Forest", "G", "", "", "B")], commanders: ["Elf Boss|t|0"] });
    const ideas = suggestionsFor(["Elf Boss"], facts, new Set(["in it"]), landColors([{ kind: "land", cards: [{ n: "Fetch", colors: "UR" }] }])), of = (g: string) => ideas.filter(x => x.group === g).map(x => x.name).sort().join();
    ok("builder: suggestions fit the commander, by job", of("Fits the commander") === "Elf A,Maker" && of("Lands") === "Dual" && ideas.find(x => x.name === "Elf A")!.why.join() === "Elves" && ideas.some(x => x.name === "Rampy" && x.group !== "Lands") && !ideas.some(x => /^(Red|In it|Forest|Elf Boss|Fetch)$/.test(x.name)), JSON.stringify(ideas.map(x => [x.name, x.group])));
    ok("builder: no commander, no suggestions made up", suggestionsFor(["Nobody"], facts, new Set(), landColors([])).length === 0);

    // Themes and a bracket to build towards
    {
      const A = await import("../src/lib/aim"), { THEMED, commanderIdeas, draftFor, draftText, poolOf } = await import("../src/lib/deckIdeas"), { upgradesFor } = await import("../src/lib/upgrades");
      const f = readFacts({ kinds: { t: "Tokens", a: "Artifacts" }, types: ["Elf", "Goblin"], commanders: ["Elf Boss|t|0", "Goblin Boss||1"], cards: [line("Elf Boss", "BG", "", "0"), line("Goblin Boss", "BG", "", "1"), line("Elf A", "G", "", "0"), line("Maker", "B", "t"), line("Relic", "", "a", "", ""), line("Gob", "B", "", "1"), line("Gob Relic", "B", "a", "1"), line("Shifter", "", "", "*"),
        line("Time Warp", "", "X", "", "", 30), line("Armageddon", "", "N", "", "", 30), line("The One Ring", "", "D", "", "", 31), line("Chrome Mox", "", "aR", "", "", 30), line("Rhystic Study", "", "D", "", "", 32), line("Demonic Tutor", "B", "", "", "", 32), line("Cyclonic Rift", "", "K", "", "", 30), line("Plain Draw", "", "D", "", "", 20), ...Array.from({ length: 20 }, (_, i) => line(`Filler ${i}`, "", "", "", "C", 6))] });
      const none = landColors([]), s = (aim?: object, has: string[] = []) => suggestionsFor(["Elf Boss"], f, new Set(has), none, aim), names = (l: ReturnType<typeof s>, g?: string) => l.filter(x => !g || x.group === g).map(x => x.name);
      const th = s({ themes: ["Goblin", "a"] });
      ok("aim: cards for the themes come first, both at once before one, then what the commander asks for", names(th, THEMED).slice(0, 2).includes("Gob Relic") && names(th, THEMED).includes("Gob") && names(th, THEMED).includes("Relic") && !names(th, THEMED).includes("Elf A") && names(th, "Fits the commander").sort().join() === "Elf A,Maker" && th.find(x => x.name === "Gob Relic")!.why.join() === "Goblins,Artifacts", JSON.stringify(th.map(x => [x.group, x.name, x.score])));
      ok("aim: a theme that isn't known anymore is passed over", names(s({ themes: ["Gone"] })).join() === names(s()).join() && A.themeLabel("t", f) === "Tokens" && A.themeLabel("Elf", f) === "Elves");
      const at = (b: number, has: string[] = []) => new Set(names(s({ bracket: b }, has)));
      ok("aim: brackets 1 and 2 get no Game Changers, extra turns or land denial", [1, 2].every(b => { const l = at(b); return l.has("Plain Draw") && !["Time Warp", "Armageddon", "The One Ring", "Chrome Mox", "Rhystic Study"].some(n => l.has(n)); }));
      ok("aim: bracket 3 gets Game Changers but no fast mana, until it has three", at(3).has("The One Ring") && !at(3).has("Chrome Mox") && !at(3).has("Time Warp") && !at(3, ["rhystic study", "demonic tutor", "cyclonic rift"]).has("The One Ring"));
      ok("aim: 4 adds fast mana and extra turns, 5 everything, none at all stays as it was", at(4).has("Chrome Mox") && at(4).has("Time Warp") && !at(4).has("Armageddon") && at(5).has("Armageddon") && names(s()).includes("Armageddon") && !s().some(x => x.group === "Game Changers"));

      const own = (n: string, i: number) => ({ id: uuid(500 + i), n, s: "fdn", cn: "1", q: 1 }) as never, pool = poolOf([{ id: "b", binder: "B", kind: "binder", cards: f.names.map(own) } as never], false), count = (l: { name: string }[], n: string[]) => l.filter(c => n.includes(c.name)).length, GC = ["The One Ring", "Chrome Mox", "Rhystic Study", "Demonic Tutor", "Cyclonic Rift"];
      const d3 = draftFor("Elf Boss", f, pool, none, { bracket: 3, themes: ["Goblin"] }), d2 = draftFor("Elf Boss", f, pool, none, { bracket: 2 });
      ok("aim: a draft keeps within its bracket", count(d3, GC) === 3 && !count(d3, ["Chrome Mox", "Time Warp", "Armageddon"]) && !count(d2, GC) && count(draftFor("Elf Boss", f, pool, none), GC) === 5, d3.map(c => c.name).join());
      ok("aim: and its theme's cards are named for it", /1 Gob \(FDN\) 1 #Goblins/.test(draftText({ name: "Elf Boss", colors: "BG", reasons: [{ label: "Tokens", cards: 1 }], fits: 0, score: 0 }, d3)));
      ok("aim: the commander that asks for the theme comes first", commanderIdeas(f, pool, ["Goblin"])[0].name === "Goblin Boss" && commanderIdeas(f, pool, ["t"])[0].name === "Elf Boss");

      const deck = [bc("Elf Boss", { board: "commander" }), ...GC.map(n => bc(n)), bc("Maker")], over = A.aimCheck(deck, 3, { combos: [{ cards: ["Maker", "Relic"], twoCard: true }, { cards: ["A", "B", "C"], twoCard: false }], extraTurns: ["Time Warp"], massLandDenial: [] } as never);
      ok("aim: says what is over, and nothing when it fits", over.is === 4 && over.over.length === 3 && over.over[0].title === "5 Game Changers, Bracket 3 allows up to 3" && over.over[1].cards.join() === "Chrome Mox" && over.over[2].cards.join() === "Maker,Relic" && !A.aimCheck(deck, 4).over.length && !A.aimCheck([bc("Maker")], 1, null).over.length && A.aimCheck(deck, 2).over.length === 1, JSON.stringify(over));
      ok("aim: what a deck is about, and what its commander asks for", A.deckThemes([...Array.from({ length: 9 }, () => "Gob"), "Relic"], f).map(t => t.theme).join() === "Goblin" && A.asksOf(["Elf Boss"], f).join() === "Elf,t");

      const keys = new Set(GC.map(n => n.toLowerCase())), all = (n: number) => [{ title: "", cards: GC, least: n }], full = [bc("Elf Boss", { board: "commander" }), ...GC.map(n => bc(n)), ...Array.from({ length: 8 }, (_, i) => bc(`Filler ${i}`))], u = upgradesFor(full, f, none, { from: f.names, aim: { bracket: 2, themes: ["Goblin"] }, over: all(5) });
      ok("aim: a swap takes out what is over the bracket first, and puts nothing in that is", u.length > 2 && keys.has(u[0].out.name.toLowerCase()) && u[0].whyOut[0] === "Part of what puts the deck over Bracket 2" && !u.some(x => keys.has(x.add.toLowerCase()) || ["Time Warp", "Armageddon"].includes(x.add)) && u.some(x => x.whyAdd.join().includes("Fits your theme: Goblins")), JSON.stringify(u.map(x => [x.out.name, x.add, x.whyAdd])));
      const three = upgradesFor(full, f, none, { from: ["Plain Draw", "Gob", "Elf A", "Maker", "Gob Relic", "Relic"], aim: { bracket: 3 }, over: A.aimCheck(full, 3).over });
      ok("aim: only as many go as have to, fast mana first", three[0].out.name === "Chrome Mox" && three.filter(x => x.whyOut[0].startsWith("Part of")).length === 2, JSON.stringify(three.map(x => [x.out.name, x.add, x.whyOut[0]])));
      const up = upgradesFor([full[0], bc("Rhystic Study"), bc("Cyclonic Rift"), ...Array.from({ length: 12 }, (_, i) => bc(`Filler ${i}`))], f, none, { from: ["The One Ring", "Demonic Tutor", "Gob"], aim: { bracket: 3 } });
      ok("aim: swaps together don't go over the Game Changers a bracket allows", up.filter(x => GC.includes(x.add)).length === 1, JSON.stringify(up.map(x => [x.out.name, x.add])));
    }

    // Decks from other apps
    {
      const I = await import("../src/lib/deckImport"), brief = (t: string) => parseDecklist(t).map(l => `${l.board[0]}${l.qty} ${l.name}${l.foil ? "*" : ""}`).join();
      ok("import: headings by type aren't cards, and end the commander", brief("Commander\n1 Boss (FDN) 7\nCreatures (2)\n1 Elf\n2x Rat (PLST) DOM-130 *F*\n\nLands (36)\nSorceries\n1 Bolt") === "c1 Boss,m1 Elf,m2 Rat*,m1 Bolt");
      ok("import: after an empty line the deck starts, with no heading for it", brief("// COMMANDER\n1 Boss\n\n1 Elf\n\n// SIDEBOARD\n1 Rat") === "c1 Boss,m1 Elf,s1 Rat" && brief("Commander\n\n1 Boss\n1 Partner") === "c1 Boss,c1 Partner");
      const arena = "About\nName My Deck\n\nDeck\n1 Elf (FDN) 1";
      ok("import: Arena's name for the deck isn't a card", brief(arena) === "m1 Elf" && I.nameIn(arena) === "My Deck" && I.nameIn("1 Elf") === "");
      ok("import: cards whose names look like headings stay", brief("1 Erase (Not the Urza's Legacy One)\n1 Sideboard Plan\nSol Ring (C21) 263").split(",").length === 3);
      ok("import: a commander alone at the top or the end is found", I.aloneIn(parseDecklist("1 Boss\n\n1 Elf\n1 Rat")).join() === "Boss" && I.aloneIn(parseDecklist("1 Elf\n1 Rat\n\n1 Boss")).join() === "Boss" && !I.aloneIn(parseDecklist("1 Elf\n1 Rat")).length && !I.aloneIn(parseDecklist("Commander\n1 Boss\n\n1 Elf\n\n1 Rat")).length);
      ok("import: a table is read as a list", I.asList('\uFEFFName,Set code,Set name,Collector number,Foil,Quantity\n"Boss, the First",fdn,Foundations,7,foil,1\nElf,fdn,Foundations,2,normal,3\n') === "1 Boss, the First (fdn) 7 *F*\n3 Elf (fdn) 2" && I.asList("1 Name\n2 Elf") === "1 Name\n2 Elf");
      ok("import: ManaBox's older files mark foils with a bare F", brief("// COMMANDER\n1 Boss, the First (WOC) 39 F\n\n1 Elf (FDN) 2\n1 Door // Core (PLCI) 256s F\n2 Rat (PLG20) 1 *F*\n1 Plan F\n\n// MAYBEBOARD\n1 Bolt (FDN) 9 E") === "c1 Boss, the First*,m1 Elf,m1 Door // Core*,m2 Rat*,m1 Plan F,s1 Bolt*" && parseDecklist("1 Elf (FDN) 2 F")[0].number === "2");
      ok("import: Archidekt's own text, with its categories", brief("1x Boss (woc) 39 *F* [Commander{top}]\n1x Elf (fdn) 2 [Ramp] ^Have,#37d67a^\n1x Rat (fdn) 3 [Maybeboard{noDeck}{noPrice},Creature]\n1x Bolt (fdn) 9 [Sideboard]") === "c1 Boss*,m1 Elf,s1 Rat,s1 Bolt");
      ok("import: Moxfield's text and MTGO's file", brief("1 Boss (WOC) 39 *F*\n1 Elf (FDN) 2 #Ramp\n\nSIDEBOARD:\n1 Rat (FDN) 3") === "m1 Boss*,m1 Elf,s1 Rat" && brief("4 Elf\nSB: 2 Rat") === "m4 Elf,s2 Rat");
      ok("import: Moxfield's and Archidekt's tables", I.asList('"Count","Tradelist Count","Name","Edition","Foil","Collector Number"\n"2","2","Elf","fdn","foil","2"\n"1","1","Rat","fdn","","3"') === "2 Elf (fdn) 2 *F*\n1 Rat (fdn) 3" && brief(I.asList('Quantity,Name,Finish,Edition Name,Edition Code,Collector Number,Categories\n1,Boss,Foil,Foundations,fdn,7,Commander\n1,Elf,Normal,Foundations,fdn,2,"Ramp,Creature"\n1,Rat,Normal,Foundations,fdn,3,Maybeboard')) === "c1 Boss*,m1 Elf,s1 Rat" && I.asList("Quantity,Name,Edition\n1,Elf,Foundations Jumpstart") === "1 Elf");
      {
        const { bossOf, joined } = await import("../src/lib/brew"), L = "Legendary Creature — Elf", rest = Array.from({ length: 60 }, (_, i) => bc(`Card ${String(i).padStart(2, "0")}`, { ci: "G" })), boss = bc("Zed Boss", { type: L, ci: "BG" }), early = bc("Abe Boss", { type: L, ci: "BG" }), name = (l: Parameters<typeof bossOf>[0], alone: string[] = []) => bossOf(l, alone)?.name ?? "";
        ok("import: the commander is the first card when nothing says so", name([boss, ...rest]) === "Zed Boss" && name([early, ...rest]) === "Abe Boss" && name([...rest, boss], ["zed boss"]) === "Zed Boss");
        ok("import: and nobody when it isn't clear", !name([early, ...rest, boss]) && !name([bc("Zed Boss", { type: L, ci: "B" }), ...rest]) && !name(rest) && !name([boss, ...rest.slice(0, 20)]) && !name([{ ...early, board: "commander" }, boss, ...rest]) && !name([]));
        const two = joined([bc("Forest", { qty: 5, type: "Basic Land — Forest" }), bc("Forest", { qty: 3, type: "Basic Land — Forest" }), bc("Elf", { board: "sideboard" }), bc("Elf", { board: "sideboard" }), bc("Elf")], "Commander");
        ok("import: a card named twice is there once", two.map(c => `${c.board[0]}${c.qty} ${c.name}`).join() === "m8 Forest,s1 Elf,m1 Elf" && joined([bc("Elf", { qty: 2 }), bc("Elf", { qty: 2 })], "Modern")[0].qty === 4);
      }
      ok("import: a file's name becomes the deck's", I.nameFrom("Krenko_goblins (2).txt") === "Krenko goblins" && I.nameFrom("Mr. Foxglove.txt") === "Mr. Foxglove");
      ok("import: links are told from lists", I.linkIn("My deck\nhttps://archidekt.com/decks/123/x") === "https://archidekt.com/decks/123/x" && I.linkIn("archidekt.com/decks/5") === "archidekt.com/decks/5" && I.linkIn("1 Elf\n1 Rat") === null && I.linkHelp("https://archidekt.com/decks/1") === null && /Export/.test(I.linkHelp("https://manabox.app/decks/abc")!) && /Export/.test(I.linkHelp("https://moxfield.com/decks/x")!) && !!I.linkHelp("https://example.com"));
      const { GET, POST } = await import("../src/app/share/deck/route"), form = new FormData(); form.append("decks", new File(["1 Elf\n</script><script>alert(1)"], "My_deck.txt", { type: "text/plain" }));
      const html = await (await POST(new Request("http://x/share/deck", { method: "POST", body: form }))).text(), bare = await POST(new Request("http://x/share/deck", { method: "POST", body: "nonsense" }));
      ok("import: what a phone shares is handed to the page, and can't run there", html.includes("ccs-shared-decks") && html.includes('"name":"My deck"') && html.split("</script>").length === 2 && html.includes("/decks/brew?shared=1") && bare.status === 200 && GET().headers.get("location") === "/decks/brew");
    }

    // Upgrades: what to take out for what
    {
      const { bestFor, swapped, upgradesFor } = await import("../src/lib/upgrades");
      const dull = Array.from({ length: 20 }, (_, i) => `Dull ${i}`), drawn = Array.from({ length: 14 }, (_, i) => `Draws ${i}`), more = Array.from({ length: 60 }, (_, i) => line(`Other ${i}`, "", "", "", "C", 1));
      const f = readFacts({ kinds: { t: "Tokens" }, types: ["Elf"], commanders: ["Elf Boss|t|0"], cards: [line("Elf Boss", "BG", "", "0"), ...dull.map(n => line(n, "G", "", "", "C", 3)), ...drawn.map(n => line(n, "G", "D", "", "C", 6)), ...more,
        line("Rocky", "", "R", "", "", 14), line("Elf Star", "G", "t", "0", "C", 16), line("Red Star", "R", "t", "0", "C", 30), line("Unplayed Elf", "G", "t", "0", "C", 2), line("The One Ring", "", "D", "", "", 31), line("Good Ramp", "", "R", "", "", 28), line("Good Draw", "G", "D", "", "", 28), line("Better Dual", "BG", "P", "", "L", 26), line("Slow Dual", "BG", "P", "", "L", 8), line("Elf Hall", "", "P", "*", "L", 25), line("Swampy", "", "P", "", "L", 30), line("Forest", "G", "", "", "B")] });
      const lands = landColors([{ kind: "land", cards: [{ n: "Swampy", colors: "UR" }] }]);
      const full = [bc("Elf Boss", { board: "commander" }), ...dull.map(n => bc(n)), ...drawn.map(n => bc(n, { tags: ["Card Draw"] })), bc("Rocky", { tags: ["Ramp"] }), bc("Slow Dual", { type: "Land" }), bc("Forest", { type: "Basic Land — Forest", qty: 36 })], from = f.names;
      const u = upgradesFor(full, f, lands, { from }), ins = u.map(x => x.add), outs = u.map(x => x.out.name);
      ok("upgrades: what is better goes in, in the right colors", ["Elf Star", "Good Ramp", "Good Draw", "Better Dual"].every(n => ins.includes(n)) && !ins.some(n => ["Red Star", "Swampy", "Unplayed Elf", "Forest", "The One Ring", "Elf Boss"].includes(n)), ins.join());
      ok("upgrades: each card once, never the commander, lands for lands", new Set(ins).size === ins.length && new Set(outs).size === outs.length && !outs.includes("Elf Boss") && u.every(x => x.land === /Land/.test(x.out.type)) && u.find(x => x.add === "Better Dual")!.out.name === "Slow Dual", outs.join());
      ok("upgrades: the only ramp isn't cut for something else", !outs.includes("Rocky") && !upgradesFor(full, f, lands, { from: ["Elf Star"], keep: new Set([...dull, ...drawn].map(n => n.toLowerCase())) }).length);
      ok("upgrades: says why, with the deck's own numbers", u.find(x => x.add === "Good Ramp")!.whyAdd[0] === "Ramp: the deck has 1, most have about 10" && u.find(x => x.add === "Elf Star")!.whyAdd.join().startsWith("Goes with Elf Boss: ") && u.some(x => x.whyOut.includes("Card draw: the deck has 14, most have about 10")) && u.every(x => x.whyOut.length && x.whyAdd.length), JSON.stringify(u.map(x => [x.out.name, x.whyOut, x.add, x.whyAdd])));
      const held = upgradesFor(full.map(c => (c.name === outs[0] ? { ...c, key: true } : c)), f, lands, { from, keep: new Set([outs[1].toLowerCase()]), no: new Set(["elf star"]), changers: true });
      ok("upgrades: key cards and kept ones stay, unwanted ones stay out, Game Changers when asked", !held.some(x => x.out.name === outs[0] || x.out.name === outs[1] || x.add === "Elf Star") && held.some(x => x.add === "The One Ring"), held.map(x => `${x.out.name}>${x.add}`).join());
      ok("upgrades: nothing without a commander it knows, or with nothing better", !upgradesFor(full.slice(1), f, lands, { from }).length && !upgradesFor(full, f, lands, { from: ["Other 1", "Dull 1"] }).length);
      const list = bestFor(full, f, lands, { from });
      ok("upgrades: the ones to price are the ones it would pick", u.every(x => list.includes(x.add)) && !list.includes("Red Star") && list.length <= 165);
      const after = swapped(full, full.at(-1)!, bc("Better Dual", { type: "Land" }), "Commander");
      ok("upgrades: a swap keeps the size", br.tally(after).size === br.tally(full).size && after.find(c => c.name === "Forest")!.qty === 35 && after.some(c => c.name === "Better Dual"));
    }

    // A deck's history
    {
      const { deckChange, nothing } = await import("../src/lib/deckHistory"), H = await import("../src/lib/server/deckHistory"), { commit, getDoc } = await import("../src/lib/server/firestore");
      type D = import("../src/lib/decks").Deck;
      const c = (name: string, qty = 1, more = {}) => ({ qty, name, board: "main" as const, type: "Creature", cmc: 1, printing: uuid(1), ...more }), one: D = { id: "hist", name: "Hist", format: "Commander", thumbnail: "", colors: [], commander: "A", cards: [c("A", 1, { board: "commander" }), c("B"), c("Forest", 5)], description: "old" };
      const two: D = { ...one, description: "new", cards: [c("A", 1, { board: "commander" }), c("Forest", 4, { printing: uuid(2) }), c("C", 1, { tags: ["Ramp"] })] }, d = deckChange(one, two);
      ok("history: says what went in and out, and what else", d.added.map(x => `${x.qty} ${x.name}`).join() === "1 C" && d.cut.map(x => `${x.qty} ${x.name}`).join() === "1 B,1 Forest" && d.reprinted.join() === "Forest" && d.also.join() === "description" && nothing(deckChange(one, structuredClone(one))), JSON.stringify(d));
      const kept = () => [...docs.keys()].filter(k => k.startsWith("decks/hist/history/")).length, write = async (x: D) => { const { id, ...data } = x; await commit([{ set: `decks/${id}`, data: data as Record<string, unknown> }]); };
      ok("history: nothing to keep of a new deck", !(await H.keepNow("hist", "Edited")) && kept() === 0);
      await write(one); await H.keepNow("hist", "Edited"); await write(two); await new Promise(r => setTimeout(r, 3)); await H.keepNow("hist", "Edited"); await write({ ...two, apart: "2026-12-30" });
      const v = await H.versionsOf("hist");
      ok("history: a save that changed nothing isn't listed", kept() === 2 && v.versions.length === 1 && v.versions[0].app === "" && v.versions[0].did.added[0].name === "C" && v.versions[0].back.added.map(x => x.name).join() === "B,Forest", JSON.stringify(v));
      await H.restoreVersion("hist", v.versions[0].id, H.SITE_APP);
      const back = (await getDoc<D>("decks/hist"))!.data, v2 = await H.versionsOf("hist");
      ok("history: going back is the earlier deck, still taken apart, and can be taken back", back.cards.length === 3 && back.cards[1].name === "B" && back.description === "old" && back.apart === "2026-12-30" && v2.versions[0].action === "Restored an earlier version" && v2.versions[0].back.added[0].name === "C", JSON.stringify(back));
      await H.keepNow("hist", "Deleted"); await commit([{ delete: "decks/hist" }]);
      const gone = await H.versionsOf("hist");
      ok("history: a deleted deck is still known", gone.gone && gone.name === "Hist" && gone.versions[0].action === "Deleted" && !!(await H.restoreVersion("hist", gone.versions[0].id, H.SITE_APP)) && !!(await getDoc("decks/hist")));
      ok("history: no version, nothing done", (await H.restoreVersion("hist", "none", H.SITE_APP)) === null);
      for (let i = 0; i < 33; i++) { docs.set(`decks/hist/history/1000-${i}`, { ...docs.get([...docs.keys()].find(k => k.startsWith("decks/hist/history/"))!)!, name: `projects/cardcaptorstuart/databases/(default)/documents/decks/hist/history/1000-${i}` }); }
      await H.keepNow("hist", "Edited");
      ok("history: the last 30 are kept", kept() === H.KEEP_VERSIONS);
      const asked = await Promise.all([fetch(`${SITE}/api/deck-history?deck=hist`), ...[{ deck: "hist", keep: "edit" }, { deck: "hist", back: "x" }].map(b => fetch(`${SITE}/api/deck-history`, { method: "POST", headers: { Authorization: "Bearer x.y.z" }, body: JSON.stringify(b) }))]);
      ok("history: strangers can't see it or go back", asked.every(r => r.status === 403) && kept() === H.KEEP_VERSIONS);
    }

    // Taking a deck apart
    const sets = { hob: { n: "The Hobbit" }, fdn: { n: "Foundations" }, zzz: { n: "Nowhere" } }, d = bin("Dragons", "deck", [card(1, 2, { s: "hob", sn: "The Hobbit", p: 3 }), card(2, 1), card(3, 1, { s: "zzz", sn: "Nowhere" })]);
    const shelves = [bin("Hobbit", "binder", [card(9, 5, { s: "hob", sn: "The Hobbit" }), card(1, 1, { s: "hob", sn: "The Hobbit" })]), bin("Foundations", "binder", [card(8, 4)]), d];
    const apart = (to: Parameters<typeof apartPiles>[2]) => { const piles = apartPiles(d, shelves, to), ops = putAwayOps(piles, shelves), last = ops.findLast(o => o.op === "move") as { to: string }; return applyOps(shelves, [...ops, { op: "delete", id: "dragons", moveTo: last.to }]); };
    const has = (m: Map<string, CollectionBinder>) => [...m.values()].map(b => `${b.binder}:${countOf(b.cards)}`).sort().join(), bySet = apart({ sets, rules: START_RULES });
    ok("taking apart: each card to its set's binder, the rest to Unsorted", has(bySet) === "Foundations:5,Hobbit:8,Unsorted:1", has(bySet));
    ok("taking apart: nothing lost, and what was paid stays", bySet.get("hobbit")!.cards.some(c => c.p === 3 && c.q === 2) && has(apart("pile")) === "Foundations:4,Hobbit:6,Unsorted:4" && has(apart({ id: "foundations" })) === "Foundations:8,Hobbit:6");
    ok("taking apart: then its cards are free", br.stockOf(br.shelfOf([...bySet.values()], "x"), "Card 2")!.free === 1 && br.stockOf(br.shelfOf(shelves, "x"), "Card 2")!.free === 0);
  }

  // --- The pull list ---
  {
    const { NO_PULL, byBinder, othersOf, planPull, pullOps, pullable, pulled } = await import("../src/lib/pull");
    const bin = (id: string, kind: string, cards: CollectionCard[]): CollectionBinder => ({ id, binder: id, kind, cards, rev: 0 }), at = (n: string, id: number, q = 1, more: Partial<CollectionCard> = {}) => card(id, q, { n, ...more });
    const c = (name: string, more: object = {}) => ({ name, qty: 1, board: "main" as const, type: "", cmc: 0, ...more });
    const shelves = [
      bin("Big", "binder", [at("Ring", 1, 1, { cn: "20" }), at("Elf", 2, 1, { cn: "3" }), at("Bolt", 3, 3, { cn: "100" }), at("Bolt", 3, 1, { f: "foil" }), at("Face // Back", 4, 1, { cn: "7", s: "hob" })]),
      bin("Small", "binder", [at("Ring", 11), at("Elf", 12), at("Only", 13)]), bin("Trade", "binder", [at("Lone", 14), at("Ring", 15)]),
      bin("Mine", "deck", [at("Here", 16), at("Proxy", 17, 1, { proxy: true })]), bin("Other", "deck", [at("Taken", 18)]), bin("Wish", "list", [at("Taken", 18)]),
    ];
    const list = [c("Ring", { printing: uuid(11) }), c("Elf", { printing: uuid(99) }), c("Bolt", { qty: 4, printing: uuid(3) }), c("Face"), c("Lone"), c("Here"), c("Proxy"), c("Taken"), c("Forest", { qty: 9 })];
    const plan = planPull(list, shelves, "mine", NO_PULL, ["Trade"]), show = (p: typeof plan) => p.rows.map(r => `${r.from}:${r.q} ${r.card.n}${r.card.f ? "f" : ""}`).sort().join();
    ok("pull list: the printing on the list, then copies from binders that are open anyway", show(plan) === "Big:1 Boltf,Big:1 Elf,Big:1 Face // Back,Big:3 Bolt,Small:1 Ring,Trade:1 Lone" && plan.here === 2, show(plan));
    ok("pull list: what is in another deck isn't free, and basic lands are only counted", JSON.stringify(plan.missing) === '[{"name":"Taken","q":1,"decks":["Other"]}]' && JSON.stringify(plan.basics) === '[{"name":"Forest","q":9}]');
    const elf = plan.rows.find(r => r.card.n === "Elf")!, more = othersOf(elf, shelves), swapped = planPull(list, shelves, "mine", { ...NO_PULL, pick: { elf: more[0].at } }, ["Trade"]);
    ok("pull list: another copy can be taken", more.length === 1 && more[0].binder === "Small" && show(swapped).includes("Small:1 Elf") && !show(swapped).includes("Big:1 Elf"));
    const ring = plan.rows.find(r => r.card.n === "Ring")!, lost = planPull(list, shelves, "mine", { ...NO_PULL, lost: [ring.at, elf.at, more[0].at] }, ["Trade"]);
    ok("pull list: goes around a card that isn't there", show(lost).includes("Big:1 Ring") && !show(lost).includes("Elf") && lost.missing.some(m => m.name === "Elf"));
    // The deck's list changes after some cards are out
    const later = planPull(list.map(x => (x.name === "Ring" ? { ...x, printing: uuid(1) } : x)), shelves, "mine", { ...NO_PULL, got: { [ring.at]: 1 } }, ["Trade"]);
    ok("pull list: a card that is out stays on it", show(later).includes("Small:1 Ring") && !show(later).includes("Big:1 Ring"));
    const by = byBinder(plan.rows, shelves, (a, b) => Number(a.cn) - Number(b.cn));
    ok("pull list: by binder and set, in filing order", by.map(b => `${b.binder.id}${b.q}`).join() === "Big6,Small1,Trade1" && by[0].sets.map(s => s.rows.map(r => r.card.n).join("+")).join() === "Bolt+Elf+Bolt,Face // Back", JSON.stringify(by.map(b => b.sets.map(s => s.rows.map(r => r.card.n)))));
    const out = pulled(plan.rows, { [ring.at]: 1, [plan.rows.find(r => r.card.n === "Bolt" && !r.card.f)!.at]: 2, gone: 4 }), after = applyOps(shelves, pullOps(out, { id: "Mine", name: "Mine" }, shelves));
    ok("pull list: only what is out moves", after.get("Mine")!.cards.map(x => `${x.q} ${x.n}`).sort().join() === "1 Here,1 Proxy,1 Ring,2 Bolt" && countOf(after.get("Big")!.cards) === 5 && !after.get("Small")!.cards.some(x => x.n === "Ring"), JSON.stringify(after.get("Mine")!.cards.map(x => `${x.q} ${x.n}`)));
    const fresh = applyOps(shelves, pullOps(out, { name: "Brand new", kind: "deck" }, shelves));
    ok("pull list: a deck without a place gets one", fresh.get("brand-new")?.kind === "deck" && countOf(fresh.get("brand-new")!.cards) === 3);
    ok("pull list: a maybeboard stays home, a sideboard comes along", pullable({ format: "Commander", cards: [c("A"), c("B", { board: "sideboard" })] } as never).length === 1 && pullable({ format: "Modern", cards: [c("A"), c("B", { board: "sideboard" })] } as never).length === 2);
  }

  // --- The trade binder: only what the owner put there ---
  {
    const { findOwn, forSale, kingdomList, kingdomTakes, tradeOps } = await import("../src/lib/sell"), { kingdomBuys } = await import("../src/lib/storePrices"), { heldBy } = await import("../src/lib/deckPlaces");
    const bin = (id: string, kind: string, cards: CollectionCard[]): CollectionBinder => ({ id, binder: id, kind, cards, rev: 0 }), at = (n: string, id: number, q = 1, more: Partial<CollectionCard> = {}) => card(id, q, { n, ...more });
    const usd: Record<string, number> = { [uuid(1)]: 10, [uuid(2)]: 3, [uuid(3)]: 0.1 }, price = (c: CollectionCard) => (c.id in usd ? usd[c.id] : null), rules = { homes: {} };
    const shelves = [bin("Box", "binder", [at("Bolt", 1, 30), at("Big Bolt", 2, 4), at("Chaff", 3, 90), at("Bolt", 4, 9, { proxy: true })]), bin("Trade", "binder", [at("Chaff", 3), at("Bolt", 1, 3), at("Bolt", 2, 3), at("Bolt", 4, 1, { proxy: true })]), bin("Deck", "deck", [at("Bolt", 1, 9)]), bin("Wish", "list", [at("Bolt", 1, 9)])];
    const list = forSale(shelves, rules, price), show = (l: typeof list) => l.map(x => `${x.q} ${x.card.n} ${x.from}`).join();
    ok("trade binder: only what is in it, dearest first, however many copies there are elsewhere", show(list) === "3 Bolt Trade,3 Bolt Trade,1 Chaff Trade" && list[0].each === 10, show(list));
    ok("trade binder: nothing without one", forSale(shelves.filter(b => b.id !== "Trade"), rules, price).length === 0);
    ok("trade binder: cards to add are found by name, not in decks, lists or the trade binder", show(findOwn(shelves, rules, "bolt")) === "30 Bolt Box,4 Big Bolt Box" && show(findOwn(shelves, rules, "bolt big")) === "4 Big Bolt Box" && findOwn(shelves, rules, "b").length === 0);
    const one = findOwn(shelves, rules, "bolt")[0], put = tradeOps([{ from: one.from, key: one.key, q: 1 }, { from: "Trade", key: list[0].key, q: 1 }], shelves, rules), after = applyOps(shelves, put.ops), n = (m: Map<string, CollectionBinder>, id: string) => countOf(m.get(id)!.cards);
    ok("trade binder: one tap moves one copy and nothing else", put.name === "Trade" && put.ops.length === 1 && n(after, "Trade") === 9 && n(after, "Box") === 132 && n(after, "Deck") === 9 && n(after, "Wish") === 9);
    const bare = shelves.filter(b => b.id !== "Trade"), first = tradeOps([{ from: one.from, key: one.key, q: 2 }], bare, rules), made = applyOps(bare, first.ops);
    ok("trade binder: the first card makes it", first.ops[0].op === "create" && [...made.values()].some(b => b.binder === "Trade" && countOf(b.cards) === 2));
    ok("trade binder: nothing picked, nothing done", tradeOps([], shelves, rules).ops.length === 0 && tradeOps([{ from: "Trade", key: list[0].key, q: 1 }], shelves, rules).ops.length === 0);
    const rows = { [uuid(1)]: [12, null, null, 6, 0, 0, 2, 0, 0], [uuid(2)]: [4, 8, null, 1, 3, 0] };
    const takes = kingdomTakes([...list, { ...list[1], at: "x", card: at("Bolt", 2, 1, { l: "ja" }) }], rows);
    ok("trade binder: Card Kingdom takes only as many as it wants, and only English", [...takes.values()].map(t => `${t.q}x${t.each}`).join() === "2x6,3x1" && !takes.has("x"), JSON.stringify([...takes]));
    ok("how many it wants is unknown in older prices", kingdomBuys(rows, at("Bolt", 1)) === 2 && kingdomBuys(rows, at("Bolt", 1, 1, { f: "foil" })) === 0 && kingdomBuys(rows, at("Bolt", 2)) === Infinity && kingdomBuys(null, at("Bolt", 1)) === 0);
    const file = kingdomList(list, kingdomTakes(list, rows), { [uuid(1)]: 'Bolt, "Big"|Set, The' });
    ok("trade binder: its list has its own names, quoted where needed", file.text === 'title,edition,foil,quantity\n"Bolt, ""Big""","Set, The",0,2\nBolt,Foundations,0,3' && file.lines === 2 && file.cards === 5 && file.left === 0, file.text);
    const deck = (id: string, more: object = {}) => ({ id, name: id, format: "Commander", cards: [], thumbnail: "", colors: [], made: "", at: "", ...more }) as never;
    ok("a deck being built holds its cards, once", heldBy([deck("a"), deck("b", { apart: "2026-12-31" })], [deck("x", { deckId: "a" }), deck("y", { deckId: "b" }), deck("z")]).map(d => d.id).join() === "a,b,y,z");
  }

  // --- A deck's cards ---
  const { findCopies } = await import("../src/lib/deckCopies");
  const b = (id: string, kind: string, cards: CollectionCard[]): CollectionBinder => ({ id, binder: id, kind, cards, rev: 0 });
  const shelf = [b("Box", "binder", [card(1, 1), card(1, 2, { f: "foil" }), card(2, 1, { n: "Front // Back" }), card(3, 1, { proxy: true })]), b("Elves", "deck", [card(1, 5), card(4, 1)]), b("Goblins", "deck", [card(4, 1)]), b("Wish", "list", [card(5, 4)])];
  const needs = [{ name: "Card 1", qty: 2, id: uuid(1), foil: true }, { name: "Front", qty: 1 }, { name: "Card 3", qty: 1 }, { name: "Card 4", qty: 2 }, { name: "Card 5", qty: 1 }, { name: "Card 1", qty: 2 }];
  const plain = findCopies(needs, shelf, "goblins", { exact: false, otherDecks: false });
  ok("takes the deck's own printing and finish first", plain[0].picks.length === 1 && plain[0].picks[0].key === rowKey(card(1, 0, { f: "foil" })) && plain[0].picks[0].q === 2);
  ok("knows a two-faced card by its front", plain[1].missing === 0);
  ok("proxies and lists don't count", plain[2].missing === 1 && plain[4].missing === 1);
  ok("counts what is already in the deck", plain[3].here === 1 && plain[3].missing === 1);
  ok("never uses a copy twice", plain[5].picks.reduce((n, p) => n + p.q, 0) === 1 && plain[5].missing === 1);
  const wide = findCopies(needs, shelf, "goblins", { exact: false, otherDecks: true });
  ok("looks in other decks when asked", wide[3].picks[0].from === "Elves" && wide[5].missing === 0);
  ok("exact means exact", findCopies([{ name: "Card 1", qty: 3, id: uuid(1), foil: true }], shelf, "x", { exact: true, otherDecks: true })[0].missing === 1);
} catch (e) { ok("ran to the end", false, e instanceof Error ? e.stack : String(e)); }
finish();
