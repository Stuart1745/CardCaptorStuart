"use client";

import React from "react";
import { GroupsView } from "@/components/collection/GroupsView";
import { useCollectionApi } from "@/components/collection/useCollectionApi";

export default function GroupsPage() {
  const { api } = useCollectionApi();
  if (!api) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-3xl mx-auto"><GroupsView api={api} /></div></main>;
}
