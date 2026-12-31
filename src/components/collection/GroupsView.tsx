"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronDown, Loader2, ScanLine } from "lucide-react";
import { cardPrice, formatPrice, knownPrintings, pricePrintings, type PriceRows } from "@/lib/cardPrices";
import { groupResult, type CostGroup, type GroupResult } from "@/lib/scan/groups";
import { track } from "@/lib/usage";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { DayCost, dayName } from "../scan/ScanGroups";
import { Dialog, Problem, cardImage, downCls, plural, readPaid, signed, upCls } from "./ui";
import { useCollection, type CollectionApi } from "./useCollection";
import { useCostGroups } from "./useCostGroups";

const soft = "text-paper-600 dark:text-paper-300", TOP = 8;
const gainCls = (n: number) => `tabular-nums ${n >= 0 ? upCls : downCls}`;
const share = (gain: number, cost: number) => (cost > 0 ? ` (${gain >= 0 ? "+" : "−"}${Math.abs(Math.round((100 * gain) / cost)).toLocaleString("en-US")}%)` : "");

/** What each group of cards cost together, and what those cards are worth today. */
export function GroupsView({ api }: { api: CollectionApi }) {
  const { binders, loadError, change, saving, notice } = useCollection(api);
  const { note, takeBack, settled } = useCostGroups(api.costs);
  const [groups, setGroups] = useState<CostGroup[] | null>(null), [failed, setFailed] = useState(false);
  const [rows, setRows] = useState<PriceRows | null>(null), [pricing, setPricing] = useState(false), [short, setShort] = useState(false), [tries, setTries] = useState(0);
  const [dialog, setDialog] = useState<"cost" | { edit: CostGroup } | null>(null), [costing, setCosting] = useState(false), [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setGroups(await api.costs!.load()); setFailed(false); } catch { setFailed(true); }
  }, [api]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the database
  useEffect(() => { void load(); }, [load]);

  const ids = useMemo(() => [...new Set((groups ?? []).flatMap(g => g.cards.filter(c => !c.proxy).map(c => c.id)))].sort().join(","), [groups]);
  useEffect(() => {
    if (!ids) return;
    const stop = new AbortController();
    void (async () => {
      // What this browser remembers first, then today's
      setRows(knownPrintings()); setPricing(true); setShort(false);
      const got = await pricePrintings(ids.split(","), undefined, stop.signal).catch(() => null);
      if (stop.signal.aborted) return;
      if (got) setRows(got.rows);
      setShort(!got?.complete); setPricing(false);
    })();
    return () => stop.abort();
  }, [ids, tries]);

  // A cost that was refused is taken back out of the list
  const refused = costing && !!notice?.bad;
  useEffect(() => { if (refused) void takeBack().then(load); }, [refused, takeBack, load]);

  const results = useMemo(() => (groups && rows ? new Map(groups.map(g => [g.id, groupResult(g, c => cardPrice(rows, c))])) : new Map<string, GroupResult>()), [groups, rows]);
  const cost = (groups ?? []).reduce((n, g) => n + g.cost, 0), worth = [...results.values()].reduce((n, r) => n + r.worth, 0);

  const remove = async (g: CostGroup) => {
    setProblem(null);
    try { await api.costs!.remove(g.id); setGroups(l => (l ?? []).filter(x => x.id !== g.id)); track("cost group", { did: "removed" }); } catch { setProblem("That couldn't be removed. Try again."); }
  };
  const undo = () => { setCosting(false); void takeBack().then(load); change(notice!.undo!, "Undone", false); };

  return (
    <>
      <Link href="/collection" className={`${quietBtn} -ml-3`}><ArrowLeft className="w-4 h-4" aria-hidden /> Collection</Link>
      <h1 className="text-3xl font-brand font-bold mb-2"><span className="washi">Profit by group</span></h1>
      <p className={`mb-5 max-w-prose ${soft}`}>What cards cost together, against what they&apos;re worth today. A group keeps every card it came with, even ones you&apos;ve since traded or sold.</p>
      {(loadError || problem) && <div className="mb-4"><Problem>{problem ?? loadError}</Problem></div>}
      {(saving || notice) && <p role="status" className={`mb-4 text-sm font-medium ${notice?.bad ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-400"}`}>{saving ? "Saving…" : <>{notice!.text}.{costing && notice!.undo && <> <button type="button" onClick={undo} className="underline underline-offset-2">Undo</button></>}</>}</p>}

      {failed ? <div className="space-y-3"><Problem>Your groups couldn&apos;t be loaded. Check your connection and try again.</Problem><button type="button" onClick={() => void load()} className={neutralBtn}>Try again</button></div>
        : !groups ? <p role="status" className={`flex items-center gap-2 ${soft}`}><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading your groups…</p>
        : groups.length === 0 ? (
          <div className="max-w-prose">
            <p className="font-semibold">No groups yet</p>
            <p className={`mt-1 mb-4 ${soft}`}>Fill in &ldquo;Cost of all&rdquo; when you scan, and the group shows up here once it&apos;s in your collection. For cards you added earlier, set what a day&apos;s cards cost.</p>
          </div>
        ) : (
          <>
            {rows && groups.length > 1 && (
              <dl className="grid grid-cols-3 gap-3 mb-5 tabular-nums">
                {([["Cost", formatPrice(cost), ""], ["Worth today", formatPrice(worth), ""], [worth >= cost ? "Up" : "Down", formatPrice(Math.abs(worth - cost)), gainCls(worth - cost)]] as const).map(([k, v, cls]) => <div key={k} className="min-w-0"><dt className={`text-sm ${soft}`}>{k}</dt><dd className={`text-lg sm:text-2xl font-semibold ${cls}`}>{v}</dd></div>)}
              </dl>
            )}
            {pricing && <p role="status" className={`mb-3 flex items-center gap-2 text-sm ${soft}`}><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Getting today&apos;s prices…</p>}
            {short && <div className="mb-3 flex flex-wrap items-center gap-3"><Problem>Some of today&apos;s prices couldn&apos;t be loaded, so older ones are used.</Problem><button type="button" onClick={() => setTries(n => n + 1)} className={neutralBtn}>Try again</button></div>}
            <ul className="mb-6 divide-y divide-paper-200 dark:divide-paper-800 border-y border-paper-200 dark:border-paper-800">
              {groups.map(g => {
                const r = results.get(g.id);
                return (
                  <li key={g.id}>
                    <details className="group" onToggle={e => { if (e.currentTarget.open) track("cost group", { did: "opened", cards: g.count }); }}>
                      <summary className="flex items-start gap-3 py-3.5 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                        <ChevronDown className="w-5 h-5 mt-0.5 shrink-0 text-paper-500 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
                        <span className="flex-1 min-w-0"><span className="block font-semibold break-words">{g.name}</span><span className={`block text-sm ${soft}`}>{dayName(g.on)}, {plural(g.count, "card")}, cost {formatPrice(g.cost)}</span></span>
                        {r && <span className="shrink-0 text-right"><span className={`block font-semibold ${gainCls(r.gain)}`}>{signed(r.gain, formatPrice)}</span><span className={`block text-sm tabular-nums ${soft}`}>worth {formatPrice(r.worth)}</span></span>}
                      </summary>
                      {r && (
                        <div className="pb-5 sm:pl-8">
                          <p className={`text-sm ${soft}`}>{r.gain >= 0 ? "Up" : "Down"} <span className={`font-semibold ${gainCls(r.gain)}`}>{formatPrice(Math.abs(r.gain))}{share(r.gain, g.cost)}</span>.{r.unpriced > 0 && ` ${plural(r.unpriced, "card has", "cards have")} no price today and ${r.unpriced === 1 ? "counts" : "count"} as $0.`}</p>
                          <h3 className="mt-3 mb-1 text-sm font-semibold">{r.cards.length > TOP ? "Worth the most" : "Cards"}</h3>
                          <ul>
                            {r.cards.slice(0, TOP).map((c, i) => (
                              <li key={`${c.id}${c.f ?? ""}${i}`} className="flex items-center gap-3 py-1.5">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={cardImage(c.id, "small")} alt="" loading="lazy" className="w-9 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
                                <span className="flex-1 min-w-0 break-words">{c.q > 1 && `${c.q} `}{c.n}{c.f && <span className={`text-sm ${soft}`}> {c.f}</span>}</span>
                                <span className="shrink-0 text-right tabular-nums"><span className="block font-medium">{c.worth === null ? "No price" : formatPrice(c.worth * c.q)}</span>{c.p !== undefined && <span className={`block text-xs ${soft}`}>cost {formatPrice(c.p * c.q)}</span>}</span>
                              </li>
                            ))}
                          </ul>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" onClick={() => setDialog({ edit: g })} className={neutralBtn}>Change name or cost</button>
                            <button type="button" onClick={() => { if (window.confirm(`Take "${g.name}" off this list? Its cards stay in your collection.`)) void remove(g); }} className={quietBtn}>Take off this list</button>
                          </div>
                        </div>
                      )}
                    </details>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      {groups && (
        <div className="flex flex-wrap gap-2">
          {!!binders?.some(b => b.cards.length) && <button type="button" onClick={() => setDialog("cost")} className={groups.length ? neutralBtn : primaryBtn}>Set what earlier cards cost</button>}
          <Link href="/scan" className={neutralBtn}><ScanLine className="w-4 h-4" aria-hidden /> Scan cards</Link>
        </div>
      )}

      {dialog === "cost" && binders && (
        <DayCost binders={binders} onClose={() => setDialog(null)} onSave={(ops, done, g) => {
          const wrong = ops.length ? change(ops, done) : null;
          if (!wrong) { track("scan cost", { ops: ops.length }); setCosting(true); note(g, true); void settled().then(load); }
          return wrong;
        }} />
      )}
      {dialog !== null && dialog !== "cost" && <EditGroup group={dialog.edit} onClose={() => setDialog(null)} onSave={async g => { await api.costs!.save(g); setGroups(l => (l ?? []).map(x => (x.id === g.id ? g : x))); }} />}
    </>
  );
}

function EditGroup({ group, onSave, onClose }: { group: CostGroup; onSave: (g: CostGroup) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(group.name), [cost, setCost] = useState(String(group.cost)), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const total = readPaid(cost);
    if (total === null || total === undefined) return setError("Type what they cost as a number, like 41 or 41.50.");
    setBusy(true); setError(null);
    // Each card's share goes up or down with the total
    const by = group.cost > 0 ? total / group.cost : null;
    try { await onSave({ ...group, name: name.trim() || group.name, cost: total, cards: by === null || by === 1 ? group.cards : group.cards.map(c => (c.p === undefined ? c : { ...c, p: Math.round(c.p * by * 100) / 100 })) }); onClose(); }
    catch { setError("That couldn't be saved. Check your connection and try again."); setBusy(false); }
  };
  return (
    <Dialog title="Change this group" onClose={onClose} footer={<div className="flex justify-end"><button type="submit" form="edit-group" disabled={busy} className={primaryBtn}>{busy ? "Saving…" : "Save"}</button></div>}>
      <form id="edit-group" onSubmit={e => void save(e)} noValidate className="space-y-4">
        <div><label className={labelCls} htmlFor="group-name">Group name</label><input id="group-name" value={name} maxLength={60} onChange={e => setName(e.target.value)} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="group-cost">Cost of all ($)</label><input id="group-cost" inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} className={inputCls} /></div>
        <p className={`text-sm ${soft}`}>This changes the group here. What is recorded as paid for each card in your collection stays as it is; &ldquo;Set what earlier cards cost&rdquo; changes that.</p>
        {error && <Problem>{error}</Problem>}
      </form>
    </Dialog>
  );
}
