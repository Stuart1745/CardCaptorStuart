"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { LoginButton } from "@/components/LoginButton";
import { isAdminUser } from "@/lib/admin";

type Access = "read" | "write";
const CHOICES: { value: Access; label: string; detail: string }[] = [
  { value: "write", label: "View and edit", detail: "Also create, change and delete decks, add, move and remove cards in your collection and want list, and update play boxes. Deck and collection changes can be undone." },
  { value: "read", label: "View only", detail: "Read your decks, play boxes, card collection and its value, want list, box results, deck records and event dates, without your friends' names. It can't change anything." },
];

/** The owner's yes or no to one app, and how much it may do. */
export function ApproveApp({ app, params, canAskToEdit, cancelUrl }: { app: string; params: Record<string, string | undefined>; canAskToEdit: boolean; cancelUrl: string }) {
  const { user, loading } = useAuth();
  const [access, setAccess] = useState<Access>(canAskToEdit ? "write" : "read");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allow = async () => {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/oauth/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ params, access }),
      });
      const data = await res.json() as { redirect?: string; error?: string };
      if (!res.ok || !data.redirect) throw new Error(data.error);
      window.location.assign(data.redirect);
    } catch (e) {
      setError((e instanceof Error && e.message) || "Couldn't reach the site. Check your connection and try again.");
      setBusy(false);
    }
  };

  return (
    <>
      <h1 className="text-2xl font-brand font-bold text-paper-900 dark:text-paper-50 text-balance break-words">Connect {app} to Cardcaptor Stuart?</h1>

      {loading ? (
        <p role="status" className="mt-4 flex items-center gap-2 text-paper-600 dark:text-paper-300"><Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden /> Checking who&apos;s signed in…</p>
      ) : !isAdminUser(user) ? (
        <>
          <p className="mt-3 mb-5 text-paper-700 dark:text-paper-200">
            {user ? `You're signed in as ${user.email}, which isn't the site's owner. Sign out, then sign in with the owner's Google account.` : "Sign in with the site owner's Google account to continue."}
          </p>
          <LoginButton labeled />
        </>
      ) : (
        <>
          <p className="mt-3 text-paper-700 dark:text-paper-200">
            Signed in as {user?.email}. Only continue if you just started this from {app}.
          </p>
          {canAskToEdit && (
            <fieldset className="mt-6" disabled={busy}>
              <legend className="font-semibold text-paper-900 dark:text-paper-100 mb-2">What it can do</legend>
              <div className="space-y-2">
                {CHOICES.map(c => (
                  <label key={c.value} className="flex gap-3 p-3 rounded-lg border border-paper-300 dark:border-paper-700 cursor-pointer hover:bg-paper-50 dark:hover:bg-paper-800 has-[:checked]:border-sakura-600 dark:has-[:checked]:border-sakura-400 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-sakura-500">
                    <input type="radio" name="access" value={c.value} checked={access === c.value} onChange={() => setAccess(c.value)} className="mt-1 accent-sakura-600" />
                    <span>
                      <span className="block font-medium text-paper-900 dark:text-paper-100">{c.label}</span>
                      <span className="block text-sm text-paper-600 dark:text-paper-300">{c.detail}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {!canAskToEdit && <p className="mt-3 text-paper-700 dark:text-paper-200">{CHOICES[1].detail}</p>}
          {error && <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">{error}</p>}
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" onClick={allow} disabled={busy} className="px-5 py-2.5 rounded-lg bg-accent hover:bg-accent-hover text-on-accent font-semibold transition-colors disabled:opacity-60">
              {busy ? "Connecting…" : "Connect"}
            </button>
            <a href={cancelUrl} className="px-5 py-2.5 rounded-lg font-medium text-paper-700 dark:text-paper-200 hover:bg-paper-100 dark:hover:bg-paper-800 transition-colors">Cancel</a>
          </div>
        </>
      )}
    </>
  );
}
