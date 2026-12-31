"use client";

import React from "react";
import { BrewList } from "@/components/brew/BrewList";
import { useBrewApi } from "@/components/brew/useBrewApi";
import { useCollectionApi } from "@/components/collection/useCollectionApi";

export default function BrewsPage() {
  const { api: cards } = useCollectionApi(), api = useBrewApi();
  if (!api || !cards) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-7xl mx-auto"><BrewList api={api} cards={cards} /></div></main>;
}
