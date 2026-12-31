// MCP tools that change the owner's card collection. Each change is kept with the binders as they were
// (../collectionHistory.ts), so undo_collection_change, or the Collection page, can take it back.
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { CollectionError, CONDITIONS, LANGUAGES, isList, newBinderId, type CardChange, type CollectionBinder, type CollectionCard, type CollectionOp } from "@/lib/collection";
import { binderNamed, describeCard, pickCards, type Picked } from "@/lib/collectionPicks";
import { askName, cardKey } from "@/lib/cardName";
import { readCollection } from "../collection";
import { appChanges, changeAs, undoAppChange } from "../collectionHistory";
import { forgetCollection } from "./cards";
import { OVERWRITE, WRITE, money, plural, text, type Caller } from "./shared";

const finish = z.enum(["normal", "foil", "etched"]), condition = z.enum(CONDITIONS), language = z.enum(Object.keys(LANGUAGES) as [string, ...string[]]);
const setCode = z.string().regex(/^[A-Za-z0-9]{2,6}$/).describe("Set code, like FDN"), number = z.string().regex(/^[A-Za-z0-9★†-]{1,12}$/).describe("Collector number");
const binder = z.string().min(1).max(100);
const wanted = z.array(z.strictObject({
  name: z.string().min(1).max(200).describe("Card name"),
  quantity: z.number().int().min(1).max(9999).optional().describe("Leave out for every matching copy"),
  set: setCode.optional(), collector_number: number.optional(), finish: finish.optional(), condition: condition.optional(),
})).min(1).max(300);
const from = binder.optional().describe("Binder or deck they are in. Leave out to look everywhere but lists");

interface Print { id: string; name: string; set: string; set_name: string; collector_number: string; rarity: string; finishes: string[]; digital?: boolean; prices?: Record<string, string | null> }
const RARITY: Record<string, string> = { common: "C", uncommon: "U", rare: "R", mythic: "M", special: "S", bonus: "B" };
type Asked = { name: string; set?: string; collector_number?: string };
const ident = (c: Asked) => (c.set && c.collector_number ? { set: c.set.toLowerCase(), collector_number: c.collector_number } : c.set ? { name: askName(c.name), set: c.set.toLowerCase() } : { name: askName(c.name) });

