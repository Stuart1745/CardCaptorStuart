"use client";

import React, { Suspense } from "react";
import { useBrewApi } from "@/components/brew/useBrewApi";
import { PullView } from "@/components/collection/PullView";
import { useCollectionApi } from "@/components/collection/useCollectionApi";

export default function Page() {
  const { api } = useCollectionApi(), brews = useBrewApi();
  if (!api || !brews) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-6xl mx-auto"><Suspense><PullView api={api} brews={brews} /></Suspense></div></main>;
}
