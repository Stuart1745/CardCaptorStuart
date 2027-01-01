"use client";

import React from "react";
import { useParams } from "next/navigation";
import { useCollectionApi } from "@/components/collection/useCollectionApi";
import { PoolView } from "@/components/pools/PoolView";
import { usePoolsApi } from "@/components/pools/usePools";

export default function PoolPage() {
  const id = decodeURIComponent(useParams().id as string), api = usePoolsApi(), { api: cards } = useCollectionApi();
  if (!api || !cards) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8 pb-24"><div className="max-w-7xl mx-auto"><PoolView key={id} id={id} api={api} cards={cards} /></div></main>;
}
