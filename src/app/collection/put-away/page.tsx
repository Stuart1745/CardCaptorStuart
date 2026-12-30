"use client";

import React, { Suspense, useMemo } from "react";
import { PutAway } from "@/components/collection/PutAway";
import { putAwayApi } from "@/components/collection/putAwayApi";
import { useCollectionApi } from "@/components/collection/useCollectionApi";
import { db } from "@/lib/firebase";

export default function Page() {
  const { api, uid } = useCollectionApi();
  const own = useMemo(() => (uid && db ? putAwayApi(uid) : null), [uid]);
  if (!api) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-7xl mx-auto"><Suspense><PutAway api={api} own={own} /></Suspense></div></main>;
}
