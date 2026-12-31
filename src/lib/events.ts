// Play-night events: what the pages and the server share.

export const EVENT_KINDS = ["Draft", "Sealed", "Commander", "Cube", "Jumpstart", "Other"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** none: hasn't paid; sent: says they have; paid: the host has it; skip: not paying. */
export const PAYMENTS = ["none", "sent", "paid", "skip"] as const;
export type Payment = (typeof PAYMENTS)[number];

/** What friends choose from before the night: a deck each (and votes for more), or votes on which box to open. */
export interface Menu { of: "decks" | "boxes"; /** Only the decks in this pod */ pod?: string }
/** The menu a format can have. Votes on a box only make sense until the host has settled on one. */
export const menuFor = (kind: EventKind, boxId?: string): Menu["of"] | null =>
  kind === "Commander" || kind === "Other" ? "decks" : kind === "Cube" || boxId ? null : "boxes";
/** A deck from the site has an ID; one a friend brings has only what they typed. */
export interface DeckPick { id?: string; name: string }
export const MOST_VOTES = 5;
/** One thing on the menu: a deck from the Deck Hub, or a sealed box */
export interface MenuItem { id: string; name: string; image?: string; about: string; colors: string[]; /** A box with no packs left; shown only while it has votes */ gone?: boolean }

/** What the host types in. */
export interface EventInput {
  title: string;
  kind: EventKind;
  /** UTC, ISO */
  startsAt: string;
  /** IANA name; times are always shown in the event's own zone */
  timeZone: string;
  /** Null for no limit */
  capacity: number | null;
  /** Dollars a person; 0 is free */
  price: number;
  venmo?: string;
  /** Shown to anyone with the link */
  place?: string;
  /** Shown only once someone has a spot */
  address?: string;
  notes?: string;
  boxId?: string;
  menu?: Menu;
}

export interface Person { id: string; name: string; waiting: boolean; payment?: Payment; mine?: boolean; deck?: DeckPick; /** Their own votes only */ votes?: string[] }

/** An event as one visitor may see it. The optional parts depend on who is asking. */
export interface EventView extends Omit<EventInput, "boxId"> {
  id: string;
  box?: { id: string; name: string; imageUrl?: string };
  cancelled: boolean;
  /** There is an address, whether or not this visitor gets to see it */
  hasAddress: boolean;
  going: number;
  waiting: number;
  /** Votes for each deck or box that has any */
  votes?: Record<string, number>;
  /** Decks someone has picked for the night, by ID */
  taken?: string[];
  isHost: boolean;
  companionCode?: string;
  /** Who's coming: for the host and people who signed up */
  people?: Person[];
  /** This visitor's own sign-up */
  mine?: Person;
}

/** The Companion app's home events hold 8 players, or 16 when the host is signed in to a Wizards account. */
export const COMPANION_MAX = 16;

/** Wizards' own join address: it opens the Companion app on a phone, or the app's page without it. */
export const companionUrl = (code: string) => `https://magic.wizards.com/en/products/companion-app?shortCode=${encodeURIComponent(code)}`;

/** An event code as typed, or out of a pasted join link. Null if it isn't one. */
export function parseCompanionCode(s: string): string | null {
  const code = (s.match(/[?&]shortCode=([^&#\s]+)/i)?.[1] ?? s).replace(/[\s-]/g, "").toUpperCase();
  return /^[A-Z0-9]{4,10}$/.test(code) ? code : null;
}

/** A Venmo username as typed (@name) or out of a profile link. Null if it isn't one. */
export function parseVenmo(s: string): string | null {
  const name = s.trim().replace(/^(https?:\/\/)?(www\.|account\.)?venmo\.com\/(u\/)?/i, "").replace(/^@/, "").replace(/[/?#].*$/, "");
  return /^[A-Za-z0-9_-]{2,30}$/.test(name) ? name : null;
}

/** Venmo with the person, amount and note filled in. */
export const venmoUrl = (username: string, amount: number, note: string) =>
  `https://venmo.com/${username}?${new URLSearchParams({ txn: "pay", audience: "private", amount: String(amount), note })}`.replace(/\+/g, "%20");

export const dollars = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

export const eventDay = (e: Pick<EventView, "startsAt" | "timeZone">) =>
  new Date(e.startsAt).toLocaleDateString("en-US", { timeZone: e.timeZone, weekday: "long", month: "long", day: "numeric" });
export const eventTime = (e: Pick<EventView, "startsAt" | "timeZone">) =>
  new Date(e.startsAt).toLocaleTimeString("en-US", { timeZone: e.timeZone, hour: "numeric", minute: "2-digit", timeZoneName: "short" });

const HOUR = 60 * 60_000;
/** How long an event runs, for calendars and for when it counts as over. */
export const EVENT_HOURS = 5;
export const isOver = (e: Pick<EventView, "startsAt">) => Date.parse(e.startsAt) + EVENT_HOURS * HOUR < Date.now();

export function spotsLine(e: Pick<EventView, "capacity" | "going" | "waiting">): string {
  if (e.capacity === null) return `${e.going} going`;
  const left = e.capacity - e.going;
  if (left > 0) return `${e.going} going, ${left} ${left === 1 ? "spot" : "spots"} left`;
  return `Full at ${e.capacity}${e.waiting ? `, ${e.waiting} waiting` : ""}`;
}

export const hasStarted = (e: { startsAt: string }) => Date.now() > Date.parse(e.startsAt);
