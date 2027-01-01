// Events on the server. Browsers can't reach the `events` collection (firestore.rules closes it),
// so this file decides who sees and changes what:
//   the host (ADMIN_EMAILS, by Firebase ID token)  everything
//   someone with the link                           the basics, and signing up
//   someone who signed up                           also the address, who's coming, the Companion
//                                                   code, their own sign-up, and who plays which deck
// Friends don't need an account. Signing up leaves a random key in an HttpOnly cookie, and the
// event holds only its SHA-256 hash.

import { createHash, randomBytes } from "node:crypto";
import * as z from "zod/v4";
import { EVENT_HOURS, EVENT_KINDS, PAYMENTS, MOST_VOTES, eventDay, eventTime, menuFor, parseCompanionCode, parseVenmo, type EventView, type Menu, type MenuItem, type Payment, type Person, type DeckPick } from "@/lib/events";
import { deckBracket, type Deck } from "@/lib/decks";
import { ConflictError, commit, getDoc, listDocs, type Doc } from "./firestore";
import { SITE, ownerFromIdToken } from "./oauth";

interface SignUp { id: string; name: string; at: string; payment: Payment; guest?: string; deck?: DeckPick; votes?: string[] }
interface EventDoc extends Record<string, unknown> {
  title: string; kind: EventView["kind"]; startsAt: string; timeZone: string; capacity: number | null; price: number;
  venmo?: string; place?: string; address?: string; notes?: string; box?: EventView["box"]; menu?: Menu;
  companionCode?: string; cancelled?: boolean; createdAt: string; signups: SignUp[];
}

/** Who is asking. `guest` is the hash of their cookie's key. */
export interface Viewer { isHost: boolean; guest: string | null }

/** Something to tell the visitor, with the status to send. */
export class EventError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

// --- Who is asking ---

const COOKIE = "ccs_guest";
const YEAR = 365 * 24 * 60 * 60;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

