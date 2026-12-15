"use client";

import { useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "@/components/formStyles";
import { dollars, venmoUrl, type EventView } from "@/lib/events";
import type { Run } from "./EventPage";
import { sheet } from "./styles";

/** A friend's side: sign up with a name, then pay (or not) and change their mind. */
export function SignUpPanel({ event, closed, run, busy }: { event: EventView; closed: boolean; run: Run; busy: boolean }) {
  const { user } = useAuth();
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? user?.displayName ?? "";
  const me = event.mine;
  const full = event.capacity !== null && event.going >= event.capacity;
  const heading = "font-brand font-bold text-xl text-paper-900 dark:text-paper-100";
  const text = "text-paper-700 dark:text-paper-200";

  if (!me) {
    if (closed) return null;
    return (
      <form className={sheet} aria-labelledby="signup" onSubmit={e => { e.preventDefault(); run("/people", "POST", { name }); }}>
        <h2 id="signup" className={heading}>{full ? "Join the waitlist" : "Sign up"}</h2>
        {full && <p className={`mt-1.5 text-sm ${text}`}>It&apos;s full, but you move up if someone drops out.</p>}
        <label htmlFor="my-name" className={`${labelCls} mt-3`}>Your name</label>
        <input id="my-name" type="text" required maxLength={40} autoComplete="name" value={name} onChange={e => setTyped(e.target.value)} className={inputCls} />
        <button type="submit" disabled={busy} className={`${primaryBtn} mt-3 w-full`}>{busy ? "Signing up…" : full ? "Join the waitlist" : "Sign up"}</button>
        <p className={`mt-3 text-sm ${text}`}>
          {event.price > 0 && <>It&apos;s {dollars(event.price)} a person. You can pay after you sign up. </>}
          Everyone who signs up can see your name.
        </p>
      </form>
    );
  }

  const pay = (payment: string) => run("/people", "PATCH", { person: me.id, payment });
  const leave = () => {
    if (window.confirm("Give up your spot? You can sign up again if there's room.")) run(`/people?person=${me.id}`, "DELETE");
  };
  const amount = dollars(event.price);

  return (
    <section className={sheet} aria-labelledby="signup">
      <h2 id="signup" className={heading}>{me.waiting ? "You're on the waitlist" : "You're in"}</h2>
      <p className={`mt-1.5 ${text} break-words`}>
        {me.waiting ? `Signed up as ${me.name}. You get a spot if someone drops out, so check back here.` : `Signed up as ${me.name}.`}
      </p>

      {event.price > 0 && !me.waiting && !event.cancelled && (
        <div className="mt-4 pt-4 border-t border-paper-200 dark:border-paper-800" aria-live="polite">
          {me.payment === "paid" ? <p className={text}>Your {amount} arrived. Thanks!</p>
            : me.payment === "sent" ? (
              <p className={text}>You said you paid {amount}. The host will check it off. <button type="button" disabled={busy} onClick={() => pay("none")} className="font-medium underline underline-offset-2 text-sakura-700 dark:text-sakura-300">Not yet, actually</button></p>
            ) : me.payment === "skip" ? (
              <p className={text}>You&apos;re marked as not paying. <button type="button" disabled={busy} onClick={() => pay("none")} className="font-medium underline underline-offset-2 text-sakura-700 dark:text-sakura-300">Pay after all</button></p>
            ) : (
              <>
                {event.venmo ? (
                  <>
                    <a href={venmoUrl(event.venmo, event.price, `${event.title} (${me.name})`)} target="_blank" rel="noopener noreferrer" className={`${primaryBtn} w-full`}>Pay {amount} on Venmo</a>
                    <p className={`mt-2 text-sm ${text}`}>Goes to <span className="font-medium">@{event.venmo}</span>. Check the name before you send it.</p>
                  </>
                ) : <p className={text}>It&apos;s {amount}. Pay the host in person.</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => pay("sent")} className={neutralBtn}>I&apos;ve paid</button>
                  <button type="button" disabled={busy} onClick={() => pay("skip")} className={quietBtn}>I&apos;m not paying</button>
                </div>
              </>
            )}
        </div>
      )}

      <div className="mt-4 pt-3 border-t border-paper-200 dark:border-paper-800">
        <button type="button" disabled={busy} onClick={leave} className={`${quietBtn} -ml-3`}>I can&apos;t make it</button>
      </div>
    </section>
  );
}
