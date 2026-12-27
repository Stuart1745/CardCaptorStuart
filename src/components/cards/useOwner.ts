"use client";

import { useMemo } from "react";
import { useAuth } from "@/components/AuthProvider";
import { isAdminUser } from "@/lib/admin";
import { useCollection } from "../collection/useCollection";
import { collectionApi } from "../collection/useCollectionApi";

/** The owner's collection on a page anyone can open. For everyone else `mine` is false and there are no binders. */
export function useOwner() {
  const { user } = useAuth(), mine = isAdminUser(user);
  const api = useMemo(() => (user && mine ? collectionApi(user) : null), [user, mine]);
  return { mine, store: useCollection(api) };
}
