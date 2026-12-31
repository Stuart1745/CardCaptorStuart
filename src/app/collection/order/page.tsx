"use client";

import React, { Suspense } from "react";
import { useCollectionApi } from "@/components/collection/useCollectionApi";
import { OrderView } from "@/components/order/OrderView";
import { useBuyingApi } from "@/components/order/useBuyingApi";
import { useWantsApi } from "@/components/wants/useWantsApi";

export default function Page() {
  const { api: cards } = useCollectionApi(), api = useBuyingApi(), wants = useWantsApi();
  if (!api || !cards || !wants) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-6xl mx-auto"><Suspense><OrderView api={api} cards={cards} wantsApi={wants} /></Suspense></div></main>;
}
