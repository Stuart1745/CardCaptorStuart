"use client";

import { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import type { User } from "firebase/auth";
import { useAuth } from "@/components/AuthProvider";
import { isAdminUser } from "@/lib/admin";
import { CollectionError, type CollectionBinder } from "@/lib/collection";
import type { CollectionApi, CollectionChange } from "./useCollection";

/** The owner's collection over /api/collection */
export function collectionApi(user: User): CollectionApi {
  const call = async <T,>(body?: unknown): Promise<T> => {
    const res = await fetch("/api/collection", {
      headers: { Authorization: `Bearer ${await user.getIdToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    }).catch(() => { throw new Error("Couldn't reach the site. Check your connection and try again."); });
    const data = await res.json().catch(() => null) as (T & { error?: string }) | null;
    if (res.ok && data) return data;
    const message = data?.error ?? "Something went wrong. Try again in a minute.";
    throw res.status >= 400 && res.status < 500 ? new CollectionError(message) : new Error(message);
  };
  return {
    load: async () => (await call<{ binders: CollectionBinder[] }>()).binders,
    change: (request, ops) => call<CollectionChange>({ request, ops }),
  };
}

/** The owner's collection over /api/collection. Anyone else is sent to the front page; `api` is null until the owner is known. */
export function useCollectionApi(): { api: CollectionApi | null; uid: string | null } {
  const { user, loading } = useAuth();
  const router = useRouter();
  const isAdmin = isAdminUser(user);
  useEffect(() => { if (!loading && !isAdmin) router.replace("/play-box"); }, [loading, isAdmin, router]);
  const api = useMemo(() => (user && isAdmin ? collectionApi(user) : null), [user, isAdmin]);
  return { api, uid: api && user ? user.uid : null };
}
