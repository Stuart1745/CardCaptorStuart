"use client";

import React, { Suspense } from "react";
import { CollectionView } from "@/components/collection/CollectionView";
import { useCollectionApi } from "@/components/collection/useCollectionApi";

export default function CollectionPage() {
  const { api } = useCollectionApi();
  if (!api) return null;
  return (
    <main className="flex-1 bg-transparent p-4 md:p-8">
      <div className="max-w-7xl mx-auto"><Suspense><CollectionView api={api} /></Suspense></div>
    </main>
  );
}
