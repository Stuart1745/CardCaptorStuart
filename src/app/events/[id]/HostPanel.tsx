"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { EventForm } from "@/components/EventForm";
import { dangerBtn, inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "@/components/formStyles";
import { COMPANION_MAX, companionUrl, dollars, eventDay, eventTime, hasStarted, type EventView, type MenuItem, type Payment } from "@/lib/events";
import type { Run } from "./EventPage";
import { sheet } from "./styles";

const heading = "font-brand font-bold text-xl text-paper-900 dark:text-paper-100";
const text = "text-sm text-paper-700 dark:text-paper-200";
const PAYMENT_LABEL: Record<Payment, string> = { none: "Hasn't paid", sent: "Says they paid", paid: "Paid", skip: "Not paying" };

function CopyButton({ value, label, className = neutralBtn }: { value: string; label: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button type="button" className={className} onClick={() => navigator.clipboard?.writeText(value).then(() => setCopied(true), () => { /* it can still be selected */ })}>
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </button>
  );
}

/** The link to send friends. */
export function InvitePanel({ event }: { event: EventView }) {
  const url = `https://ccs.stuartrampy.me/events/${event.id}`;
  const [showQr, setShowQr] = useState(false);
  const invite = `${event.title}, ${eventDay(event)} at ${eventTime(event)}. Sign up: ${url}`;
  const share = () => (navigator.share ? navigator.share({ text: invite }).catch(() => { /* closed without sharing */ }) : navigator.clipboard?.writeText(invite));
  return (
    <section className={sheet} aria-labelledby="invite">
      <h2 id="invite" className={heading}>Invite friends</h2>
      <p className={`mt-1.5 ${text}`}>Anyone with this link can sign up. They only need to type a name.</p>
      <p className="mt-3 text-sm font-mono break-all select-all text-paper-900 dark:text-paper-100">{url}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <CopyButton value={url} label="Copy link" className={primaryBtn} />
        <button type="button" onClick={share} className={`${neutralBtn} md:hidden`}>Share</button>
        <button type="button" aria-expanded={showQr} onClick={() => setShowQr(s => !s)} className={neutralBtn}>{showQr ? "Hide QR code" : "QR code"}</button>
      </div>
      {showQr && <div className="mt-4 mx-auto w-fit bg-white p-4 rounded-xl border border-paper-200"><QRCodeSVG value={url} size={200} level="M" title={`QR code for ${event.title}`} /></div>}
    </section>
  );
}

/** Who's coming and who's paid, the Companion event, and changes to the event itself. */
export function HostPanel({ event, decks, run, busy, onEdited }: { event: EventView; /** What people can pick from; null when the event has no decks to pick */ decks: MenuItem[] | null; run: Run; busy: boolean; onEdited: (e: EventView) => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const people = event.people ?? [];
  const going = people.filter(p => !p.waiting);
  const paid = going.filter(p => p.payment === "paid").length;
  const paying = going.filter(p => p.payment !== "skip").length;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run("/people", "POST", { name })) setName("");
  };
  const saveCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run("", "PATCH", { companionCode: code })) setCode("");
  };
  const remove = async () => {
    if (window.confirm(`Delete "${event.title}" and its sign-ups? This can't be undone.`) && await run("", "DELETE")) router.push("/events");
  };

  return (
    <>
      <section className="mt-8" aria-labelledby="people">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-3">
          <h2 id="people" className={heading}>Who&apos;s coming</h2>
          {going.length > 1 && hasStarted(event) && <Link href={`/decks/games?event=${event.id}`} className={neutralBtn}>Log a game with them</Link>}
          {event.price > 0 && paying > 0 && <p className={`${text} tabular-nums`}>{paid} of {paying} paid, {dollars(paid * event.price)} so far</p>}
        </div>
        <div className={`${sheet} !p-0 overflow-hidden`}>
          {people.length > 0 && (
            <ul className="divide-y divide-paper-200 dark:divide-paper-800 border-b border-paper-200 dark:border-paper-800">
              {people.map(p => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 sm:gap-3 px-5 py-2.5">
                  <span className="flex-1 min-w-0 break-words text-paper-900 dark:text-paper-100">{p.name}{p.waiting && <span className="text-paper-600 dark:text-paper-300"> (waitlist)</span>}</span>
                  {event.price > 0 && (
                    <select aria-label={`Payment from ${p.name}`} disabled={busy} value={p.payment} onChange={e => run("/people", "PATCH", { person: p.id, payment: e.target.value })} className={`${inputCls} !w-auto shrink-0 text-sm`}>
                      {Object.entries(PAYMENT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  )}
                  {decks && !p.waiting && (
                    <select aria-label={`${p.name}'s deck`} disabled={busy} value={p.deck ? p.deck.id ?? "own" : ""} className={`${inputCls} order-last sm:order-none sm:!w-64 text-sm`}
                      onChange={e => { const x = e.target.value; void run("/people", "PATCH", { person: p.id, deck: !x ? null : x === "own" ? { name: "" } : { id: x } }); }}>
                      <option value="">No deck picked</option>
                      <option value="own">{p.deck && !p.deck.id ? p.deck.name : "Their own deck"}</option>
                      {p.deck?.id && !decks.some(d => d.id === p.deck!.id) && <option value={p.deck.id}>{p.deck.name}</option>}
                      {decks.map(d => <option key={d.id} value={d.id} disabled={d.id !== p.deck?.id && event.taken?.includes(d.id)}>{d.name}</option>)}
                    </select>
                  )}
                  <button type="button" disabled={busy} aria-label={`Remove ${p.name}`} className={`${dangerBtn} shrink-0 -mr-3`}
                    onClick={() => { if (window.confirm(`Remove ${p.name} from the list?`)) run(`/people?person=${p.id}`, "DELETE"); }}><X className="w-4 h-4 sm:hidden" aria-hidden /><span className="hidden sm:inline">Remove</span></button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={add} className="flex items-end gap-2 p-5">
            <div className="flex-1 min-w-0">
              <label htmlFor="add-name" className={labelCls}>Add someone yourself</label>
              <input id="add-name" type="text" required maxLength={40} autoComplete="off" value={name} onChange={e => setName(e.target.value)} className={inputCls} />
            </div>
            <button type="submit" disabled={busy} className={`${neutralBtn} !text-base`}>Add</button>
          </form>
        </div>
      </section>

      <section className="mt-8" aria-labelledby="companion">
        <h2 id="companion" className={`${heading} mb-3`}>Companion app</h2>
        <div className={sheet}>
          {event.companionCode ? (
            <>
              <p className="text-paper-900 dark:text-paper-100">Event code <span className="font-mono font-semibold select-all">{event.companionCode}</span></p>
              <p className={`mt-1 max-w-prose ${text}`}>People with a spot now see a button that opens it. Anyone at the table can scan this instead.</p>
              <div className="mt-4 w-fit bg-white p-4 rounded-xl border border-paper-200"><QRCodeSVG value={companionUrl(event.companionCode)} size={160} level="M" title="QR code to join in Companion" /></div>
              <button type="button" disabled={busy} onClick={() => run("", "PATCH", { companionCode: "" })} className={`${quietBtn} mt-3 -ml-3`}>Remove the code</button>
            </>
          ) : (
            <>
              <p className={`max-w-prose ${text}`}>
                {event.kind === "Commander"
                  ? "Companion pairs one-on-one matches, so it doesn't suit Commander pods. For anything else, host a tournament in the app and paste its event code here."
                  : "When you're ready to play, host a tournament in the app. Copy the names in, or let friends join themselves: paste its event code here and each of them gets a button that opens it."}
              </p>
              {going.length > COMPANION_MAX && <p className={`mt-2 ${text}`}>It holds up to {COMPANION_MAX} players at home, and you have {going.length}.</p>}
              <form onSubmit={saveCode} className="mt-4 flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[12rem]">
                  <label htmlFor="code" className={labelCls}>Event code or join link</label>
                  <input id="code" type="text" required autoCapitalize="characters" autoComplete="off" spellCheck={false} value={code} onChange={e => setCode(e.target.value)} className={inputCls} />
                </div>
                <button type="submit" disabled={busy} className={`${neutralBtn} !text-base`}>Save code</button>
                {going.length > 0 && <CopyButton value={going.map(p => p.name).join("\n")} label="Copy names" className={quietBtn} />}
              </form>
            </>
          )}
        </div>
      </section>

      <div className="mt-8 flex flex-wrap gap-2">
        <button type="button" onClick={() => setIsEditing(true)} className={neutralBtn}>Edit event</button>
        <button type="button" disabled={busy} className={quietBtn}
          onClick={() => { if (event.cancelled || window.confirm("Call off this event? Friends will see that on its page. You'll need to tell them yourself.")) run("", "PATCH", { cancelled: !event.cancelled }); }}>
          {event.cancelled ? "It's back on" : "Call it off"}
        </button>
        <button type="button" disabled={busy} onClick={remove} className={dangerBtn}>Delete</button>
      </div>
      {isEditing && <EventForm event={event} onClose={() => setIsEditing(false)} onSaved={e => { onEdited(e); setIsEditing(false); }} />}
    </>
  );
}