/** The printings some cards were asked for by. Says which can't be found, instead of leaving them out. */
async function printings(cards: Asked[]): Promise<Print[]> {
  const found: Print[] = [], ask = [...new Map(cards.map(c => [JSON.stringify(ident(c)), ident(c)])).values()];
  for (let i = 0; i < ask.length; i += 75) {
    if (i) await new Promise(r => setTimeout(r, 550));
    const res = await fetch("https://api.scryfall.com/cards/collection", { method: "POST", cache: "no-store", signal: AbortSignal.timeout(20000), headers: { "User-Agent": "CardcaptorStuart/1.0 (+https://ccs.stuartrampy.me)", Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify({ identifiers: ask.slice(i, i + 75) }) });
    if (!res.ok) throw new Error("Scryfall couldn't be reached to look the cards up. Nothing was changed; try again in a minute.");
    found.push(...(await res.json() as { data: Print[] }).data);
  }
  const wrong: string[] = [];
  const out = cards.map(c => {
    const p = found.find(f => (c.set ? f.set === c.set.toLowerCase() : true) && (c.set && c.collector_number ? f.collector_number.toLowerCase() === c.collector_number.toLowerCase() : cardKey(f.name) === cardKey(c.name)));
    if (!p) wrong.push(`${c.name}${c.set ? ` (${c.set.toUpperCase()})${c.collector_number ? ` ${c.collector_number}` : ""}` : ""}`);
    else if (cardKey(p.name) !== cardKey(c.name)) wrong.push(`${c.name} (${c.set!.toUpperCase()}) ${c.collector_number} is ${p.name}`);
    return p!;
  });
  if (wrong.length) throw new CollectionError(`Not found: ${wrong.join("; ")}. Nothing was changed; check the names and numbers.`);
  return out;
}

const listed = (l: Picked[], most = 40) => [...l.slice(0, most).map(p => `- ${p.pick.q} ${describeCard(p.card)}, from ${p.binder.binder}`), ...(l.length > most ? [`- and ${l.length - most} more`] : [])];
const count = (l: Picked[]) => l.reduce((n, p) => n + p.pick.q, 0);
/** "3 Sol Ring", or "12 cards" when there are several */
const short = (l: Picked[]) => { const names = new Set(l.map(p => p.card.n)); return names.size === 1 ? `${count(l)} ${[...names][0]}` : plural(count(l), "card"); };

export function registerCollectionEdits(server: McpServer, { uid, app }: Caller) {
  const save = async (action: string, ops: CollectionOp[], ...lines: string[]) => {
    const { id } = await changeAs(uid, app, action, ops);
    forgetCollection(uid);
    return text(`${action}.`, ...lines, `\nTo take this back: undo_collection_change with change="${id}".`);
  };
  /** A binder to put cards in: one there is, or a new one when asked for */
  const target = (binders: CollectionBinder[], name: string, create: boolean): { id: string; name: string; list: boolean; ops: CollectionOp[] } => {
    const have = binders.find(b => b.binder.trim().toLowerCase() === name.trim().toLowerCase() || b.id === name.trim());
    if (have) return { id: have.id, name: have.binder, list: isList(have), ops: [] };
    if (!create) binderNamed(binders, name); // says which there are
    const id = newBinderId(name, binders.map(b => b.id));
    return { id, name: name.trim(), list: false, ops: [{ op: "create", id, name: name.trim() }] };
  };
  const newOne = z.boolean().default(false).describe("Make the binder if there isn't one called that");

  server.registerTool("add_cards_to_collection", {
    title: "Add cards to the collection",
    description: "Add cards the owner has got to a binder, deck or list in their collection. Give set and collector_number whenever they are known: by name alone a recent printing is used, which may not be the one they hold. Only for cards the owner says they have (or wants, for a list).",
    inputSchema: z.strictObject({
      binder: binder.describe("Name of the binder, as in collection_summary"), create_binder: newOne,
      cards: z.array(z.strictObject({
        name: z.string().min(1).max(200), quantity: z.number().int().min(1).max(999).default(1), set: setCode.optional(), collector_number: number.optional(),
        finish: finish.default("normal"), condition: condition.default("near_mint"), language: language.default("en"),
        paid: z.number().min(0).max(100000).optional().describe("Paid per copy, USD. Today's price if left out"),
      })).min(1).max(300),
    }),
    annotations: WRITE,
  }, async a => {
    const half = a.cards.find(c => c.collector_number && !c.set);
    if (half) throw new Error(`${half.name}: a collector_number needs its set.`);
    const to = target(await readCollection(uid), a.binder, a.create_binder), prints = await printings(a.cards), today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    const wrong = a.cards.flatMap((c, i) => (prints[i].finishes.includes(c.finish === "normal" ? "nonfoil" : c.finish) ? [] : [`${describeCard({ n: prints[i].name, s: prints[i].set, cn: prints[i].collector_number })} comes only in ${prints[i].finishes.map(f => (f === "nonfoil" ? "normal" : f)).join(" and ")}`]));
    if (wrong.length) throw new CollectionError(`${wrong.join("; ")}. Nothing was changed.`);
    const cards = a.cards.map((c, i): CollectionCard => {
      const p = prints[i], price = p.prices?.[c.finish === "foil" ? "usd_foil" : c.finish === "etched" ? "usd_etched" : "usd"], paid = to.list ? undefined : c.paid ?? (price ? parseFloat(price) : undefined);
      return { n: p.name, s: p.set, sn: p.set_name, cn: p.collector_number, r: RARITY[p.rarity] ?? "", q: c.quantity, id: p.id, a: today, ...(c.finish !== "normal" ? { f: c.finish } : {}), ...(c.condition !== "near_mint" ? { c: c.condition } : {}), ...(c.language !== "en" ? { l: c.language } : {}), ...(paid !== undefined ? { p: paid } : {}) };
    });
    const n = cards.reduce((s, c) => s + c.q, 0), guessed = a.cards.filter(c => !c.set).length;
    return save(`Added ${cards.length === 1 ? `${n} ${cards[0].n}` : plural(n, "card")} to ${to.name}`, [...to.ops, { op: "add", to: to.id, cards }],
      ...cards.slice(0, 60).map(c => `- ${c.q} ${describeCard(c)}${c.p !== undefined ? `, ${money(c.p)} each` : ""}`), ...(cards.length > 60 ? [`- and ${cards.length - 60} more`] : []),
      ...(guessed ? [`\n${plural(guessed, "card")} had no set, so a recent printing was used. Ask the owner if that matters.`] : []));
  });

  server.registerTool("move_cards_in_collection", {
    title: "Move cards between binders",
    description: "Move cards the owner has from where they are to another binder or deck in the collection. If a description could mean several different copies, it says so and changes nothing.",
    inputSchema: z.strictObject({ cards: wanted, from, to: binder.describe("Binder or deck they go to"), create_binder: newOne }),
    annotations: OVERWRITE,
  }, async a => {
    const binders = await readCollection(uid), to = target(binders, a.to, a.create_binder), source = a.from ? binderNamed(binders, a.from) : undefined;
    if (source?.id === to.id) throw new Error("Those are the same binder.");
    if (!!source && isList(source) !== to.list) throw new Error("A list holds cards that aren't owned, so cards can't be moved between one and a binder. Add them to the binder instead.");
    if (!source && to.list) throw new Error("A list holds cards that aren't owned. Use add_cards_to_collection to put cards on it.");
    const picks = pickCards(binders.filter(b => b.id !== to.id), a.cards, source);
    return save(`Moved ${short(picks)} to ${to.name}`, [...to.ops, { op: "move", picks: picks.map(p => p.pick), to: to.id }], ...listed(picks));
  });

  server.registerTool("remove_cards_from_collection", {
    title: "Take cards out of the collection",
    description: "Take cards out of the collection because the owner sold, traded or gave them away, or they were added by mistake. Only when the owner asked for it.",
    inputSchema: z.strictObject({ cards: wanted, from }),
    annotations: OVERWRITE,
  }, async a => {
    const binders = await readCollection(uid), picks = pickCards(binders, a.cards, a.from ? binderNamed(binders, a.from) : undefined);
    return save(`Took out ${short(picks)}`, [{ op: "remove", picks: picks.map(p => p.pick) }], ...listed(picks));
  });

  server.registerTool("change_cards_in_collection", {
    title: "Correct cards in the collection",
    description: "Change what is recorded about cards the owner has: finish, condition, language, what was paid, or marks. Everything not given stays as it is. `cards` finds them as they are recorded now.",
    inputSchema: z.strictObject({
      cards: wanted, from,
      set_to: z.strictObject({
        finish: finish.optional(), condition: condition.optional(), language: language.optional(), paid: z.number().min(0).max(100000).nullable().optional().describe("Per copy, USD; null for not recorded"),
        signed: z.boolean().optional(), altered: z.boolean().optional(), misprint: z.boolean().optional(), proxy: z.boolean().optional(),
      }),
    }),
    annotations: OVERWRITE,
  }, async a => {
    const { finish: f, condition: c, language: l, paid: p, ...marks } = a.set_to;
    const set: CardChange = { ...marks, ...(f ? { f: f === "normal" ? null : f } : {}), ...(c ? { c: c === "near_mint" ? null : c } : {}), ...(l ? { l: l === "en" ? null : l } : {}), ...(p !== undefined ? { p } : {}) };
    if (!Object.keys(set).length) throw new Error("Say what to change in set_to.");
    const binders = await readCollection(uid), picks = pickCards(binders, a.cards, a.from ? binderNamed(binders, a.from) : undefined);
    if (f) {
      const prints = await printings(picks.map(x => ({ name: x.card.n, set: x.card.s, collector_number: x.card.cn }))), wrong = picks.filter((_, i) => !prints[i].finishes.includes(f === "normal" ? "nonfoil" : f));
      if (wrong.length) throw new CollectionError(`${wrong.map(x => describeCard({ ...x.card, f: undefined, c: undefined })).join("; ")} wasn't printed in ${f}. Nothing was changed.`);
    }
    const what = Object.entries(a.set_to).map(([k, v]) => `${k} ${v === null ? "cleared" : typeof v === "boolean" ? (v ? "yes" : "no") : String(v).replace("_", " ")}`).join(", ");
    return save(`Changed ${short(picks)}: ${what}`, [{ op: "change", picks: picks.map(x => x.pick), set }], ...listed(picks));
  });

  server.registerTool("organize_binders", {
    title: "Make, rename or delete a binder",
    description: "Make a binder, deck or list in the collection, rename one, or delete one. Deleting an owned binder needs move_cards_to, so no cards are lost with it.",
    inputSchema: z.strictObject({
      action: z.enum(["create", "rename", "delete"]), binder: z.string().trim().min(1).max(80).describe("Its name"),
      new_name: z.string().trim().min(1).max(80).optional().describe("For rename"), kind: z.enum(["binder", "deck", "list"]).default("binder").describe("For create. A list holds cards that are wanted, not owned"),
      move_cards_to: binder.optional().describe("For delete: where its cards go"),
    }),
    annotations: OVERWRITE,
  }, async a => {
    const binders = await readCollection(uid);
    if (a.action === "create") return save(`Made the ${a.kind} ${a.binder}`, [{ op: "create", id: newBinderId(a.binder, binders.map(b => b.id)), name: a.binder, kind: a.kind }]);
    const b = binderNamed(binders, a.binder), cards = b.cards.reduce((n, c) => n + c.q, 0);
    if (a.action === "rename") {
      if (!a.new_name) throw new Error("Give new_name.");
      return save(`Renamed ${b.binder} to ${a.new_name}`, [{ op: "rename", id: b.id, name: a.new_name }]);
    }
    const to = a.move_cards_to ? binderNamed(binders, a.move_cards_to) : null;
    if (!to && cards && !isList(b)) throw new Error(`${b.binder} holds ${plural(cards, "card")}. Say where they go with move_cards_to, or take them out first if the owner no longer has them.`);
    if (to && isList(to) !== isList(b)) throw new Error("Cards can't be moved between a list and a binder.");
    return save(`Deleted ${b.binder}${to && cards ? ` and moved its ${plural(cards, "card")} to ${to.binder}` : ""}`, [{ op: "delete", id: b.id, moveTo: to?.id ?? null }]);
  });

  server.registerTool("undo_collection_change", {
    title: "Undo a collection change",
    description: "Take back a change an app made to the collection. Without `change` it lists them. The newest has to be undone first when several touched the same binder. Changes made on the site itself aren't listed.",
    inputSchema: z.strictObject({ change: z.string().regex(/^[\w-]{4,40}$/).optional() }),
    annotations: OVERWRITE,
  }, async ({ change }) => {
    if (!change) {
      const kept = (await appChanges(uid)).slice(0, 30);
      return kept.length ? text("Newest first.", "", ...kept.map(c => `- ${c.id}: ${c.action} (${c.app}, ${new Date(c.at).toLocaleString("en-US", { timeZone: "America/Chicago", dateStyle: "medium", timeStyle: "short" })} Central)${c.undone ? ", undone" : ""}`)) : text("No app has changed the collection.");
    }
    const { action } = await undoAppChange(uid, change);
    forgetCollection(uid);
    return text(`Undone: ${action}.`);
  });
}
