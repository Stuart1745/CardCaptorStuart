"use client";

import { useCallback } from "react";
import { useAuth } from "./AuthProvider";
import { isAdminUser } from "@/lib/admin";

/** Calls /api/events (or another API friends can use), as the host when they're signed in. Throws the server's message on a refusal. */
export function useEventsApi(base = "/api/events") {
  const { user, loading } = useAuth();
  const isHost = isAdminUser(user);
  const call = useCallback(async <T,>(path = "", method: "GET" | "POST" | "PATCH" | "DELETE" = "GET", body?: unknown): Promise<T> => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(isHost && user ? { Authorization: `Bearer ${await user.getIdToken()}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }).catch(() => { throw new Error("Couldn't reach the site. Check your connection and try again."); });
    const data = await res.json().catch(() => null) as (T & { error?: string }) | null;
    if (!res.ok || !data) throw new Error(data?.error ?? "Something went wrong. Try again in a minute.");
    return data;
  }, [user, isHost, base]);
  return { call, isHost, authLoading: loading };
}
