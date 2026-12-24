"use client";

import React, { Suspense } from "react";
import { TradeView } from "@/components/collection/TradeView";
import { useCollectionApi } from "@/components/collection/useCollectionApi";

export default function Page() {
  const { api } = useCollectionApi();
  if (!api) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-7xl mx-auto"><Suspense><TradeView api={api} /></Suspense></div></main>;
}
