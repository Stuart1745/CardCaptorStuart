"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { isAdminUser } from "@/lib/admin";

interface Connection { id: string; app: string; canEdit: boolean; createdAt: string; lastUsedAt: string }
const when = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** The apps connected now, each with a way to disconnect it. Only the owner sees this. */
export function Connections() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const [list, setList] = useState<Connection[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const call = useCallback(async (path: string, method: "GET" | "DELETE") => {
    const res = await fetch(path, { method, headers: { Authorization: `Bearer ${await user!.getIdToken()}` } });
    const data = await res.json() as { connections?: Connection[]; error?: string };
    if (!res.ok) throw new Error(data.error);
    return data;
  }, [user]);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    call("/oauth/connections", "GET")
      .then(d => { if (!cancelled) setList(d.connections ?? []); })
      .catch(() => { if (!cancelled) setError("Couldn't load your connected apps. Reload the page to try again."); });
    return () => { cancelled = true; };
  }, [isAdmin, call]);

  if (!isAdmin) return null;

  const disconnect = async (c: Connection) => {
    setBusy(c.id);
    setError(null);
    try {
      await call(`/oauth/connections?id=${encodeURIComponent(c.id)}`, "DELETE");
      setList(l => (l ?? []).filter(x => x.id !== c.id));
    } catch {
      setError(`Couldn't disconnect ${c.app}. Try again.`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="connected" className="mt-10">
      <h2 id="connected" className="font-brand font-bold text-xl text-paper-900 dark:text-paper-100 mb-2">Connected now</h2>
      {error && <p role="alert" className="mb-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
      {!list ? !error && <p role="status" className="text-paper-600 dark:text-paper-300">Loading…</p>
        : !list.length ? <p className="text-paper-600 dark:text-paper-300">Nothing yet. Follow the steps below for the one you use.</p> : (
          <ul className="divide-y divide-paper-200 dark:divide-paper-800 border-y border-paper-200 dark:border-paper-800">
            {list.map(c => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <div className="min-w-0">
                  <p className="font-medium text-paper-900 dark:text-paper-100 break-words">{c.app}</p>
                  <p className="text-sm text-paper-600 dark:text-paper-300">{c.canEdit ? "Can view and edit" : "Can view only"}. Connected {when(c.createdAt)}, last active {when(c.lastUsedAt)}.</p>
                </div>
                <button type="button" onClick={() => disconnect(c)} disabled={busy === c.id} aria-label={`Disconnect ${c.app}`}
                  className="-ml-3 sm:ml-0 px-3 py-1.5 rounded-md text-sm font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-60">
                  {busy === c.id ? "Disconnecting…" : "Disconnect"}
                </button>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}