const guestFromCookie = (header: string | null): string | null => {
  const key = header?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{43})(?:;|$)`))?.[1];
  return key ? hash(key) : null;
};

export async function viewerOf(headers: Headers): Promise<Viewer> {
  return { isHost: !!(await ownerFromIdToken(headers.get("authorization"))), guest: guestFromCookie(headers.get("cookie")) };
}

/** A key for someone signing up for the first time in this browser, and the cookie that carries it. */
export function newGuest(): { guest: string; cookie: string } {
  const key = randomBytes(32).toString("base64url");
  return { guest: hash(key), cookie: `${COOKIE}=${key}; Path=/; Max-Age=${YEAR}; HttpOnly; SameSite=Lax${SITE.startsWith("https:") ? "; Secure" : ""}` };
}

// --- Reading ---

export const ID = /^[a-z2-9]{12}$/;
const LETTERS = "abcdefghijkmnpqrstuvwxyz23456789";
/** An ID for a link: hard to guess, easy to read out */
export const newId = () => [...randomBytes(12)].map(b => LETTERS[b % LETTERS.length]).join("");

export async function readEvent(id: string): Promise<Doc<EventDoc> | null> {
  return ID.test(id) ? getDoc<EventDoc>(`events/${id}`) : null;
}

/** The event as this visitor may see it. */
export function viewEvent({ id, data: e }: Pick<Doc<EventDoc>, "id" | "data">, v: Viewer): EventView {
  const room = e.capacity ?? Infinity, decks = e.menu?.of === "decks";
  const people: Person[] = e.signups.map((s, i) => {
    const mine = !!v.guest && s.guest === v.guest;
    return { id: s.id, name: s.name, waiting: i >= room, ...(mine ? { mine } : {}), ...(mine || v.isHost ? { payment: s.payment } : {}),
      ...(decks && s.deck ? { deck: s.deck } : {}), ...(mine && e.menu ? { votes: s.votes ?? [] } : {}) };
  });
  const votes: Record<string, number> = {};
  if (e.menu) for (const x of e.signups.flatMap(s => s.votes ?? [])) votes[x] = (votes[x] ?? 0) + 1;
  const mine = people.find(p => p.mine);
  const going = people.filter(p => !p.waiting).length;
  return {
    id, title: e.title, kind: e.kind, startsAt: e.startsAt, timeZone: e.timeZone, capacity: e.capacity, price: e.price,
    place: e.place, notes: e.notes, box: e.box, cancelled: !!e.cancelled, hasAddress: !!e.address, going, waiting: people.length - going, isHost: v.isHost,
    ...(e.menu ? { menu: e.menu, votes } : {}), ...(decks ? { taken: people.flatMap(p => (!p.waiting && p.deck?.id) || []) } : {}),
    ...(v.isHost || mine ? { people, mine, venmo: e.venmo } : {}),
    ...(v.isHost || (mine && !mine.waiting) ? { address: e.address, companionCode: e.companionCode } : {}),
  };
}

/** The host sees every event; anyone else sees the ones they signed up for. Soonest first. */
export async function listEvents(v: Viewer): Promise<EventView[]> {
  if (!v.isHost && !v.guest) return [];
  return (await listDocs<EventDoc>("events")).map(d => viewEvent(d, v)).filter(e => v.isHost || e.mine)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

// --- Writing ---

/** Read, change and save, again if someone else saved in between. Two people can't take the last spot. */
async function change(id: string, edit: (e: EventDoc) => Partial<EventDoc>): Promise<Doc<EventDoc>> {
  for (let tries = 0; ; tries++) {
    const doc = await readEvent(id);
    if (!doc) throw new EventError("This event isn't here anymore.", 404);
    const data = edit(doc.data);
    try {
      await commit([{ patch: `events/${id}`, data, ifUpdateTime: doc.updateTime }]);
      return { ...doc, data: { ...doc.data, ...data } };
    } catch (e) {
      if (!(e instanceof ConflictError) || tries >= 7) throw e;
      await new Promise(r => setTimeout(r, 40 + Math.random() * 160));
    }
  }
}

const hostOnly = (v: Viewer) => { if (!v.isHost) throw new EventError("Only the host can do that.", 403); };
const oneLine = (s: string) => s.replace(/[\p{C}\s]+/gu, " ").trim();
const optional = (max: number) => z.string().max(max).transform(oneLine).optional().transform(s => s || undefined);

const validZone = (tz: string) => { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; } };
const Input = z.object({
  title: z.string().max(80).transform(oneLine).refine(s => s.length > 0, "Give the event a name."),
  kind: z.enum(EVENT_KINDS),
  startsAt: z.iso.datetime("Pick a date and time."),
  timeZone: z.string().max(60).refine(validZone, "That time zone isn't known."),
  capacity: z.number().int().min(1, "Leave room for at least one person.").max(64, "64 people is the most an event can hold.").nullable(),
  price: z.number().min(0).max(1000, "$1,000 is the most an event can cost.").transform(n => Math.round(n * 100) / 100),
  venmo: z.string().max(100).optional(),
  place: optional(80),
  address: optional(200),
  notes: z.string().max(2000).optional().transform(s => s?.trim() || undefined),
  boxId: z.string().regex(/^[\w-]{1,80}$/).optional(),
  menu: z.object({ of: z.enum(["decks", "boxes"]), pod: optional(60) }).optional(),
});

async function checkInput(body: unknown) {
  const r = Input.safeParse(body);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw new EventError(issue.code === "custom" || /[.]$/.test(issue.message) ? issue.message : `Check the ${String(issue.path[0] ?? "form")}: ${issue.message}`);
  }
  const { boxId, venmo: typed, menu, ...rest } = r.data;
  const venmo = typed?.trim() ? parseVenmo(typed) : undefined;
  if (venmo === null) throw new EventError("That doesn't look like a Venmo username. It's the name after the @ on your profile.");
  const box = boxId ? await getDoc<{ name: string; imageUrl?: string }>(`playBoxes/${boxId}`) : null;
  // Every field is named, so one left empty is cleared on an edit
  return { ...rest, menu: menu?.of === menuFor(rest.kind, box?.id) ? menu : undefined, place: rest.place, address: rest.address, notes: rest.notes, venmo, box: box ? { id: box.id, name: box.data.name.trim(), imageUrl: box.data.imageUrl || undefined } : undefined };
}

export async function createEvent(v: Viewer, body: unknown): Promise<EventView> {
  hostOnly(v);
  const data: EventDoc = { ...await checkInput(body), createdAt: new Date().toISOString(), signups: [] };
  const id = newId();
  await commit([{ create: `events/${id}`, data }]);
  return viewEvent({ id, data }, v);
}

/** The host's changes: the details (all of them), the Companion code, or calling it off and back on. */
export async function updateEvent(v: Viewer, id: string, body: { details?: unknown; companionCode?: unknown; cancelled?: unknown }): Promise<EventView> {
  hostOnly(v);
  const data: Partial<EventDoc> = {};
  if (body.details !== undefined) Object.assign(data, await checkInput(body.details));
  if (typeof body.companionCode === "string") {
    const code = body.companionCode.trim() ? parseCompanionCode(body.companionCode) : undefined;
    if (code === null) throw new EventError("That doesn't look like a Companion event code. Paste the code, or the link behind the QR code.");
    data.companionCode = code;
  }
  if (typeof body.cancelled === "boolean") data.cancelled = body.cancelled;
  if (!Object.keys(data).length) throw new EventError("Nothing to change.");
  return viewEvent(await change(id, e => {
    // Votes for what's no longer on the menu would still count toward each person's five
    const other = data.menu && (data.menu.of !== e.menu?.of || (data.menu.pod && data.menu.pod !== e.menu.pod));
    return other ? { ...data, signups: e.signups.map(s => ({ ...s, votes: undefined })) } : data;
  }), v);
}

export async function deleteEvent(v: Viewer, id: string): Promise<void> {
  hostOnly(v);
  if (!(await readEvent(id))) throw new EventError("This event isn't here anymore.", 404);
  await commit([{ delete: `events/${id}` }]);
}

// --- Signing up ---

const MOST_SIGNUPS = 100;

function cleanName(name: unknown, others: SignUp[]): string {
  const n = typeof name === "string" ? oneLine(name).slice(0, 40) : "";
  if (!n) throw new EventError("Type your name so people know who's coming.");
  if (others.some(s => s.name.toLowerCase() === n.toLowerCase())) {
    throw new EventError(`${n} is already on the list. If that's you, you're set. If not, add a last initial.`, 409);
  }
  return n;
}

/** Sign up. The host adds people by name; a friend signs up once per browser. */
export async function signUp(v: Viewer, id: string, name: unknown): Promise<EventView> {
  return viewEvent(await change(id, e => {
    if (!v.isHost) {
      stillOpen(e, v);
      if (e.signups.some(s => s.guest === v.guest)) throw new EventError("You're already signed up.", 409);
    }
    if (e.signups.length >= MOST_SIGNUPS) throw new EventError("The list is full.", 409);
    const s: SignUp = { id: newId(), name: cleanName(name, e.signups), at: new Date().toISOString(), payment: "none", ...(v.isHost || !v.guest ? {} : { guest: v.guest }) };
    return { signups: [...e.signups, s] };
  }), v);
}

const findSignUp = (e: EventDoc, v: Viewer, personId: unknown): SignUp => {
  const s = e.signups.find(x => x.id === personId);
  if (!s || !(v.isHost || (v.guest && s.guest === v.guest))) throw new EventError("That sign-up isn't here anymore.", 404);
  return s;
};

/** Change a name or payment. Only the host can say the money arrived, or take that back. */
export async function updateSignUp(v: Viewer, id: string, body: { person?: unknown; name?: unknown; payment?: unknown }): Promise<EventView> {
  return viewEvent(await change(id, e => {
    const s = findSignUp(e, v, body.person);
    const next = { ...s };
    if (body.name !== undefined) next.name = cleanName(body.name, e.signups.filter(x => x !== s));
    if (body.payment !== undefined) {
      const p = PAYMENTS.find(x => x === body.payment);
      if (!p) throw new EventError("That isn't a payment status.");
      if (!v.isHost && (p === "paid" || s.payment === "paid")) throw new EventError("Only the host can change that.", 403);
      next.payment = p;
    }
    return { signups: e.signups.map(x => (x === s ? next : x)) };
  }), v);
}

const MENU_ID = /^[\w-]{1,80}$/;
/** What's on the event's menu under this ID, or a refusal. */
async function onMenu(menu: Menu | undefined, of: Menu["of"] | null, id: unknown): Promise<DeckPick> {
  if (!menu || (of && menu.of !== of)) throw new EventError("There's nothing to pick for this event.", 409);
  const doc = typeof id === "string" && MENU_ID.test(id) ? await getDoc<{ name: string; pods?: string[]; apart?: string }>(`${menu.of === "decks" ? "decks" : "playBoxes"}/${id}`) : null;
  if (!doc || (menu.of === "decks" && (doc.data.apart || (menu.pod && !doc.data.pods?.includes(menu.pod))))) throw new EventError(`That ${menu.of === "decks" ? "deck" : "box"} isn't on the list for this event.`, 404);
  return { id: doc.id, name: oneLine(doc.data.name) };
}

