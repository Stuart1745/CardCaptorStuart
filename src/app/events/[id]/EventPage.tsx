"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarPlus, ChevronLeft, X } from "lucide-react";
import { useEventsApi } from "@/components/useEventsApi";
import { ContentWarnings } from "@/components/ContentWarnings";
import { neutralBtn } from "@/components/formStyles";
import { companionUrl, dollars, eventDay, eventTime, isOver, spotsLine, type EventView } from "@/lib/events";
import { HostPanel, InvitePanel } from "./HostPanel";
import { MenuPanel, useMenu } from "./MenuPanel";
import { SignUpPanel } from "./SignUpPanel";
import { sheet } from "./styles";

export type Run = (path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown) => Promise<boolean>;

export function EventPage({ initial }: { initial: EventView }) {
  const { call, isHost } = useEventsApi();
  const [event, setEvent] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { items, failed } = useMenu(event);

  // The host's view, once they're known. Anyone's view again when they come back to the page:
  // a spot may have opened, or the Companion code arrived.
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      call<{ event: EventView }>(`/${initial.id}`).then(d => { if (!cancelled) setEvent(d.event); }).catch(() => { /* keep what's shown */ });
    };
    if (isHost) refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => { cancelled = true; document.removeEventListener("visibilitychange", refresh); };
  }, [call, isHost, initial.id]);

  /** Make a change and show the event as it is afterwards. False if it was refused. */
  const run: Run = async (path, method, body) => {
    setBusy(true);
    setError(null);
    try {
      const d = await call<{ event?: EventView }>(`/${initial.id}${path}`, method, body);
      if (d.event) setEvent(d.event);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
      // Someone else may have been first: show how things are now
      if (path) await call<{ event: EventView }>(`/${initial.id}`).then(d => setEvent(d.event)).catch(() => { /* keep what's shown */ });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const over = isOver(event);
  const fact = "text-sm font-semibold text-paper-600 dark:text-paper-300";
  const value = "text-paper-900 dark:text-paper-100 break-words";

  return (
    <main className="flex-1 bg-transparent p-4 md:p-8">
      <div className="max-w-4xl mx-auto">
        <Link href="/events" className="inline-flex items-center gap-1 text-sm font-medium text-paper-600 dark:text-paper-300 hover:text-paper-900 dark:hover:text-paper-50"><ChevronLeft className="w-4 h-4" aria-hidden /> Events</Link>
        <h1 className="mt-3 text-3xl font-brand font-bold text-paper-900 dark:text-paper-50 text-balance break-words"><span className="washi">{event.title}</span></h1>
        {(event.cancelled || over) && <p className="mt-3 font-semibold text-paper-900 dark:text-paper-100">{event.cancelled ? "This event was called off." : "This event is over."}</p>}

        <div className="mt-6 grid gap-5 md:grid-cols-[minmax(0,1fr)_22rem] items-start">
          <section aria-label="Details" className={sheet}>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-3">
              <dt className={fact}>When</dt>
              <dd className={value}>{eventDay(event)}<br />{eventTime(event)}</dd>
              {(event.place || event.hasAddress) && <>
                <dt className={fact}>Where</dt>
                <dd className={value}>
                  {event.place}
                  {event.address && <a href={`https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: event.address })}`} target="_blank" rel="noopener noreferrer" className="block underline underline-offset-2 text-sakura-700 dark:text-sakura-300">{event.address}</a>}
                  {event.hasAddress && !event.address && <span className="block text-sm text-paper-600 dark:text-paper-300">{event.mine ? "You'll see the address if you get a spot." : "The address shows here once you sign up."}</span>}
                </dd>
              </>}
              <dt className={fact}>Playing</dt>
              <dd className={value}>
                {event.kind}
                {event.box && <> with <Link href={`/play-box/${event.box.id}`} className="underline underline-offset-2 text-sakura-700 dark:text-sakura-300">{event.box.name}</Link><span className="block text-sm text-paper-600 dark:text-paper-300">Its page shows how the set plays.</span></>}
              </dd>
              <dt className={fact}>Cost</dt>
              <dd className={`${value} tabular-nums`}>{event.price ? `${dollars(event.price)} a person` : "Free"}</dd>
              <dt className={fact}>Spots</dt>
              <dd className={`${value} tabular-nums`}>{spotsLine(event)}</dd>
            </dl>
            {event.notes && <p className="mt-4 pt-4 border-t border-paper-200 dark:border-paper-800 whitespace-pre-line break-words max-w-prose text-paper-800 dark:text-paper-200">{event.notes}</p>}
            {event.box && <ContentWarnings kind="box" id={event.box.id} className="mt-4 pt-3 border-t border-paper-200 dark:border-paper-800" />}
            {!event.cancelled && !over && <a href={`/events/${event.id}/calendar`} className={`${neutralBtn} mt-5`}><CalendarPlus className="w-4 h-4" aria-hidden /> Add to calendar</a>}
          </section>

          <div className="grid gap-5">
            {event.isHost ? <InvitePanel event={event} /> : <SignUpPanel event={event} closed={event.cancelled || over} run={run} busy={busy} />}
            {event.mine && event.companionCode && !event.cancelled && !over && (
              <section className={sheet} aria-labelledby="companion">
                <h2 id="companion" className="font-brand font-bold text-xl text-paper-900 dark:text-paper-100">Companion app</h2>
                <p className="mt-1.5 text-sm text-paper-700 dark:text-paper-200">Pairings, results and standings are in Wizards&apos; Companion app.</p>
                <a href={companionUrl(event.companionCode)} target="_blank" rel="noopener noreferrer" className={`${neutralBtn} mt-3 w-full`}>Join in Companion</a>
                <p className="mt-3 text-sm text-paper-700 dark:text-paper-200">If it doesn&apos;t open the event, choose Join Event in the app and type <span className="font-mono font-semibold select-all">{event.companionCode}</span></p>
              </section>
            )}
          </div>
        </div>

        {event.menu && <MenuPanel event={event} menu={event.menu} items={items} failed={failed} closed={event.cancelled || over} run={run} busy={busy} />}

        {event.isHost ? <HostPanel event={event} decks={event.menu?.of === "decks" ? items ?? [] : null} run={run} busy={busy} onEdited={setEvent} /> : event.people && event.people.length > 0 && (
          <section className="mt-8" aria-labelledby="people">
            <h2 id="people" className="font-brand font-bold text-xl text-paper-900 dark:text-paper-100 mb-3">Who&apos;s coming</h2>
            <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-paper-900 dark:text-paper-100">
              {event.people.map(p => <li key={p.id} className="break-words min-w-0">{p.name}{p.mine && <span className="text-paper-600 dark:text-paper-300"> (you)</span>}{p.waiting && <span className="text-paper-600 dark:text-paper-300"> (waitlist)</span>}{p.deck && <span className="text-paper-600 dark:text-paper-300">: {p.deck.name}</span>}</li>)}
            </ul>
          </section>
        )}
      </div>
      {/* Pinned, so it's seen wherever on the page the change was made */}
      {error && (
        <div role="alert" className="fixed z-50 bottom-4 inset-x-4 mx-auto max-w-md flex items-start gap-3 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 p-3 pl-4 shadow-lg text-sm text-red-800 dark:text-red-200">
          <p className="flex-1 min-w-0 py-0.5">{error}</p>
          <button type="button" aria-label="Dismiss" onClick={() => setError(null)} className="p-1 rounded-md hover:bg-red-100 dark:hover:bg-red-900"><X className="w-4 h-4" /></button>
        </div>
      )}
    </main>
  );
}
