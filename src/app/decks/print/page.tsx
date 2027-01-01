"use client";

import React, { Suspense } from "react";
import { PrintDeck } from "@/components/print/PrintDeck";

export default function PrintDeckPage() {
  return <main className="flex-1 bg-transparent p-4 md:p-8 print:p-0"><div className="max-w-4xl mx-auto print:max-w-none"><Suspense><PrintDeck /></Suspense></div></main>;
}
