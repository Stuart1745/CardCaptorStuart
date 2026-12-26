import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { countOf } from "@/lib/collection";
import { openShare } from "@/lib/server/tradeBinder";
import { TradeBinderView } from "@/components/trades/TradeBinderView";

type Props = { params: Promise<{ id: string }> };

// Read on every visit: it shows what is in the binders now, and stops when sharing does
export const dynamic = "force-dynamic";
const load = cache(openShare);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const b = await load((await params).id);
  if (!b) return { title: "Trade binder not found · Cardcaptor Stuart", robots: { index: false } };
  const description = `${countOf(b.cards).toLocaleString("en-US")} cards for trade. Pick the ones you want and send the list.`;
  return { title: `${b.title} · Cardcaptor Stuart`, description, robots: { index: false }, openGraph: { title: b.title, description } };
}

export default async function Page({ params }: Props) {
  const b = await load((await params).id);
  if (!b) notFound();
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-7xl mx-auto"><TradeBinderView binder={b} /></div></main>;
}
