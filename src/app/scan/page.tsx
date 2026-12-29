"use client";

import React, { useMemo } from "react";
import { Bytes, doc, setDoc } from "firebase/firestore";
import { useCollectionApi } from "@/components/collection/useCollectionApi";
import { ScanView, type ScanPictures } from "@/components/scan/ScanView";
import { groupsApi } from "@/components/scan/groupsApi";
import { db } from "@/lib/firebase";

export default function ScanPage() {
  const { api, uid } = useCollectionApi();
  const groups = useMemo(() => (uid && db ? groupsApi(uid) : null), [uid]);
  if (!api) return null;
  // Pictures of what each scan saw, to measure the scanner and set the foil line. Kept in the owner's own data.
  const keep = (key: string, p: ScanPictures) => {
    if (!db || !uid) return;
    const data = "photo" in p ? { photo: Bytes.fromUint8Array(p.photo) } : { looks: p.looks.map(l => Bytes.fromUint8Array(l)) };
    void setDoc(doc(db, "users", uid, "scanPictures", key), { at: new Date().toISOString(), ...data }).catch(() => {});
  };
  return <main className="flex-1 bg-transparent p-4 md:p-8"><h1 className="sr-only">Scan cards</h1><ScanView api={api} keep={keep} groups={groups} /></main>;
}
