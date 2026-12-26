import type { Metadata } from "next";
import { LifeCounter } from "@/components/life/LifeCounter";

export const metadata: Metadata = { title: "Life counter · Cardcaptor Stuart", description: "Life totals, commander damage, poison and turns for up to six players on one phone." };

export default function Page() { return <LifeCounter />; }