/** Everything on the event's menu, without the decklists: a phone needs a picture and a name. */
export async function menuItems(id: string): Promise<MenuItem[]> {
  const doc = await readEvent(id), menu = doc?.data.menu;
  if (!doc) throw new EventError("This event isn't here anymore.", 404);
  if (!menu) return [];
  if (menu.of === "decks") {
    return (await listDocs<Omit<Deck, "id">>("decks")).map(d => ({ ...d.data, id: d.id }) as Deck).filter(d => !d.apart && (!menu.pod || d.pods?.includes(menu.pod))).map(d => ({
      id: d.id, name: d.name, image: d.thumbnail || undefined, about: [deckBracket(d)?.label, d.precon && "Precon"].filter(Boolean).join(", ") || d.format, colors: d.colors ?? [],
    }));
  }
  return (await listDocs<{ name: string; type: string; remaining?: number; imageUrl?: string }>("playBoxes")).map(({ id, data: b }) => ({
    id, name: b.name.trim(), image: b.imageUrl || undefined, about: b.type, colors: [], ...(b.remaining === 0 ? { gone: true } : {}),
  }));
}

const stillOpen = (e: EventDoc, v: Viewer) => {
  if (v.isHost) return;
  if (e.cancelled) throw new EventError("This event was called off.", 409);
  if (Date.parse(e.startsAt) + EVENT_HOURS * 60 * 60_000 < Date.now()) throw new EventError("This event is over.", 409);
};

