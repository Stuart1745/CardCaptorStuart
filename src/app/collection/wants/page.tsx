"use client";

import React, { Suspense } from "react";
import { useCollectionApi } from "@/components/collection/useCollectionApi";
import { useBuyingApi } from "@/components/order/useBuyingApi";
import { WantsView } from "@/components/wants/WantsView";
import { useWantsApi } from "@/components/wants/useWantsApi";

export default function WantsPage() {
  const { api: cards } = useCollectionApi(), api = useWantsApi(), buying = useBuyingApi();
  if (!api || !cards) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-4xl mx-auto"><Suspense><WantsView api={api} cards={cards} orders={buying?.orders.load} /></Suspense></div></main>;
}
