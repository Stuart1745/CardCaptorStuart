// The daily look for owned cards that went up a lot (lib/jumps.ts), after the day's prices are recorded.
import { jumpAlert, jumps, type Jump, type JumpRule, type Told } from "@/lib/jumps";
import { ownedCards, priceKey, readHistory, type GridDoc, type IndexDoc } from "@/lib/priceHistory";
import { readCollection } from "./collection";
import { ConflictError, commit, getDoc } from "./firestore";
import { sendToAll } from "./push";

/** users/{uid}/alerts/jumps: the last day looked at, what has been told (JSON of Told), and what is still to be said (JSON of Jump[]) */
interface State { checked: string; told: string; tell: string }

/** Look at today's prices once and tell the account's devices. False when there was nothing to do. */
export async function checkJumps(uid: string, today: string, send = sendToAll): Promise<boolean> {
  const at = `users/${uid}`, stateAt = `${at}/alerts/jumps`, rule = (await getDoc<JumpRule>(`${at}/settings/jumps`))?.data;
  if (!rule) return false;
  const state = await getDoc<State>(stateAt);
  let tell = state ? JSON.parse(state.data.tell) as Jump[] : [], did = false;
  if (!state || state.data.checked < today) {
    // The last five weeks are all it takes
    const [index, days] = await Promise.all([getDoc<IndexDoc>(`${at}/prices/index`), getDoc<GridDoc>(`${at}/prices/days`)]);
    if (index && days?.data.dates.split(",").at(-1) === today) {
      const cards = ownedCards(await readCollection(uid)), h = await readHistory(index.data, [days.data], new Set(cards.map(priceKey)));
      const r = jumps(cards, h, state ? JSON.parse(state.data.told) as Told : {}, rule);
      tell = [...tell, ...r.news];
      const data = { checked: today, told: JSON.stringify(r.told), tell: JSON.stringify(tell) };
      try { await commit([state ? { patch: stateAt, data, ifUpdateTime: state.updateTime } : { create: stateAt, data }]); did = true; } catch (e) {
        // Another request got there first, and says it
        if (e instanceof ConflictError) return false;
        throw e;
      }
    }
  }
  // Kept until it got through: the afternoon's run tries again
  if (tell.length) {
    const r = await send(uid, { ...jumpAlert(tell), url: "/collection/value", tag: "jumps" });
    if (r.sent || !r.failed) await commit([{ patch: stateAt, data: { tell: "[]" } }]);
    else throw new Error("The alert didn't get through");
  }
  return did;
}
