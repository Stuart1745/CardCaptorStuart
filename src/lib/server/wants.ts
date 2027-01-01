// The daily look at the want list (lib/wants.ts): what each card costs today, and a notification for
// those that got to their price. Part of what .github/workflows/prices.yml asks for.
import { alertFor, metOf, priced, printsOf, type Met, type Search, type Want } from "@/lib/wants";
import { ConflictError, commit, getDoc, listDocs, type Write } from "./firestore";
import { sendToAll } from "./push";
import { scryfall } from "./scryfall";

/** users/{uid}/alerts/state: the last day checked, and what is still to be said (JSON of Met[]) */
interface State { checked: string; tell: string }

/** Scryfall's search, about two a second */
export const search: Search = async path => {
  for (let tries = 0; ; tries++) {
    if (tries) await new Promise(r => setTimeout(r, 5000 * tries));
    const res = await scryfall(`https://api.scryfall.com${path}`, { cache: "no-store", headers: { "User-Agent": "CardcaptorStuart/1.0 (+https://ccs.stuartrampy.me)", Accept: "application/json" } }).catch(() => null);
    if (res?.ok) return await res.json() as Awaited<ReturnType<Search>>;
    if (res?.status === 404) return null;
    if (tries >= 3) throw new Error(`Scryfall answered ${res?.status ?? "nothing"}`);
  }
};

/** Price an account's wants once a day and tell its devices. False when there was nothing to do. */
export async function checkWants(uid: string, today: string, get: Search = search, send = sendToAll): Promise<boolean> {
  const at = `users/${uid}`, stateAt = `${at}/alerts/state`, readWants = async () => (await listDocs<Omit<Want, "id">>(`${at}/wants`)).map(d => ({ ...d.data, id: d.id }) as Want);
  let state = await getDoc<State>(stateAt), did = false;
  if (!state || state.data.checked < today) {
    let wants = await readWants();
    if (wants.length) {
      const prints = await printsOf(wants.map(w => w.o), get);
      for (let tries = 0; ; tries++) {
        const met: Met[] = [], writes: Write[] = [];
        for (const w of wants) {
          // Added or changed to another card while this ran: tomorrow's
          if (!prints.has(w.o)) continue;
          const r = priced(w, prints.get(w.o)!, today), { on, now, low, hit } = r.want;
          if (r.met) met.push(metOf(r.want));
          writes.push({ patch: `${at}/wants/${w.id}`, data: { on, now, low, hit } });
        }
        const next: State = { checked: today, tell: JSON.stringify([...(state ? JSON.parse(state.data.tell) as Met[] : []), ...met]) };
        writes.push(state ? { patch: stateAt, data: { ...next }, ifUpdateTime: state.updateTime } : { create: stateAt, data: { ...next } });
        try { await commit(writes); did = true; break; } catch (e) {
          // A card was taken off the list meanwhile, or another request got there first
          if (!(e instanceof ConflictError) || tries >= 3) throw e;
          [state, wants] = await Promise.all([getDoc<State>(stateAt), readWants()]);
          if (state && state.data.checked >= today) break;
        }
      }
      state = await getDoc<State>(stateAt);
    }
  }
  // Said after it is saved, and kept until it got through: the afternoon's run tries again
  const tell = state ? JSON.parse(state.data.tell) as Met[] : [];
  if (tell.length) {
    const r = await send(uid, { ...alertFor(tell), url: "/collection/wants", tag: "wants" });
    if (r.sent || !r.failed) await commit([{ patch: stateAt, data: { tell: "[]" } }]);
    else throw new Error("The alert didn't get through");
  }
  return did;
}
