// Decks being built, shared by link: sharedDecks/{id}, closed to browsers. It holds which deck is shared and
// the comments, not the cards, so the page always shows the deck as it is now. Friends need no account: as with
// events, the cookie of their browser is what lets them take a comment back, and only its hash is kept.

import { randomBytes } from "node:crypto";
import * as z from "zod/v4";
import { unpackCards, type Brew } from "@/lib/brew";
import { MOST_COMMENTS, MOST_EACH, MOST_WORDS, OWNER_NAME, openBrew, type DeckComment, type DeckShare, type SharedDeck } from "@/lib/sharedDeck";
import { EventError, ID, newId, type Viewer } from "./events";
import { ConflictError, commit, findDocs, getDoc, type Doc } from "./firestore";

interface Kept extends Omit<DeckComment, "mine"> { guest?: string }
interface ShareDoc extends Record<string, unknown> { uid: string; brew: string; createdAt: string; comments: Kept[] }

const GONE = "This deck isn't shared anymore.";
const BREW = /^[\w-]{1,200}$/;
const readBrew = async (uid: string, id: string): Promise<Brew | null> => {
  const d = BREW.test(id) ? await getDoc<Omit<Brew, "cards"> & { cards: string }>(`users/${uid}/brews/${id}`) : null;
  return d && { ...d.data, id, cards: unpackCards(d.data.cards) };
};
const asShare = (d: Doc<ShareDoc>): DeckShare => ({ id: d.id, brew: d.data.brew, comments: d.data.comments.length, said: d.data.comments.filter(c => !c.owner).map(c => c.at) });

// --- The owner's side ---

export const listDeckShares = async (uid: string): Promise<DeckShare[]> => (await findDocs<ShareDoc>("sharedDecks", "uid", uid)).map(asShare);

/** Share a deck. One that is shared already keeps its link. */
export async function shareDeck(uid: string, brew: unknown): Promise<DeckShare> {
  const had = (await listDeckShares(uid)).find(s => s.brew === brew);
  if (had) return had;
  if (typeof brew !== "string" || !(await readBrew(uid, brew))) throw new EventError("That deck isn't saved yet. Try again in a moment.", 404);
  const id = newId();
  await commit([{ create: `sharedDecks/${id}`, data: { uid, brew, createdAt: new Date().toISOString(), comments: [] } satisfies ShareDoc }]);
  return { id, brew, comments: 0, said: [] };
}

/** Stop sharing a deck: the link stops working for good and the comments are deleted. */
export async function unshareDeck(uid: string, brew: string | null): Promise<void> {
  await commit((await listDeckShares(uid)).filter(s => s.brew === brew).map(s => ({ delete: `sharedDecks/${s.id}` })));
}

// --- Anyone with the link ---

const readShare = async (id: string) => (ID.test(id) ? getDoc<ShareDoc>(`sharedDecks/${id}`) : null);
/** Newest first */
const view = (l: Kept[], v: Viewer): DeckComment[] => l.map(({ guest, ...c }) => ({ ...c, ...((c.owner ? v.isHost : !!guest && guest === v.guest) ? { mine: true as const } : {}) })).reverse();

/** The deck as it is now with its comments, or null when it isn't shared or was deleted. */
export async function openDeck(id: string, v: Viewer): Promise<SharedDeck | null> {
  const d = await readShare(id), b = d && await readBrew(d.data.uid, d.data.brew);
  return b ? { id, ...openBrew(b), comments: view(d!.data.comments, v), isOwner: v.isHost } : null;
}

const oneLine = (s: string) => s.replace(/[\p{C}\s]+/gu, " ").trim();
const line = (max: number) => z.string().max(max).transform(oneLine).optional().transform(s => s || undefined);
const Said = z.object({
  name: line(40), card: line(200), add: line(150),
  // New lines stay; anything else that can't be seen goes
  text: z.string().max(MOST_WORDS, `Keep it under ${MOST_WORDS} letters.`).transform(s => s.replace(/\r\n?/g, "\n").replace(/[^\P{C}\n]+/gu, "").replace(/\n{3,}/g, "\n\n").trim()).optional().transform(s => s ?? ""),
});

/** Read, change and save, again if someone else commented in between. */
async function change(id: string, edit: (l: Kept[]) => Kept[]): Promise<Kept[]> {
  for (let tries = 0; ; tries++) {
    const d = await readShare(id);
    if (!d) throw new EventError(GONE, 404);
    const comments = edit(d.data.comments);
    try { await commit([{ patch: `sharedDecks/${id}`, data: { comments }, ifUpdateTime: d.updateTime }]); return comments; }
    catch (e) { if (!(e instanceof ConflictError) || tries >= 7) throw e; await new Promise(r => setTimeout(r, 40 + Math.random() * 160)); }
  }
}

export async function addComment(v: Viewer, id: string, body: unknown): Promise<DeckComment[]> {
  const r = Said.safeParse(body);
  if (!r.success) throw new EventError(/letters\.$/.test(r.error.issues[0].message) ? r.error.issues[0].message : "That couldn't be read. Check it and try again.");
  const { text, card, add } = r.data, name = v.isHost ? OWNER_NAME : r.data.name;
  if (!name) throw new EventError("Add your name, so it's clear who said it.");
  if (!v.isHost && name.toLowerCase() === OWNER_NAME.toLowerCase()) throw new EventError(`${OWNER_NAME} is who the deck belongs to. Add a letter to your name.`);
  if (!text && !add) throw new EventError("Write something, or name a card to add.");
  if (!v.isHost && !v.guest) throw new EventError("Your browser has to allow cookies for this.");
  const said: Kept = { id: randomBytes(9).toString("base64url"), name, text, at: new Date().toISOString(), ...(card ? { card } : {}), ...(add ? { add } : {}), ...(v.isHost ? { owner: true as const } : { guest: v.guest! }) };
  return view(await change(id, l => {
    if (l.length >= MOST_COMMENTS) throw new EventError("This deck has as many comments as it can hold.", 409);
    if (!v.isHost && l.filter(c => c.guest === v.guest).length >= MOST_EACH) throw new EventError(`${MOST_EACH} comments is the most one person can leave here.`, 409);
    return [...l, said];
  }), v);
}

/** Take a comment back. The owner can remove anyone's. */
export async function removeComment(v: Viewer, id: string, comment: string | null): Promise<DeckComment[]> {
  return view(await change(id, l => {
    const c = l.find(x => x.id === comment);
    if (c && !v.isHost && !(v.guest && c.guest === v.guest)) throw new EventError("Only the person who wrote it can take it back.", 403);
    return l.filter(x => x !== c);
  }), v);
}
