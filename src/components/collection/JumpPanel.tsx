"use client";

import Link from "next/link";
import React, { useEffect, useState } from "react";
import { BellRing, TrendingUp } from "lucide-react";
import { DEFAULT_RULE, RULE_LEAST, RULE_UP, type JumpRule } from "@/lib/jumps";
import { inputCls, labelCls, neutralBtn, quietBtn } from "../formStyles";
import { useWantsApi } from "../wants/useWantsApi";
import { Problem } from "./ui";

/** Turning on the alert for owned cards that go up a lot in a week, and how much is a lot. */
export function JumpPanel() {
  const api = useWantsApi(), [got, setGot] = useState<{ rule: JumpRule | null; devices: number } | null>(null), [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!api) return;
    let gone = false;
    // The page is whole without this, so a failure isn't worth a message
    Promise.all([api.jumps.load(), api.devices.load()]).then(([rule, d]) => { if (!gone) setGot({ rule, devices: d.length }); }, () => {});
    return () => { gone = true; };
  }, [api]);
  if (!api || !got) return null;
  const { rule } = got;
  const save = async (next: JumpRule | null) => {
    setError(null); setGot({ ...got, rule: next });
    try { await api.jumps.save(next); } catch { setGot({ ...got, rule }); setError("That couldn't be saved. Check your connection and try again."); }
  };
  const pick = (k: keyof JumpRule, label: string, options: number[], show: (n: number) => string) => (
    <div className="min-w-0 flex-1 sm:flex-none sm:w-44">
      <label className={labelCls} htmlFor={`jump-${k}`}>{label}</label>
      <select id={`jump-${k}`} value={rule![k]} onChange={e => void save({ ...rule!, [k]: Number(e.target.value) })} className={inputCls}>{options.map(n => <option key={n} value={n}>{show(n)}</option>)}</select>
    </div>
  );
  return (
    <section aria-label="Price jump alerts" className="mt-10 p-4 rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        {rule ? <BellRing className="w-5 h-5 shrink-0 text-sakura-700 dark:text-sakura-300" aria-hidden /> : <TrendingUp className="w-5 h-5 shrink-0 text-paper-500 dark:text-paper-400" aria-hidden />}
        <div className="flex-1 min-w-0 basis-60">
          <h2 className="font-semibold">{rule ? "You'll hear when a card you own jumps" : "Hear when a card you own jumps in price"}</h2>
          <p className="text-sm text-paper-600 dark:text-paper-300">Checked each morning against the week before, with one alert for all of them.</p>
        </div>
        {rule ? <button type="button" onClick={() => void save(null)} className={quietBtn}>Turn off</button> : <button type="button" onClick={() => void save(DEFAULT_RULE)} className={neutralBtn}>Turn on</button>}
      </div>
      {rule && <div className="mt-4 flex gap-3">{pick("up", "Up at least", RULE_UP, n => `${n}%`)}{pick("least", "And at least", RULE_LEAST, n => `$${n} a copy`)}</div>}
      {rule && !got.devices && <p className="mt-3 text-sm">No phone or computer gets alerts yet. <Link href="/collection/wants" className="font-medium text-sakura-700 dark:text-sakura-300 underline underline-offset-2">Turn them on from the want list</Link>.</p>}
      {error && <div className="mt-3"><Problem>{error}</Problem></div>}
    </section>
  );
}
