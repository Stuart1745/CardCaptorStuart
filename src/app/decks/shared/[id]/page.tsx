import { cache } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { pictureOf } from "@/lib/brew";
import { openDeck } from "@/lib/server/sharedDecks";
import { viewerOf } from "@/lib/server/events";
import { SharedDeckView } from "@/components/shared/SharedDeckView";

type Props = { params: Promise<{ id: string }> };

// Read on every visit: it shows the deck as it is now, and stops when sharing does
export const dynamic = "force-dynamic";
const load = cache(async (id: string) => openDeck(id, await viewerOf(await headers())));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = await load((await params).id);
  if (!d) return { title: "Deck not found · Cardcaptor Stuart", robots: { index: false } };
  const boss = d.cards.find(c => c.board === "commander") ?? d.cards[0], description = `A ${d.format} deck in the making. Look through it and say what you'd change.`;
  return { title: `${d.name} · Cardcaptor Stuart`, description, robots: { index: false }, openGraph: { title: d.name, description, ...(boss ? { images: [pictureOf(boss.printing, "art_crop")] } : {}) } };
}

export default async function Page({ params }: Props) {
  const d = await load((await params).id);
  if (!d) notFound();
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-7xl mx-auto"><SharedDeckView start={d} /></div></main>;
}
