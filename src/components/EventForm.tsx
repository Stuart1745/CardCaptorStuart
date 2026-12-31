"use client";

import { useEffect, useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import { AlertCircle, X } from "lucide-react";
import { db } from "@/lib/firebase";
import type { BoxEv } from "@/lib/boxEv";
import { BOX_COSTS, DRAFT_PACKS, SEALED_PACKS, seatCost, type BoxCost } from "@/lib/boxTypes";
import { EVENT_KINDS, dollars, menuFor, type EventInput, type EventKind, type EventView } from "@/lib/events";
import { inputCls, labelCls, primaryBtn, quietBtn } from "./formStyles";
import { useEventsApi } from "./useEventsApi";

interface Box { id: string; name: string; type: string; total: number; cost?: number; setCode?: string }

const pad = (n: number) => String(n).padStart(2, "0");
/** A date as a datetime-local input writes it, in this device's zone. */
const local = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
function nextSaturday(): string {
  const d = new Date();
  d.setDate(d.getDate() + (((6 - d.getDay()) + 7) % 7 || 7));
  d.setHours(18, 0, 0, 0);
  return local(d);
}
const note = "font-normal text-paper-500 dark:text-paper-400";

/** New event, or a change to one. `like` fills in the place and Venmo name from the last event. */
export function EventForm({ event, like, onClose, onSaved }: { event?: EventView; like?: EventView; onClose: () => void; onSaved: (e: EventView) => void }) {
  const { call } = useEventsApi();
  const [title, setTitle] = useState(event?.title ?? "");
  const [kind, setKind] = useState<EventKind>(event?.kind ?? "Draft");
  const [boxId, setBoxId] = useState(event?.box?.id ?? "");
  const [when, setWhen] = useState(() => (event ? local(new Date(event.startsAt)) : nextSaturday()));
  const [capacity, setCapacity] = useState(event ? String(event.capacity ?? "") : "8");
  const [free, setFree] = useState(event ? event.price === 0 : true);
  const [price, setPrice] = useState(event?.price ? String(event.price) : "");
  const [venmo, setVenmo] = useState((event ?? like)?.venmo ?? "");
  const [place, setPlace] = useState((event ?? like)?.place ?? "");
  const [address, setAddress] = useState((event ?? like)?.address ?? "");
  const [notes, setNotes] = useState(event?.notes ?? "");
  // Null until the host says: then it's on, except for a format that may have no decks at all
  const [menuOn, setMenuOn] = useState<boolean | null>(event ? !!event.menu : null), [pod, setPod] = useState(event?.menu?.pod ?? ""), [pods, setPods] = useState<string[]>([]);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [perPack, setPerPack] = useState<{ box: string; ev: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!db) return;
    let cancelled = false;
    // What was paid lives in its own owner-only collection; only the host's form reads it
    Promise.all([getDocs(collection(db, "playBoxes")), getDocs(collection(db, BOX_COSTS)).catch(() => null)])
      .then(([s, c]) => {
        if (cancelled) return;
        const costs = new Map(c?.docs.map(d => [d.id, Number((d.data() as BoxCost).cost) || undefined]) ?? []);
        setBoxes(s.docs.map(d => ({ ...d.data(), id: d.id, cost: costs.get(d.id) }) as Box).sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch(() => { /* the event can be saved without a box */ });
    getDocs(collection(db, "decks")).then(s => { if (!cancelled) setPods([...new Set(s.docs.flatMap(d => (d.data() as { pods?: string[] }).pods ?? []))].sort((a, b) => a.localeCompare(b))); }).catch(() => { /* every deck is still a choice */ });
    return () => { cancelled = true; };
  }, []);

  // What a seat costs, from what the box cost and what its packs are worth
  const box = boxes.find(b => b.id === boxId);
  const opened = kind === "Draft" || kind === "Sealed";
  useEffect(() => {
    if (!box || !opened) return;
    let cancelled = false;
    const q = new URLSearchParams({ set: (box.setCode ?? "").split(",")[0].trim(), type: box.type });
    fetch(`/api/box-ev?${q}`).then(r => (r.ok ? r.json() : null))
      .then((d: BoxEv | null) => { if (!cancelled) setPerPack({ box: box.id, ev: d?.perPack ?? null }); })
      .catch(() => { if (!cancelled) setPerPack({ box: box.id, ev: null }); });
    return () => { cancelled = true; };
  }, [box, opened]);
  const canHave = menuFor(kind, boxId || undefined), hasMenu = menuOn ?? kind !== "Other";
  const packs = kind === "Sealed" ? SEALED_PACKS : DRAFT_PACKS;
  const seat = box && opened && perPack?.box === box.id ? seatCost(box, perPack.ev, packs) : null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const starts = new Date(when);
    if (Number.isNaN(starts.getTime())) { setError("Pick a date and time."); return; }
    if (!free && !(Number(price) > 0)) { setError("Type the price, or mark the event as free."); return; }
    const details: EventInput = {
      title, kind, startsAt: starts.toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      capacity: capacity.trim() ? Number(capacity) : null, price: free ? 0 : Number(price), venmo, place, address, notes, ...(boxId ? { boxId } : {}),
      ...(canHave && hasMenu ? { menu: { of: canHave, ...(canHave === "decks" && pod ? { pod } : {}) } } : {}),
    };
    setBusy(true);
    try {
      onSaved((await (event
        ? call<{ event: EventView }>(`/${event.id}`, "PATCH", { details })
        : call<{ event: EventView }>("", "POST", details))).event);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save. Try again.");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-paper-900/60 backdrop-blur-sm p-4" onKeyDown={e => { if (e.key === "Escape" && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="event-form-title" className="bg-white dark:bg-paper-900 rounded-2xl shadow-xl max-w-2xl w-full max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-paper-100 dark:border-paper-800">
          <h2 id="event-form-title" className="font-bold text-lg text-paper-900 dark:text-paper-100">{event ? "Edit event" : "New event"}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="p-1 rounded-md text-paper-500 dark:text-paper-400 hover:bg-paper-100 dark:hover:bg-paper-800"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={save} className="p-6 flex flex-col gap-4 overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="ev-title" className={labelCls}>Event name</label>
              <input id="ev-title" type="text" required autoFocus maxLength={80} value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Final Fantasy draft night" className={inputCls} />
            </div>
            <div>
              <label htmlFor="ev-kind" className={labelCls}>Format</label>
              <select id="ev-kind" value={kind} onChange={e => setKind(e.target.value as EventKind)} className={inputCls}>
                {EVENT_KINDS.map(k => <option key={k}>{k}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="ev-when" className={labelCls}>Date and time</label>
              <input id="ev-when" type="datetime-local" required value={when} onChange={e => setWhen(e.target.value)} className={`${inputCls} dark:[color-scheme:dark]`} />
            </div>
            <div>
              <label htmlFor="ev-spots" className={labelCls}>Spots <span className={note}>(blank: no limit)</span></label>
              <input id="ev-spots" type="number" inputMode="numeric" min={1} max={64} value={capacity} onChange={e => setCapacity(e.target.value)} className={inputCls} />
            </div>
          </div>
          {kind !== "Commander" && (
            <div>
              <label htmlFor="ev-box" className={labelCls}>Play box <span className={note}>(optional, links friends to its guide)</span></label>
              <select id="ev-box" value={boxId} onChange={e => setBoxId(e.target.value)} className={inputCls}>
                <option value="">None</option>
                {event?.box && !boxes.some(b => b.id === event.box!.id) && <option value={event.box.id}>{event.box.name}</option>}
                {boxes.map(b => <option key={b.id} value={b.id}>{b.name.trim()}{event?.votes?.[b.id] ? ` (${event.votes[b.id]} ${event.votes[b.id] === 1 ? "vote" : "votes"})` : ""}</option>)}
              </select>
            </div>
          )}

          {canHave && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-paper-900 dark:text-paper-100">
              <label className="flex items-center gap-2 py-1.5"><input type="checkbox" checked={hasMenu} onChange={e => setMenuOn(e.target.checked)} className="w-4 h-4" /> {canHave === "decks" ? "Friends can pick one of your decks to play" : "Friends can vote on which box to open"}</label>
              {canHave === "decks" && hasMenu && (pods.length > 0 || pod) && (
                <select aria-label="Which decks" value={pod} onChange={e => setPod(e.target.value)} className={`${inputCls} sm:!w-auto`}>
                  <option value="">Any deck in the Deck Hub</option>
                  {[...new Set([...pods, ...(pod ? [pod] : [])])].map(p => <option key={p} value={p}>Only {p}</option>)}
                </select>
              )}
            </div>
          )}

          <fieldset>
            <legend className={labelCls}>Cost</legend>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-paper-900 dark:text-paper-100">
              <label className="flex items-center gap-2 py-1.5"><input type="radio" name="cost" checked={free} onChange={() => setFree(true)} className="w-4 h-4" /> Free</label>
              <label className="flex items-center gap-2 py-1.5"><input type="radio" name="cost" checked={!free} onChange={() => setFree(false)} className="w-4 h-4" /> Price per person</label>
              {!free && (
                <span className="flex items-center gap-1.5">
                  <span aria-hidden>$</span>
                  <input type="number" inputMode="decimal" aria-label="Price per person in dollars" min={0} max={1000} step="0.01" value={price} onChange={e => setPrice(e.target.value)} className={`${inputCls} !w-28`} />
                </span>
              )}
            </div>
            {seat && (free || Number(price) !== seat.cost) && (
              <p className="mt-1.5 text-sm text-paper-600 dark:text-paper-300">
                {packs} packs each comes to {dollars(seat.cost)}: the higher of what you paid (${seat.paid.toFixed(2)}) and their EV (${seat.worth.toFixed(2)}), to the nearest $5.{" "}
                <button type="button" onClick={() => { setFree(false); setPrice(String(seat.cost)); }} className="font-medium text-sakura-700 dark:text-sakura-300 underline underline-offset-2">Use {dollars(seat.cost)}</button>
              </p>
            )}
            {!free && (
              <div className="mt-3">
                <label htmlFor="ev-venmo" className={labelCls}>Your Venmo username <span className={note}>(makes the pay button; only people who sign up see it)</span></label>
                <input id="ev-venmo" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={venmo} onChange={e => setVenmo(e.target.value)} placeholder="@your-name" className={inputCls} />
              </div>
            )}
          </fieldset>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ev-place" className={labelCls}>Place <span className={note}>(anyone with the link)</span></label>
              <input id="ev-place" type="text" maxLength={80} value={place} onChange={e => setPlace(e.target.value)} placeholder="e.g. Stuart's house" className={inputCls} />
            </div>
            <div>
              <label htmlFor="ev-address" className={labelCls}>Address <span className={note}>(only people with a spot)</span></label>
              <input id="ev-address" type="text" maxLength={200} value={address} onChange={e => setAddress(e.target.value)} className={inputCls} />
            </div>
          </div>
          <div>
            <label htmlFor="ev-notes" className={labelCls}>Notes <span className={note}>(optional)</span></label>
            <textarea id="ev-notes" rows={3} maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Food, parking, what to bring" className={inputCls} />
          </div>

          {error && (
            <p role="alert" className="flex items-start gap-2 text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/50 rounded-lg p-3">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden /> {error}
            </p>
          )}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} disabled={busy} className={quietBtn}>Cancel</button>
            <button type="submit" disabled={busy} className={primaryBtn}>{busy ? "Saving…" : event ? "Save changes" : "Create event"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
