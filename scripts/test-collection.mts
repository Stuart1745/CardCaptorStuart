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
