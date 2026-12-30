"use client";

import React, { useMemo } from "react";
import { Staples } from "@/components/collection/Staples";
import { putAwayApi } from "@/components/collection/putAwayApi";
import { useCollectionApi } from "@/components/collection/useCollectionApi";
import { useWantsApi } from "@/components/wants/useWantsApi";
import { db } from "@/lib/firebase";

export default function Page() {
  const { api, uid } = useCollectionApi(), wants = useWantsApi();
  const own = useMemo(() => (uid && db ? putAwayApi(uid) : null), [uid]);
  if (!api) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-7xl mx-auto"><Staples api={api} own={own} wants={wants} /></div></main>;
}
