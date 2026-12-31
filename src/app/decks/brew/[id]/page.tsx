"use client";

import React from "react";
import { useParams } from "next/navigation";
import { BrewView } from "@/components/brew/BrewView";
import { useBrewApi } from "@/components/brew/useBrewApi";
import { useCollectionApi } from "@/components/collection/useCollectionApi";
import { useBuyingApi } from "@/components/order/useBuyingApi";
import { useWantsApi } from "@/components/wants/useWantsApi";

export default function BrewPage() {
  const id = decodeURIComponent(useParams().id as string), { api: cards } = useCollectionApi(), api = useBrewApi(), wants = useWantsApi(), buying = useBuyingApi();
  if (!api || !cards || !wants || !buying) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8 pb-24"><div className="max-w-7xl mx-auto"><BrewView key={id} id={id} api={api} cards={cards} wantsApi={wants} buying={buying} /></div></main>;
}
