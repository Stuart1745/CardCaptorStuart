"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { EventForm } from "@/components/EventForm";
import { neutralBtn, primaryBtn } from "@/components/formStyles";
import { useEventsApi } from "@/components/useEventsApi";
import { dollars, eventDay, eventTime, isOver, spotsLine, type EventView } from "@/lib/events";

/** The host's events, or the ones this visitor signed up for. */
export function EventList() {
  const { call, isHost, authLoading } = useEventsApi();
  const router = useRouter();
  const [events, setEvents] = useState<EventView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    call<{ events: EventView[] }>()
      .then(d => { if (!cancelled) { setEvents(d.events); setError(null); } })
      .catch((e: Error) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [call, authLoading]);

  const upcoming = (events ?? []).filter(e => !isOver(e));
  const past = (events ?? []).filter(isOver).reverse();

  const list = (items: EventView[]) => (
    <ul className="rounded-xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 divide-y divide-paper-200 dark:divide-paper-800 overflow-hidden">
      {items.map(e => (
        <li key={e.id}>
          <Link href={`/events/${e.id}`} className="block px-5 py-4 hover:bg-paper-50 dark:hover:bg-paper-800/60 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2">
            <span className="block font-bold text-lg leading-tight text-paper-900 dark:text-paper-100 break-words">{e.title}</span>
            <span className="block mt-1 text-paper-700 dark:text-paper-200">{eventDay(e)} at {eventTime(e)}</span>
            <span className="block mt-0.5 text-sm text-paper-600 dark:text-paper-300">
              {e.cancelled ? "Called off" : [e.kind, e.price ? `${dollars(e.price)} each` : "Free", spotsLine(e), e.mine?.waiting && "you're on the waitlist"].filter(Boolean).join(" · ")}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
  const heading = "font-brand font-bold text-xl text-paper-900 dark:text-paper-100 mb-3";

  return (
    <main className="flex-1 bg-transparent p-4 md:p-8">
      <div className="max-w-3xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-brand font-bold text-paper-900 dark:text-paper-50"><span className="washi">Events</span></h1>
          {isHost && <div className="flex flex-wrap gap-2"><Link href="/decks/pools" className={neutralBtn}>Event pools</Link><button type="button" onClick={() => setIsFormOpen(true)} className={primaryBtn}><Plus className="w-4 h-4" aria-hidden /> New event</button></div>}
        </div>

        {error ? <p role="alert" className="mt-8 text-red-700 dark:text-red-300">{error}</p>
          : !events ? <p role="status" className="mt-8 text-paper-600 dark:text-paper-300">Loading…</p>
          : !events.length ? (
            <p className="mt-8 max-w-prose text-paper-700 dark:text-paper-200">
              {isHost
                ? "No events yet. Create one, then send friends its link so they can sign up."
                : "Events are invite only. Open the link Stuart sent you to sign up, and the event will be listed here on this device."}
            </p>
          ) : (
            <>
              <section className="mt-8">
                <h2 className={heading}>Coming up</h2>
                {upcoming.length ? list(upcoming) : <p className="text-paper-700 dark:text-paper-200">Nothing planned right now.</p>}
              </section>
              {past.length > 0 && <section className="mt-10"><h2 className={heading}>Past</h2>{list(past)}</section>}
            </>
          )}
      </div>
      {isFormOpen && (
        <EventForm like={[...(events ?? [])].reverse().find(e => e.place || e.venmo)} onClose={() => setIsFormOpen(false)}
          onSaved={e => router.push(`/events/${e.id}`)} />
      )}
    </main>
  );
}
