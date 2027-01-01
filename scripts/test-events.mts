// End-to-end test of events: who can see and change what, sign-ups, the waitlist, payment and
// the calendar file. Friends go through the site; the host's changes call the same functions the
// routes do, because only Google can sign the host's ID token. Nothing real is touched.
//   npm run build && npm run test:events
import { SITE, docs, finish, ok, ready } from "./test-site.mjs";
import type { EventView } from "../src/lib/events";

try {
  await ready();
  const { companionUrl, parseCompanionCode, parseVenmo, venmoUrl } = await import("../src/lib/events");
  const ev = await import("../src/lib/server/events");
  const host = { isHost: true, guest: null };
  const refused = async (run: () => Promise<unknown>) => { try { await run(); return ""; } catch (e) { return e instanceof ev.EventError ? e.message : `unexpected: ${e}`; } };

  /** One friend's browser: it keeps its cookie. */
  const browser = () => {
    let cookie = "";
    return async (path: string, method = "GET", body?: unknown) => {
      const r = await fetch(`${SITE}${path}`, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const set = r.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      const text = await r.text();
      let data: { event?: EventView; events?: EventView[]; error?: string } = {};
      try { data = JSON.parse(text); } catch { /* a page or the calendar file */ }
      return { status: r.status, text, set, headers: r.headers, ...data };
    };
  };

  // --- Reading what people paste ---
  ok("Companion code as typed", parseCompanionCode(" ab-c12 3 ") === "ABC123");
  ok("Companion code from its link", parseCompanionCode("https://magic.wizards.com/en/products/companion-app?shortCode=2P8Q7RN") === "2P8Q7RN");
  ok("not a Companion code", parseCompanionCode("https://evil.example/") === null && parseCompanionCode("a") === null);
  ok("Companion link", companionUrl("2P8Q7RN") === "https://magic.wizards.com/en/products/companion-app?shortCode=2P8Q7RN");
  for (const s of ["@Some-One_1", "Some-One_1", "https://venmo.com/u/Some-One_1", "venmo.com/Some-One_1?x=1", "https://account.venmo.com/u/Some-One_1"]) ok(`Venmo name from ${s}`, parseVenmo(s) === "Some-One_1", String(parseVenmo(s)));
  ok("not a Venmo name", parseVenmo("me@example.com") === null && parseVenmo("https://evil.example/x") === null);
  const pay = new URL(venmoUrl("Some-One_1", 12.5, "Draft & pizza (Sam)"));
  ok("Venmo link", pay.origin === "https://venmo.com" && pay.pathname === "/Some-One_1" && pay.searchParams.get("amount") === "12.5" && pay.searchParams.get("note") === "Draft & pizza (Sam)" && !pay.href.includes("+"));

  // --- Creating ---
  const boxId = [...docs.keys()].find(k => k.startsWith("playBoxes/"))!.split("/")[1];
  const soon = new Date(Date.now() + 3 * 86400_000).toISOString();
  const input = { title: " Draft\nnight ", kind: "Draft", startsAt: soon, timeZone: "America/Chicago", capacity: 2, price: 15, venmo: "@Some-One_1", place: "Stuart's house", address: "1 Test St; Dallas", notes: "Pizza, \nand more", boxId };
  const anyone = browser();
  ok("only the host creates", (await anyone("/api/events", "POST", input)).status === 403);
  const made = await ev.createEvent(host, input);
  const id = made.id, at = `/api/events/${id}`;
  ok("created", /^[a-z2-9]{12}$/.test(id) && made.title === "Draft night" && made.venmo === "Some-One_1" && made.box?.id === boxId && !!made.box?.name && made.address === input.address);
  for (const [what, change] of Object.entries({ "no name": { title: "  " }, "a bad date": { startsAt: "soon" }, "a bad zone": { timeZone: "Mars/Base" }, "no spots": { capacity: 0 }, "a negative price": { price: -1 }, "a bad Venmo name": { venmo: "a b" }, "another format": { kind: "Chess" } })) {
    const why = await refused(() => ev.createEvent(host, { ...input, ...change }));
    ok(`refuses ${what}`, why && !why.startsWith("unexpected"), why);
  }

  // --- What someone with only the link sees ---
  const look = await anyone(at);
  ok("the basics are open", look.event?.title === "Draft night" && look.event.price === 15 && look.event.hasAddress && look.event.place === input.place);
  ok("not the address, names, Venmo or hashes", !/1 Test St|Some-One_1|"people"|"guest"/.test(look.text), look.text);
  const page = await anyone(`/events/${id}`);
  ok("the page too", page.status === 200 && page.text.includes("Draft night") && !/1 Test St|Some-One_1/.test(page.text));
  ok("link preview", /property="og:title" content="Draft night"/.test(page.text) && /name="robots" content="noindex/.test(page.text));
  ok("nothing is cached", look.headers.get("cache-control") === "private, no-store");
  ok("unknown events", (await anyone("/api/events/abcdefghijkm")).status === 404 && (await anyone("/events/abcdefghijkm")).status === 404 && (await anyone("/api/events/..%2Fdecks")).status === 404);
  ok("a stranger's list is empty", (await anyone("/api/events")).events?.length === 0);
  for (const [m, p, b] of [["PATCH", at, { cancelled: true }], ["DELETE", at, undefined]] as const) ok(`only the host can ${m}`, (await anyone(p, m, b)).status === 403);

  // --- Signing up ---
  const sam = browser(), alex = browser(), kim = browser(), lee = browser();
  const s1 = await sam(`${at}/people`, "POST", { name: "  Sam  R " });
  ok("signs up", s1.status === 200 && s1.event?.mine?.name === "Sam R" && !s1.event.mine.waiting && s1.event.going === 1, s1.text);
  ok("cookie is locked down", /HttpOnly/.test(s1.set ?? "") && /SameSite=Lax/.test(s1.set ?? ""));
  ok("only a hash of the key is kept", !JSON.stringify([...docs]).includes(s1.set!.split(";")[0].split("=")[1]));
  ok("now sees the rest", s1.event?.address === input.address && s1.event.venmo === "Some-One_1" && s1.event.people?.length === 1);
  ok("one sign-up each", (await sam(`${at}/people`, "POST", { name: "Sam Again" })).status === 409);
  ok("no double names", (await alex(`${at}/people`, "POST", { name: "sam r" })).status === 409);
  ok("a name is needed", (await alex(`${at}/people`, "POST", { name: " " })).status === 400);
  // Three people, one spot
  const race = await Promise.all([alex(`${at}/people`, "POST", { name: "Alex" }), kim(`${at}/people`, "POST", { name: "Kim" }), lee(`${at}/people`, "POST", { name: "Lee" })]);
  ok("everyone in a rush is saved", race.every(r => r.status === 200), race.map(r => r.text).join("\n"));
  const all = ev.viewEvent((await ev.readEvent(id))!, host);
  ok("the spots hold", all.going === 2 && all.waiting === 2 && all.people?.length === 4);
  const friends = { Alex: alex, Kim: kim, Lee: lee } as Record<string, ReturnType<typeof browser>>;
  const [inName, waitName] = [all.people![1].name, all.people![2].name];
  const waiting = await friends[waitName](at);
  ok("the waitlist doesn't get the address", waiting.event?.mine?.waiting && !waiting.event.address && waiting.event.hasAddress);
  ok("no one sees who else paid", waiting.event?.people?.every(p => p.mine || p.payment === undefined));
  ok("it's on their list", (await sam("/api/events")).events?.[0]?.id === id);

  // --- Paying ---
  const samId = s1.event!.mine!.id, inId = all.people![1].id;
  ok("says they paid", (await sam(`${at}/people`, "PATCH", { person: samId, payment: "sent" })).event?.mine?.payment === "sent");
  ok("can't mark it received", (await sam(`${at}/people`, "PATCH", { person: samId, payment: "paid" })).status === 403);
  ok("not for someone else", (await sam(`${at}/people`, "PATCH", { person: inId, payment: "sent" })).status === 404 && (await sam(`${at}/people?person=${inId}`, "DELETE")).status === 404 && (await anyone(`${at}/people?person=${inId}`, "DELETE")).status === 404);
  ok("the host marks it received", (await ev.updateSignUp(host, id, { person: samId, payment: "paid" })).people?.[0].payment === "paid");
  ok("then it stays", (await sam(`${at}/people`, "PATCH", { person: samId, payment: "none" })).status === 403);
  ok("not paying", (await friends[inName](`${at}/people`, "PATCH", { person: inId, payment: "skip" })).event?.mine?.payment === "skip");

  // --- The host's changes ---
  ok("a bad code", !!(await refused(() => ev.updateEvent(host, id, { companionCode: "?" }))));
  await ev.updateEvent(host, id, { companionCode: "https://magic.wizards.com/en/products/companion-app?shortCode=2p8q7rn" });
  ok("the code reaches people with a spot", (await sam(at)).event?.companionCode === "2P8Q7RN" && !(await friends[waitName](at)).event?.companionCode && !(await anyone(at)).event?.companionCode);
  const edited = await ev.updateEvent(host, id, { details: { ...input, title: "Sealed night", kind: "Sealed", venmo: "", address: undefined, boxId: undefined } });
  ok("an edit keeps sign-ups and clears what's blank", edited.title === "Sealed night" && edited.people?.length === 4 && !edited.venmo && !edited.address && !edited.box && edited.companionCode === "2P8Q7RN", JSON.stringify(edited));
  ok("the host adds someone", (await ev.signUp(host, id, "Pat")).people?.length === 5);
  await ev.updateEvent(host, id, { details: input });

  // --- Calendar ---
  const mine = await sam(`/events/${id}/calendar`), open = await anyone(`/events/${id}/calendar`);
  ok("calendar file", mine.headers.get("content-type")?.startsWith("text/calendar") && mine.text.includes("SUMMARY:Draft night\r\n") && mine.text.replace(/\r\n /g, "").includes("LOCATION:Stuart's house\\, 1 Test St\\; Dallas\r\n") && mine.text.includes(`DTSTART:${soon.replace(/[-:]|\.\d{3}/g, "")}`), mine.text);
  ok("its lines are short enough", mine.text.split("\r\n").every(l => Buffer.byteLength(l) <= 75));
  ok("no address for others", !open.text.includes("1 Test St"));

  // --- Leaving, calling it off, deleting ---
  ok("leaving frees the spot", (await sam(`${at}/people?person=${samId}`, "DELETE")).event?.mine === undefined && (await friends[waitName](at)).event?.mine?.waiting === false);
  await ev.updateEvent(host, id, { cancelled: true });
  ok("no sign-ups once it's off", (await sam(`${at}/people`, "POST", { name: "Sam" })).status === 409);
  await ev.updateEvent(host, id, { cancelled: false });
  ok("back on", (await sam(`${at}/people`, "POST", { name: "Sam" })).status === 200);
  const past = await ev.createEvent(host, { ...input, startsAt: "2026-01-01T00:00:00Z" });
  ok("no sign-ups once it's over", (await sam(`/api/events/${past.id}/people`, "POST", { name: "Sam" })).status === 409);
  const open2 = await ev.createEvent(host, { ...input, capacity: null, price: 0 });
  ok("free, with no limit", (await kim(`/api/events/${open2.id}/people`, "POST", { name: "Kim" })).event?.capacity === null);

  // --- Picking decks and voting ---
  const decks = [...docs].filter(([k]) => k.startsWith("decks/")), podOf = (d: (typeof decks)[number][1]) => JSON.stringify(d.fields.pods ?? "");
  const POD = "Final Fantasy Precons", inPod = decks.filter(([, d]) => podOf(d).includes(POD)).map(([k]) => k.split("/")[1]), outside = decks.find(([, d]) => !podOf(d).includes(POD))![0].split("/")[1];
  const night = await ev.createEvent(host, { ...input, title: "Commander night", kind: "Commander", boxId: undefined, price: 0, capacity: 2, menu: { of: "decks", pod: POD } });
  const where = `/api/events/${night.id}`, sit = async (b: ReturnType<typeof browser>, name: string) => (await b(`${where}/people`, "POST", { name })).event!.mine!.id;
  const [a, b, c] = [browser(), browser(), browser()], [ann, bo, cy] = [await sit(a, "Ann"), await sit(b, "Bo"), await sit(c, "Cy")];
  const patch = (who: ReturnType<typeof browser>, body: unknown) => who(`${where}/people`, "PATCH", body);
  ok("the menu fits the format", night.menu?.pod === POD && !(await ev.createEvent(host, { ...input, menu: { of: "boxes" } })).menu && !(await ev.createEvent(host, { ...input, boxId: undefined, menu: { of: "decks" } })).menu);
  const menuOf = async () => JSON.parse((await anyone(`${where}/menu`)).text).items as { id: string; name: string; about: string; image?: string }[];
  const listed = await menuOf();
  ok("the menu is the pod, without decklists", listed.map(x => x.id).sort().join() === [...inPod].sort().join() && listed.every(x => x.name && x.about && x.image) && !JSON.stringify(listed).includes('"cards"'), JSON.stringify(listed[0]));
  {
    const d = docs.get(`decks/${inPod[0]}`)!;
    d.fields.apart = { stringValue: "2026-12-31" };
    ok("a deck that is taken apart is not on the menu", !(await menuOf()).some(x => x.id === inPod[0]) && (await patch(a, { person: ann, deck: { id: inPod[0] } })).status === 404);
    delete d.fields.apart;
  }
  // Two people want the same deck at the same moment
  const grab = await Promise.all([patch(a, { person: ann, deck: { id: inPod[0] } }), patch(b, { person: bo, deck: { id: inPod[0] } })]);
  ok("one person a deck", grab.map(r => r.status).sort().join() === "200,409", grab.map(r => r.text).join("\n"));
  const [won, lost, wonId, lostId] = grab[0].status === 200 ? [a, b, ann, bo] : [b, a, bo, ann];
  const seen = await lost(where);
  ok("the others see who has it", seen.event?.taken?.[0] === inPod[0] && seen.event.people?.some(p => p.deck?.id === inPod[0] && !!p.deck.name), seen.text);
  const stranger = await anyone(where);
  ok("a stranger only sees that it's taken", stranger.event?.taken?.[0] === inPod[0] && !stranger.event.people && !/Ann|"Bo"/.test(stranger.text), stranger.text);
  ok("only what's on the menu", (await patch(lost, { person: lostId, deck: { id: outside } })).status === 404 && (await patch(lost, { person: lostId, deck: { id: "../users/x" } })).status === 404);
  ok("not for someone else", (await patch(lost, { person: wonId, deck: null })).status === 404 && (await patch(anyone, { person: wonId, vote: inPod[1], on: true })).status === 404);
  ok("not from the waitlist", (await patch(c, { person: cy, deck: { id: inPod[1] } })).status === 409);
  ok("their own deck", (await patch(lost, { person: lostId, deck: { name: "  My\nKrenko " } })).event?.mine?.deck?.name === "My Krenko");
  ok("putting it back frees it", !(await patch(won, { person: wonId, deck: null })).event?.taken?.length && (await patch(lost, { person: lostId, deck: { id: inPod[0] } })).status === 200);
  ok("the host sets a pick, but not one that's taken", (await ev.pickDeck(host, night.id, { person: wonId, deck: { id: inPod[1] } })).taken?.length === 2 && /just picked/.test(await refused(() => ev.pickDeck(host, night.id, { person: wonId, deck: { id: inPod[0] } }))));
  await lost(`${where}/people?person=${lostId}`, "DELETE");
  ok("leaving frees the deck for whoever moves up", (await patch(c, { person: cy, deck: { id: inPod[0] } })).event?.mine?.deck?.id === inPod[0]);
  ok("votes count once", (await patch(c, { person: cy, vote: inPod[2], on: true })).event?.votes?.[inPod[2]] === 1 && (await patch(c, { person: cy, vote: inPod[2], on: true })).event?.votes?.[inPod[2]] === 1 && (await patch(won, { person: wonId, vote: inPod[2], on: true })).event?.votes?.[inPod[2]] === 2);
  ok("whose votes stays private", (await won(where)).event?.people?.every(p => p.mine || p.votes === undefined));
  ok("a vote can be taken back", (await patch(c, { person: cy, vote: inPod[2], on: false })).event?.votes?.[inPod[2]] === 1);
  const plain = { ...input, title: "Commander night", kind: "Commander", boxId: undefined, price: 0, capacity: 2 };
  await ev.updateEvent(host, night.id, { details: { ...plain, menu: { of: "decks" } } });
  for (const [k] of decks.slice(0, 5)) await patch(c, { person: cy, vote: k.split("/")[1], on: true });
  ok("five votes each", (await patch(c, { person: cy, vote: decks[5][0].split("/")[1], on: true })).status === 409);
  await ev.updateEvent(host, night.id, { cancelled: true });
  ok("no picks once it's off", (await patch(c, { person: cy, deck: null })).status === 409);
  await ev.updateEvent(host, night.id, { cancelled: false, details: plain });
  ok("no menu, no picks", (await patch(c, { person: cy, deck: null })).status === 409 && !(await won(where)).event?.people?.some(p => p.deck));
  await ev.updateEvent(host, night.id, { details: { ...plain, kind: "Draft", menu: { of: "boxes" } } });
  ok("the boxes are on the menu", (await menuOf()).some(x => x.id === boxId));
  ok("voting on boxes", (await patch(c, { person: cy, vote: boxId, on: true })).event?.votes?.[boxId] === 1 && (await patch(c, { person: cy, vote: inPod[0], on: true })).status === 404 && (await patch(c, { person: cy, deck: { id: inPod[0] } })).status === 409);

  await ev.deleteEvent(host, id);
  ok("deleted", (await sam(at)).status === 404 && !docs.has(`events/${id}`));

  // --- A deck being built, shared for comments ---
  {
    const sh = await import("../src/lib/server/sharedDecks"), { brewCard, packCards } = await import("../src/lib/brew"), { unread } = await import("../src/lib/sharedDeck");
    const { put } = await import("./test-site.mjs");
    const str = (stringValue: string) => ({ stringValue }), card = (name: string, more = {}) => ({ ...brewCard({ id: "aa000000-0000-4000-8000-000000000000", name, oracle_id: name, type_line: "Creature", cmc: 2, color_identity: ["G"], set: "tst", collector_number: "1" } as never), ...more });
    const save = (cards: ReturnType<typeof card>[]) => put("users/u9/brews/brew-elves-1", { name: str("Elves"), format: str("Commander"), cards: str(packCards(cards)), made: str("2026-12-01T00:00:00Z"), at: str("2026-12-31T00:00:00Z"), deckId: str("secret-deck"), skip: { arrayValue: { values: [str("turned down")] } }, stay: { arrayValue: { values: [str("staying")] } } });
    save([card("Boss", { board: "commander" }), card("Elf", { foil: true, paid: 4.5 })]);
    const visitor = browser(), other = browser(), refusedAt = async (p: Promise<{ status: number }>) => (await p).status;
    type Said = { id: string; name: string; text: string; mine?: true; owner?: true; card?: string; add?: string };
    const talk = async (who: typeof visitor, id: string, body: unknown) => { const r = await who(`/api/shared-decks/${id}`, "POST", body); return { ...r, comments: (r as unknown as { comments?: Said[] }).comments ?? [] }; };
    ok("only the owner shares, lists and stops", (await Promise.all([refusedAt(visitor("/api/shared-decks")), refusedAt(visitor("/api/shared-decks", "POST", { brew: "brew-elves-1" })), refusedAt(visitor("/api/shared-decks?brew=brew-elves-1", "DELETE"))])).join() === "403,403,403");
    ok("a deck that isn't there can't be shared", !!(await refused(() => sh.shareDeck("u9", "nope"))) && !!(await refused(() => sh.shareDeck("u9", "../x"))) && !!(await refused(() => sh.shareDeck("u1", "brew-elves-1"))));
    const s = await sh.shareDeck("u9", "brew-elves-1"), link = `/api/shared-decks/${s.id}`;
    ok("one link a deck", /^[a-z2-9]{12}$/.test(s.id) && (await sh.shareDeck("u9", "brew-elves-1")).id === s.id && (await sh.listDeckShares("u1")).length === 0);
    const seen = await visitor(link), shown = await visitor(`/decks/shared/${s.id}`), d = JSON.parse(seen.text).deck;
    ok("anyone with the link sees the deck", d?.name === "Elves" && d.cards.length === 2 && d.cards[1].name === "Elf" && d.isOwner === false && shown.status === 200 && shown.text.includes("Elves") && /noindex/.test(shown.text));
    ok("and nothing private", ![seen.text, shown.text].some(t => /secret-deck|turned down|staying|paid|"foil"|\bu9\b|brew-elves/.test(t)), seen.text);
    save([card("Boss", { board: "commander" }), card("Elf"), card("New One")]);
    ok("it shows the deck as it is now", JSON.parse((await visitor(link)).text).deck.cards.length === 3);
    const c1 = await talk(visitor, s.id, { name: " Sam\n R ", text: "Too slow.\r\n\n\n\nCut it\u0000", card: "Elf", add: "Sol Ring", owner: true, at: "1999", mine: true });
    ok("a comment about a card, with one to add", c1.status === 200 && JSON.stringify({ ...c1.comments[0], id: 0, at: 0 }) === JSON.stringify({ id: 0, name: "Sam R", text: "Too slow.\n\nCut it", at: 0, card: "Elf", add: "Sol Ring", mine: true }) && /HttpOnly/.test(c1.set ?? ""), c1.text);
    ok("no hash goes out", !/guest/.test(c1.text) && !/guest/.test((await other(link)).text));
    const c2 = await talk(other, s.id, { name: "Kim", text: "Nice" });
    ok("newest first, and only your own are yours", c2.comments.map(c => `${c.name}${c.mine ? "*" : ""}`).join() === "Kim*,Sam R");
    ok("a name and something to say are needed", (await talk(other, s.id, { text: "x" })).status === 400 && (await talk(other, s.id, { name: "Kim", text: "  " })).status === 400 && (await talk(other, s.id, { name: "Kim", text: "x".repeat(501) })).status === 400 && (await talk(other, s.id, { name: "Kim", text: 5 })).status === 400);
    ok("nobody signs as the owner", (await talk(other, s.id, { name: " stuart", text: "hi" })).status === 400);
    const mine = await sh.addComment(host, s.id, { name: "ignored", text: "Thanks" });
    ok("the owner answers under their own name", mine[0].name === "Stuart" && mine[0].owner && mine[0].mine && !mine[1].mine);
    const shares = await sh.listDeckShares("u9");
    ok("the owner is told what is new", shares[0].comments === 3 && unread(shares[0], null) === 2 && unread(shares[0], shares[0].said[0]) === 1 && unread(shares[0], "2999") === 0);
    ok("others' comments can't be removed", (await other(`${link}?comment=${c1.comments[0].id}`, "DELETE")).status === 403 && (await other(`${link}?comment=${mine[0].id}`, "DELETE")).status === 403);
    ok("your own can, and the owner removes any", JSON.parse((await visitor(`${link}?comment=${c1.comments[0].id}`, "DELETE")).text).comments.length === 2 && (await sh.removeComment(host, s.id, c2.comments[0].id)).length === 1);
    const both = await Promise.all([visitor, other, browser(), browser()].map((b, i) => talk(b, s.id, { name: `P${i}`, text: "at once" })));
    ok("four at once are all kept", both.every(r => r.status === 200) && (await sh.listDeckShares("u9"))[0].comments === 5);
    let last = 200; for (let i = 0; i < 30 && last === 200; i++) last = (await talk(other, s.id, { name: "Kim", text: `${i}` })).status;
    ok("one person can't fill it up", last === 409 && (await sh.listDeckShares("u9"))[0].said.length === 33);
    docs.delete("users/u9/brews/brew-elves-1");
    ok("a deleted deck is gone from its link", (await visitor(link)).status === 404 && (await visitor(`/decks/shared/${s.id}`)).status === 404);
    await sh.unshareDeck("u9", "brew-elves-1");
    ok("stopping deletes the link and the comments", ![...docs.keys()].some(k => k.startsWith("sharedDecks/")) && (await talk(visitor, s.id, { name: "Sam", text: "x" })).status === 404);
  }
} catch (e) {
  ok("ran to the end", false, e instanceof Error ? e.stack : String(e));
}
finish();
