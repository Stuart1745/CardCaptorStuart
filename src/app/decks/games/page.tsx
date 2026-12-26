"use client";

import React, { Suspense, useEffect } from "react";
import { useRouter } from "next/navigation";
import { GameLog } from "@/components/games/GameLog";
import { useGamesApi } from "@/components/games/useGames";

export default function GamesPage() {
  const { api, loading } = useGamesApi(), router = useRouter();
  // The log has friends' names in it, so it is only the owner's
  useEffect(() => { if (!loading && !api) router.replace("/decks"); }, [loading, api, router]);
  if (!api) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-7xl mx-auto"><Suspense><GameLog api={api} /></Suspense></div></main>;
}
