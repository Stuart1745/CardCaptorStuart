"use client";

import React from "react";
import { addDoc, collection } from "firebase/firestore";
import { useCollectionApi } from "@/components/collection/useCollectionApi";
import { ScanView, type ScanLog } from "@/components/scan/ScanView";
import { db } from "@/lib/firebase";

const base64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };

export default function ScanPage() {
  const { api, uid } = useCollectionApi();
  if (!api) return null;
  // What each scan saw and what was saved, to measure the scanner and set the foil line. Kept in the owner's own data.
  const log = (entries: ScanLog[]) => {
    if (!db || !uid) return;
    const col = collection(db, "users", uid, "scanLog");
    for (const { looks, ...e } of entries) void addDoc(col, { ...e, looks: looks.map(base64) }).catch(() => {});
  };
  return <main className="flex-1 bg-transparent p-4 md:p-8"><h1 className="sr-only">Scan cards</h1><ScanView api={api} log={log} /></main>;
}
