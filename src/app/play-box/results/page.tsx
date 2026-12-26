"use client";

import React, { Suspense } from "react";
import { useCollectionApi } from "@/components/collection/useCollectionApi";
import { ResultsView } from "@/components/results/ResultsView";
import { useResultsApi } from "@/components/results/useResultsApi";

export default function BoxResultsPage() {
  const { api: cards } = useCollectionApi(), api = useResultsApi();
  if (!api || !cards) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-5xl mx-auto"><Suspense><ResultsView api={api} cards={cards} /></Suspense></div></main>;
}
