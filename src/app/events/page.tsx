import type { Metadata } from "next";
import { EventList } from "./EventList";

export const metadata: Metadata = { title: "Events · Cardcaptor Stuart" };

export default function EventsPage() {
  return <EventList />;
}
