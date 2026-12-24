"use client";

import React, { Suspense, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { CollectionView } from "@/components/collection/CollectionView";
import type { CollectionApi, CollectionChange } from "@/components/collection/useCollection";
import { isAdminUser } from "@/lib/admin";
import { CollectionError, type CollectionBinder } from "@/lib/collection";

export default function CollectionPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const isAdmin = isAdminUser(user);
  useEffect(() => { if (!loading && !isAdmin) router.replace("/play-box"); }, [loading, isAdmin, router]);

  const api = useMemo<CollectionApi | null>(() => {
    if (!user || !isAdmin) return null;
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
  }, [user, isAdmin]);

  if (loading || !isAdmin) return null;
  return (
    <main className="flex-1 bg-transparent p-4 md:p-8">
      <div className="max-w-7xl mx-auto"><Suspense><CollectionView api={api} /></Suspense></div>
    </main>
  );
}
