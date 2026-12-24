"use client";

import React, { Suspense } from "react";
import { SetProgress } from "@/components/collection/SetProgress";
import { useCollectionApi } from "@/components/collection/useCollectionApi";

export default function Page() {
  const { api } = useCollectionApi();
  if (!api) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-7xl mx-auto"><Suspense><SetProgress api={api} /></Suspense></div></main>;
}
