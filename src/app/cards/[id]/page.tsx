import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CardPage } from "@/components/cards/CardPage";
import { picturesOf } from "@/lib/cardSearch";
import { scryfallCard } from "@/lib/server/scryfallCard";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await scryfallCard((await params).id), robots = { index: false };
  if (!c) return { title: "Card · Cardcaptor Stuart", robots };
  const description = `${c.type_line ?? "Magic card"}. ${c.set_name} #${c.collector_number}. Rules text, rulings, legality and what every printing costs.`;
  return { title: `${c.name} · Cardcaptor Stuart`, description, robots, openGraph: { title: c.name, description, images: picturesOf(c).slice(0, 1) } };
}

export default async function Page({ params }: Props) {
  const { id } = await params, card = await scryfallCard(id);
  if (card === null) notFound();
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-6xl mx-auto"><CardPage key={id} id={id} given={card} /></div></main>;
}