/** Pick the deck someone will play: `{ id }` from the site, `{ name }` for one of their own, null for none. One person a deck. */
export async function pickDeck(v: Viewer, id: string, body: { person?: unknown; deck?: unknown }): Promise<EventView> {
  const want = body.deck as { id?: unknown; name?: unknown } | null, now = await readEvent(id);
  let deck: DeckPick | undefined;
  if (now && want) {
    // Whose sign-up it is comes first, so that a stranger learns nothing
    findSignUp(now.data, v, body.person);
    if (want.id !== undefined) deck = await onMenu(now.data.menu, "decks", want.id);
    else deck = { name: (typeof want.name === "string" && oneLine(want.name).slice(0, 60)) || "Their own deck" };
  }
  return viewEvent(await change(id, e => {
    const s = findSignUp(e, v, body.person), room = e.capacity ?? Infinity;
    stillOpen(e, v);
    if (e.menu?.of !== "decks") throw new EventError("There's nothing to pick for this event.", 409);
    if (deck?.id) {
      if (e.signups.indexOf(s) >= room) throw new EventError("Decks are for people with a spot. You can pick one if you move up.", 409);
      const other = e.signups.find((x, i) => x !== s && i < room && x.deck?.id === deck.id);
      if (other) throw new EventError(`${other.name} just picked ${deck.name}. Pick another one.`, 409);
    }
    // Someone who lost their spot doesn't keep a deck from the next person
    return { signups: e.signups.map(x => (x === s ? { ...x, deck } : deck?.id && x.deck?.id === deck.id ? { ...x, deck: undefined } : x)) };
  }), v);
}

