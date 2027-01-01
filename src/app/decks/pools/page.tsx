"use client";

import React from "react";
import { PoolList } from "@/components/pools/PoolList";
import { usePoolsApi } from "@/components/pools/usePools";

export default function PoolsPage() {
  const api = usePoolsApi();
  if (!api) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-5xl mx-auto"><PoolList api={api} /></div></main>;
}
