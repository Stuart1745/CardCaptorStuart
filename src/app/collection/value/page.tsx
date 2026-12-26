"use client";

import React, { Suspense } from "react";
import { ValueView } from "@/components/collection/ValueView";
import { useCollectionApi } from "@/components/collection/useCollectionApi";

export default function ValuePage() {
  const { api } = useCollectionApi();
  if (!api) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-7xl mx-auto"><Suspense><ValueView api={api} /></Suspense></div></main>;
}
