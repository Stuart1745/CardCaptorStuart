"use client";

import React from "react";
import { ReportView } from "@/components/collection/ReportView";
import { useCollectionApi } from "@/components/collection/useCollectionApi";

export default function ReportPage() {
  const { api } = useCollectionApi();
  if (!api) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8 print:p-0"><div className="max-w-4xl mx-auto print:max-w-none"><ReportView api={api} /></div></main>;
}
