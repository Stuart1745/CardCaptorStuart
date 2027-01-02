"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { isOver, type EventView } from "@/lib/events";
import { POOL_KINDS, colorsOf, count, deckSize, newPool, record, recordText, type Pool, type PoolKind } from "@/lib/pools";
import { track } from "@/lib/usage";
import { Dialog, Problem, plural, todayDate } from "../collection/ui";
import { longDate } from "../collection/ValueChart";
import { inputCls, labelCls, neutralBtn, primaryBtn } from "../formStyles";
import { ManaIcon } from "../ManaIcon";
import { Choices, panelCls, soft } from "../brew/parts";
import { SetPick, useDraftSets } from "./SetPick";
import { useEventsApi } from "../useEventsApi";
import { keepPool, type PoolsApi } from "./usePools";

export const Colors = ({ of }: { of: string }) => <span className="inline-flex items-center gap-1 align-middle">{[...of].map(c => <ManaIcon key={c} symbol={c.toUpperCase()} size={c === c.toUpperCase() ? 20 : 14} />)}</span>;

export function PoolList({ api }: { api: PoolsApi }) {
  const [pools, setPools] = useState<Pool[] | null>(null), [failed, setFailed] = useState(false), [adding, setAdding] = useState(false);
  const load = React.useCallback(() => { api.load().then(l => { setPools(l); setFailed(false); }).catch(() => setFailed(true)); }, [api]);
  useEffect(load, [load]);
  const played = pools?.filter(p => p.rounds.length) ?? [], all = record(played.flatMap(p => p.rounds));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-3xl font-brand font-bold"><span className="washi">Event pools</span></h1><p className={`mt-1 ${soft}`}>Prereleases, sealed nights and drafts: what you opened, the deck you made of it, and how it did.</p></div>
        <button type="button" onClick={() => setAdding(true)} className={primaryBtn}><Plus className="w-4 h-4" aria-hidden /> New pool</button>
      </div>
      {failed && <div className="space-y-2"><Problem>Your pools couldn&apos;t be loaded. Check your connection.</Problem><button type="button" onClick={load} className={neutralBtn}>Try again</button></div>}
      {!pools && !failed && <p role="status">Loading your pools…</p>}
      {played.length > 1 && <p><strong className="tabular-nums">{all.won}-{all.lost}{all.drawn ? `-${all.drawn}` : ""}</strong> in matches over {plural(played.length, "event")}</p>}
      {pools?.length === 0 && <div className={`p-6 max-w-prose ${panelCls}`}><p className="font-semibold">No pools yet</p><p className={`mt-1 ${soft}`}>At your next prerelease, lay the whole pool out on your mat, take one picture of it, and build your deck here.</p></div>}
      {pools && pools.length > 0 && (
        <ul className={`divide-y divide-paper-200 dark:divide-paper-800 overflow-hidden ${panelCls}`}>{pools.map(p => {
          const n = count(p.cards), colors = colorsOf(p.cards);
          return (
            <li key={p.id}><Link href={`/decks/pools/${p.id}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-paper-50 dark:hover:bg-paper-800/60">
              <span className="min-w-0"><span className="block font-bold text-lg leading-tight break-words">{p.name}</span>{p.deck && <span className="block mt-0.5 font-medium break-words">{p.deck}</span>}<span className={`block mt-0.5 text-sm ${soft}`}>{p.kind} · {longDate(p.on)} · {n ? plural(n, "card") : "empty"}{n > 0 && deckSize(p) > 0 && `, ${deckSize(p)} in the deck`}</span></span>
              <span className="shrink-0 text-right">{p.rounds.length > 0 && <span className="block text-xl font-bold tabular-nums">{recordText(p.rounds)}</span>}{colors && <Colors of={colors} />}</span>
            </Link></li>
          );
        })}</ul>
      )}
      {adding && <NewPool api={api} taken={pools?.map(p => p.name) ?? []} onClose={() => setAdding(false)} />}
    </div>
  );
}

const AS: Record<PoolKind, string> = { Prerelease: " prerelease", Sealed: " sealed", Draft: " draft", Other: "" };
/** "Star Trek prerelease", and "Star Trek prerelease 2" for the next kit */
function nameFor(set: string | undefined, kind: PoolKind, taken: string[]): string {
  if (!set) return "";
  const name = set + AS[kind]; let n = 1;
  while (taken.includes(n > 1 ? `${name} ${n}` : name)) n++;
  return n > 1 ? `${name} ${n}` : name;
}

function NewPool({ api, taken, onClose }: { api: PoolsApi; taken: string[]; onClose: () => void }) {
  const router = useRouter(), { call } = useEventsApi(), sets = useDraftSets(), [set, setSet] = useState("");
  const [v, setV] = useState<{ /** null: named after the set */ name: string | null; kind: PoolKind; on: string; eventId: string }>({ name: null, kind: "Prerelease", on: todayDate(), eventId: "" }), [events, setEvents] = useState<EventView[]>([]), [busy, setBusy] = useState(false);
  useEffect(() => { let gone = false; call<{ events: EventView[] }>().then(d => { if (!gone) setEvents([...d.events.filter(e => !e.cancelled)].sort((a, b) => Number(isOver(a)) - Number(isOver(b)) || b.startsAt.localeCompare(a.startsAt)).slice(0, 20)); }).catch(() => { /* the pool can do without */ }); return () => { gone = true; }; }, [call]);
  const name = v.name ?? nameFor(sets?.find(s => s.code === set.toUpperCase())?.name, v.kind, taken);
  const make = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    const { eventId, kind, on } = v, p = newPool({ name, kind, on, ...(set ? { picks: [set] } : {}), ...(eventId ? { eventId } : {}) });
    // Kept here first, so it opens even where the signal is poor
    keepPool(p, true); void api.save(p).catch(() => {});
    track("pool made", { kind: p.kind, event: !!eventId, set: set || "none" });
    router.push(`/decks/pools/${p.id}`);
  };
  return (
    <Dialog title="New pool" onClose={onClose}>
      <form onSubmit={e => void make(e)} className="space-y-4">
        <div><span className={labelCls}>Format</span><Choices label="Format" options={POOL_KINDS.map(k => [k, k] as const)} value={v.kind} onPick={kind => setV({ ...v, kind })} className="w-full" /></div>
        <SetPick sets={sets} value={set} onPick={setSet} />
        <div><label htmlFor="pool-name" className={labelCls}>Name</label><input id="pool-name" value={name} maxLength={80} onChange={e => setV({ ...v, name: e.target.value })} placeholder={v.kind === "Draft" ? "Friday draft" : "The Hobbit prerelease"} className={inputCls} />{v.kind !== "Draft" && <p className={`mt-1 text-sm ${soft}`}>More than one kit? Make a pool for each.</p>}</div>
        <div><label htmlFor="pool-on" className={labelCls}>Day</label><input id="pool-on" type="date" required value={v.on} onChange={e => setV({ ...v, on: e.target.value })} className={inputCls} /></div>
        {events.length > 0 && <div><label htmlFor="pool-event" className={labelCls}>At one of your events</label><select id="pool-event" value={v.eventId} onChange={e => { const ev = events.find(x => x.id === e.target.value); setV({ ...v, eventId: e.target.value, name: v.name || (ev?.title ?? "") }); }} className={inputCls}><option value="">No, somewhere else</option>{events.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}</select></div>}
        <div className="flex justify-end"><button type="submit" disabled={busy} className={primaryBtn}>Make the pool</button></div>
      </form>
    </Dialog>
  );
}
