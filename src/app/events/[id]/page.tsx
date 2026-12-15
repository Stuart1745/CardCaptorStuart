import { cache } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { eventSummary, readEvent, viewEvent, viewerOf } from "@/lib/server/events";
import { EventPage } from "./EventPage";

type Props = { params: Promise<{ id: string }> };

/** The event as this visitor may see it. The host signs in in the browser, so their view loads after. */
const load = cache(async (id: string) => {
  const doc = await readEvent(id);
  return doc && viewEvent(doc, await viewerOf(await headers()));
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const event = await load((await params).id);
  if (!event) return { title: "Event not found · Cardcaptor Stuart" };
  const title = `${event.title} · Cardcaptor Stuart`, description = eventSummary(event);
  return {
    title, description, robots: { index: false },
    openGraph: { title: event.title, description, ...(event.box?.imageUrl ? { images: [event.box.imageUrl] } : {}) },
  };
}

export default async function Page({ params }: Props) {
  const event = await load((await params).id);
  if (!event) notFound();
  return <EventPage initial={event} />;
}
