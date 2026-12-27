import { Suspense } from "react";
import type { Metadata } from "next";
import { CardSearch } from "@/components/cards/CardSearch";

export const metadata: Metadata = { title: "Cards · Cardcaptor Stuart", description: "Look up any Magic card: what it says, its rulings, where it's legal, and what every printing costs." };

export default function Page() {
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-7xl mx-auto"><Suspense><CardSearch /></Suspense></div></main>;
}
