// End-to-end test of the content warnings: the right cards for a box, a deck and a fixed product,
// and no pretending a set was checked when it wasn't. Nothing real is touched.
//   npm run build && npm run test:content-notes
import { readdirSync, readFileSync } from "node:fs";
import { SITE, docs, finish, ok, put, ready } from "./test-site.mjs";
import type { ContentNotes } from "../src/lib/contentNotes";

try {
  await ready();
  const index = JSON.parse(readFileSync("data/content-notes.json", "utf8")) as { topics: { id: string }[]; sets: Record<string, Record<string, string[]>>; cards: Record<string, [string, number[]]> };
  const topics = JSON.parse(readFileSync("data/content-topics.json", "utf8")) as { topics: { id: string }[]; hide: Record<string, Record<string, string>> };
  const look = async (query: string) => {
    const r = await fetch(`${SITE}/api/content-notes?${query}`);
    return { status: r.status, cache: r.headers.get("cache-control") ?? "", ...(await r.json() as ContentNotes & { error?: string }) };
  };
  const has = (n: ContentNotes, topic: string, card: string) => !!n.warnings?.find(w => w.id === topic)?.cards.includes(card);
  const text = (stringValue: string) => ({ stringValue });
  const box = (id: string, type: string, setCode: string) => put(`playBoxes/${id}`, { name: text(id), type: text(type), setCode: text(setCode) });
  const deck = (id: string, cards: Record<string, string>[]) => put(`decks/${id}`, { name: text(id), cards: { arrayValue: { values: cards.map(c => ({ mapValue: { fields: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, text(v)])) } })) } } });

  // --- The index ---
  ok("the index was made from these topics", JSON.stringify(index.topics.map(t => t.id)) === JSON.stringify(topics.topics.map(t => t.id)));
  ok("every ruled-out topic is a real one", Object.keys(topics.hide).every(id => topics.topics.some(t => t.id === id)));

  ok("every fixed product is in the index", ["j25", "fdn-beginner"].every(p => Object.hasOwn((index as unknown as { products: object }).products, p)));
  // A traced public/ file makes App Hosting skip copying the rest of public/ (every image went missing)
  const traced = readdirSync(".next/server", { recursive: true, encoding: "utf8" }).filter(f => f.endsWith(".nft.json"))
    .flatMap(f => (JSON.parse(readFileSync(`.next/server/${f}`, "utf8")) as { files: string[] }).files.filter(t => /(^|\/)public\//.test(t)).map(t => `${f}: ${t}`));
  ok("no server code reads public/", traced.length === 0, traced.join("\n"));

  // --- Every real box and deck ---
  for (const key of docs.keys()) {
    const [kind, id] = key.split("/"), n = await look(`${kind === "decks" ? "deck" : "box"}=${id}`);
    ok(`${key} is checked`, n.status === 200 && n.checked, JSON.stringify(n));
    ok(`${key} has no empty or repeated entries`, n.warnings?.every(w => w.label && w.cards.length && w.cards.every(Boolean) && new Set(w.cards).size === w.cards.length));
  }

  // --- A box's packs ---
  box("zz-fdn", "Play Booster Box", "FDN");
  const fdn = await look("box=zz-fdn");
  ok("a set's own cards", has(fdn, "spiders", "Treetop Snarespinner") && has(fdn, "rats", "Burglar Rat"));
  ok("topics in order, most serious first", JSON.stringify(fdn.warnings.map(w => w.id)) === JSON.stringify(topics.topics.map(t => t.id).filter(t => fdn.warnings.some(w => w.id === t))));
  ok("cached for an hour", fdn.cache.includes("s-maxage=3600"), fdn.cache);
  box("zz-fin", "Play Booster Box", "fin");
  ok("a bonus sheet's cards, and a code typed in lower case", has(await look("box=zz-fin"), "guns", "Counterspell"));
  ok("art ruled out by eye is left out", !has(fdn, "guns", "Kellan, Planar Trailblazer"));
  box("zz-beginner", "Beginner Box", "FDN");
  const beginner = await look("box=zz-beginner");
  ok("a fixed product counts its own cards, not the set's", beginner.checked && !has(beginner, "rats", "Burglar Rat"));
  box("zz-j25", "Jumpstart Cube", "J25");
  ok("a Jumpstart cube", has(await look("box=zz-j25"), "rats", "Typhoid Rats"));
  box("zz-two", "Play Booster Box", "FDN, TDM");
  const two = await look("box=zz-two");
  ok("a box of two sets has both", has(two, "rats", "Burglar Rat") && has(two, "snakes", "Lasyd Prowler"));
  for (const code of ["ZZZ", "", "constructor"]) {
    box("zz-unknown", "Play Booster Box", code);
    const n = await look("box=zz-unknown");
    ok(`a set never checked says so (${code || "none"})`, n.status === 200 && n.checked === false && !n.warnings.length);
  }

  // --- A deck's printings ---
  const spider = Object.entries(index.cards).find(([, [, about]]) => about.includes(index.topics.findIndex(t => t.id === "spiders")))!;
  const clean = "00000000-0000-4000-8000-000000000000", image = (id: string) => `https://cards.scryfall.io/normal/front/0/0/${id}.jpg?1`;
  deck("zz-deck", [{ name: "A", image: image(spider[0]) }, { name: "B", image: image(clean) }, { name: "C" }]);
  const d = await look("deck=zz-deck&v=1");
  ok("by the picture the deck shows", has(d, "spiders", spider[1][0]), JSON.stringify(d));
  deck("zz-deck", [{ name: "A", printing: spider[0] }]);
  ok("by its saved printing without one", has(await look("deck=zz-deck&v=2"), "spiders", spider[1][0]));
  deck("zz-deck", [{ name: "B", image: image(clean) }]);
  const none = await look("deck=zz-deck&v=3");
  ok("nothing found is said as checked", none.checked && none.warnings.length === 0);

  // --- Bad requests ---
  ok("no such box", (await look("box=zz-nothing")).status === 404);
  ok("no such deck", (await look("deck=zz-nothing")).status === 404);
  for (const q of ["", "box=", "box=../users/x", "deck=a%2Fb"]) ok(`refuses "${q}"`, (await look(q)).status === 400);
} catch (e) {
  ok("the test ran to the end", false, e instanceof Error ? e.stack : String(e));
}
finish();
