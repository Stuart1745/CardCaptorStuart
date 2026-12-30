"use client";

import { useEffect, useState } from "react";
import { readStaples, type Staple, type StapleFile } from "@/lib/staples";

let asked: Promise<Staple[]> | null = null;
const ask = () => (asked ??= fetch("/build/staples.json").then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<StapleFile>; }).then(readStaples).catch(e => { asked = null; throw e; }));

/** The most-played Commander cards, once `on` */
export function useStaples(on: boolean): { all: Staple[] | null; failed: boolean } {
  const [all, setAll] = useState<Staple[] | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!on) return;
    let live = true;
    ask().then(l => { if (live) setAll(l); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [on]);
  return { all, failed };
}