/** Vote for a deck or box, or take the vote back. */
export async function vote(v: Viewer, id: string, body: { person?: unknown; vote?: unknown; on?: unknown }): Promise<EventView> {
  const now = await readEvent(id);
  if (now) { findSignUp(now.data, v, body.person); if (body.on) await onMenu(now.data.menu, null, body.vote); }
  return viewEvent(await change(id, e => {
    const s = findSignUp(e, v, body.person), votes = (s.votes ?? []).filter(x => x !== body.vote);
    stillOpen(e, v);
    if (!e.menu) throw new EventError("There's nothing to vote on for this event.", 409);
    if (body.on && votes.length >= MOST_VOTES) throw new EventError(`That's all ${MOST_VOTES} of your votes. Take one back first.`, 409);
    return { signups: e.signups.map(x => (x === s ? { ...s, votes: body.on ? [...votes, String(body.vote)] : votes } : x)) };
  }), v);
}

export async function removeSignUp(v: Viewer, id: string, person: unknown): Promise<EventView> {
  return viewEvent(await change(id, e => {
    const s = findSignUp(e, v, person);
    return { signups: e.signups.filter(x => x !== s) };
  }), v);
}

// --- Calendar ---

/** The event as an .ics file. Long lines are folded at 75 bytes, as the format requires. */
export function calendarFile(e: EventView): string {
  const esc = (s: string) => s.replace(/[\;,]/g, c => `\\${c}`).replace(/\r?\n/g, "\\n").replace(/\r/g, "");
  const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const fold = (line: string) => {
    let out = "", size = 0;
    for (const c of line) {
      const n = Buffer.byteLength(c);
      if (size + n > 74) { out += "\r\n "; size = 1; }
      out += c; size += n;
    }
    return out;
  };
  const start = Date.parse(e.startsAt), where = [e.place, e.address].filter(Boolean).join(", "), url = `${SITE}/events/${e.id}`;
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Cardcaptor Stuart//Events//EN", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:${e.id}@ccs.stuartrampy.me`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(start + EVENT_HOURS * 60 * 60_000)}`,
    `SUMMARY:${esc(e.title)}`, ...(where ? [`LOCATION:${esc(where)}`] : []), `DESCRIPTION:${esc([e.notes, url].filter(Boolean).join("\n\n"))}`, `URL:${url}`,
    ...(e.cancelled ? ["STATUS:CANCELLED"] : []), "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}

/** One line for link previews. */
export const eventSummary = (e: EventView) =>
  `${e.cancelled ? "Called off. " : ""}${eventDay(e)} at ${eventTime(e)}${e.place ? `, ${e.place}` : ""}. Open to sign up.`;

// --- Answers ---

const NO_STORE = { "Cache-Control": "private, no-store" };
export async function answer(run: () => Promise<unknown>, headers: Record<string, string> = {}): Promise<Response> {
  try {
    return Response.json(await run(), { headers: { ...NO_STORE, ...headers } });
  } catch (e) {
    if (e instanceof EventError) return Response.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("Events request failed:", e instanceof Error ? e.message : "unknown error");
    return Response.json({ error: "That couldn't be done just now. Try again in a minute." }, { status: 500, headers: NO_STORE });
  }
}
export const bodyOf = async (request: Request) => ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
