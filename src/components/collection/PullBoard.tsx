"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Check, CircleCheck, MoreHorizontal } from "lucide-react";
import type { CollectionBinder, CollectionCard } from "@/lib/collection";
import { knownPrintings, pricePrintings, type PriceRows } from "@/lib/cardPrices";
import { byBinder, othersOf, type PullRow } from "@/lib/pull";
import { FILE_ORDERS, fileOrder, type FileOrder } from "@/lib/putAway";
import { inputCls, labelCls, neutralBtn, quietBtn } from "../formStyles";
import { BinderMark, SetSymbol } from "./BinderPicker";
import { useSets } from "./putAwayApi";
import { Dialog, aboutCopy, cardImage, plural } from "./ui";

/** The same choice as on Put away: how the owner's cards are filed */
const ORDER = "ccs-file-order", soft = "text-paper-600 dark:text-paper-300";
const finish = (c: CollectionCard) => (c.f === "etched" ? "Etched" : c.f ? "Foil" : "");

/** Keep the screen on: the phone lies next to the binders while hands are busy */
function useAwake() {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null, gone = false;
    const ask = () => { if (document.visibilityState === "visible") void navigator.wakeLock.request("screen").then(l => { if (gone) void l.release(); else lock = l; }, () => { /* low battery */ }); };
    ask(); document.addEventListener("visibilitychange", ask);
    return () => { gone = true; document.removeEventListener("visibilitychange", ask); void lock?.release().catch(() => {}); };
  }, []);
}

/**
 * Cards to take out of the binders, one binder at a time, to tick off. `binders` say where a card's other
 * copies are; those that are in a deck aren't offered.
 */
export function PullBoard({ rows, binders, got, onGot, onSwap, onLost, children }: {
  rows: PullRow[]; binders: CollectionBinder[]; got: Record<string, number>; onGot: (rows: PullRow[], on: boolean) => void;
  /** Take another copy instead */ onSwap?: (row: PullRow, at: string) => void;
  /** It isn't in that binder */ onLost: (row: PullRow) => void;
  /** Next to the order the cards are filed in */ children?: React.ReactNode;
}) {
  useAwake();
  const sets = useSets(), [prices, setPrices] = useState<PriceRows | null>(null), [about, setAbout] = useState<PullRow | null>(null);
  const [order, setOrder] = useState<FileOrder>(() => { try { const o = localStorage.getItem(ORDER) ?? ""; return o in FILE_ORDERS ? o as FileOrder : "number"; } catch { return "number"; } });
  // Only for their colors, when that is how they are filed
  const ids = order === "color" ? [...new Set(rows.map(r => r.card.id))].sort().join() : "";
  useEffect(() => {
    if (!ids) return;
    const stop = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from this browser's storage
    setPrices(knownPrintings());
    void pricePrintings(ids.split(","), undefined, stop.signal).then(r => { if (!stop.signal.aborted) setPrices(r.rows); }, () => { /* by number then */ });
    return () => stop.abort();
  }, [ids]);
  const shelves = useMemo(() => byBinder(rows, binders, fileOrder(order, id => prices?.[id]?.[3])), [rows, binders, order, prices]);
  const out = (r: PullRow) => (got[r.at] ?? 0) >= r.q;
  return (
    <>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 mb-6">
        <div><label className={labelCls} htmlFor="pull-order">My binders are in order of</label><select id="pull-order" value={order} onChange={e => { const o = e.target.value as FileOrder; setOrder(o); try { localStorage.setItem(ORDER, o); } catch { /* private mode */ } }} className={`${inputCls} min-h-11 !w-auto`}>{Object.entries(FILE_ORDERS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        {children}
      </div>
      <ol className="grid lg:grid-cols-2 gap-4 items-start">
        {shelves.map(({ binder, sets: groups, q }) => {
          const all = groups.flatMap(g => g.rows), done = all.filter(out).reduce((n, r) => n + r.q, 0), whole = done === q;
          return (
            <li key={binder.id} className="rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900 overflow-hidden">
              <div className="flex items-center gap-3 px-4 pt-4 pb-3">
                <span className="text-sakura-700 dark:text-sakura-300"><BinderMark binder={binder} sets={sets} className="w-8 h-8" /></span>
                <div className="flex-1 min-w-0">
                  <h2 className="text-lg font-semibold leading-snug break-words">{binder.binder}</h2>
                  <p className={`text-sm tabular-nums ${whole ? "font-semibold text-emerald-700 dark:text-emerald-400" : soft}`}>{whole ? `All ${q === 1 ? "done" : `${q} are out`}` : done ? `${done} of ${q} are out` : plural(q, "card")}</p>
                </div>
                {whole ? <CircleCheck className="w-6 h-6 text-emerald-700 dark:text-emerald-400" aria-hidden /> : all.length > 1 && <button type="button" onClick={() => onGot(all, true)} className={`${quietBtn} -mr-3 min-h-11`}>Tick all</button>}
              </div>
              {groups.map(g => (
                <React.Fragment key={g.s}>
                  {groups.length > 1 && <h3 className={`flex items-center gap-2 px-4 py-1.5 text-sm font-medium bg-paper-50 dark:bg-paper-950 ${soft}`}><SetSymbol set={g.s} sets={sets} className="w-4 h-4" />{sets?.[g.s]?.n ?? g.rows[0].card.sn}</h3>}
                  <ul className="divide-y divide-paper-100 dark:divide-paper-800 border-t border-paper-100 dark:border-paper-800">
                    {g.rows.map(r => {
                      const on = out(r), c = r.card;
                      return (
                        <li key={r.at} className="flex items-center">
                          <label className="flex-1 min-w-0 flex items-center gap-3 pl-4 py-2 cursor-pointer">
                            <input type="checkbox" className="sr-only peer" checked={on} onChange={e => onGot([r], e.target.checked)} aria-label={`${r.q > 1 ? `${r.q} ` : ""}${c.n}, ${c.s.toUpperCase()} ${c.cn}${finish(c) && `, ${finish(c)}`}`} />
                            <span aria-hidden className={`w-7 h-7 shrink-0 grid place-items-center rounded-lg border-2 peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-sakura-500 dark:peer-focus-visible:ring-offset-paper-900 ${on ? "bg-sakura-700 border-sakura-700 text-white dark:bg-sakura-300 dark:border-sakura-300 dark:text-sakura-950" : "border-paper-400 dark:border-paper-600"}`}>{on && <Check className="w-5 h-5" strokeWidth={3} />}</span>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={cardImage(c.id, "small")} alt="" loading="lazy" className={`w-11 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800 ${on ? "opacity-50" : ""}`} />
                            <span className="min-w-0">
                              <span className={`block font-medium leading-snug ${on ? `line-through decoration-1 ${soft}` : ""}`}>{r.q > 1 && <strong className="tabular-nums">{r.q}× </strong>}{c.n}</span>
                              <span className={`block text-sm tabular-nums ${soft}`}>#{c.cn}{finish(c) && <strong className="ml-1.5 font-semibold text-sakura-700 dark:text-sakura-300">{finish(c)}</strong>}{aboutCopy(c) && `, ${aboutCopy(c)}`}</span>
                            </span>
                          </label>
                          <button type="button" onClick={() => setAbout(r)} aria-label={`More about ${c.n}`} className={`${quietBtn} min-w-11 min-h-11 mr-1 justify-center shrink-0`}><MoreHorizontal className="w-5 h-5" aria-hidden /></button>
                        </li>
                      );
                    })}
                  </ul>
                </React.Fragment>
              ))}
            </li>
          );
        })}
      </ol>
      {about && <AboutCopy row={about} others={onSwap ? othersOf(about, binders) : []} from={binders.find(b => b.id === about.from)?.binder ?? ""} setName={sets?.[about.card.s]?.n ?? about.card.sn} onSwap={at => { onSwap!(about, at); setAbout(null); }} onLost={() => { onLost(about); setAbout(null); }} onClose={() => setAbout(null)} />}
    </>
  );
}

function AboutCopy({ row, others, from, setName, onSwap, onLost, onClose }: { row: PullRow; others: ReturnType<typeof othersOf>; from: string; setName: string; onSwap: (at: string) => void; onLost: () => void; onClose: () => void }) {
  const c = row.card;
  return (
    <Dialog title={c.n} onClose={onClose}>
      <div className="space-y-5">
        <div className="flex gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cardImage(c.id, "normal")} alt={c.n} className="w-36 sm:w-44 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800 self-start" />
          <div className="min-w-0 space-y-3">
            <p><strong className="block">In {from}</strong>{setName} #{c.cn}{finish(c) && `, ${finish(c).toLowerCase()}`}{aboutCopy(c) && `, ${aboutCopy(c)}`}</p>
            <button type="button" onClick={onLost} className={`${neutralBtn} min-h-11 text-left`}>It isn&apos;t in there</button>
          </div>
        </div>
        {others.length > 0 && (
          <section>
            <h3 className="font-semibold mb-1">Take another copy</h3>
            <ul className="divide-y divide-paper-100 dark:divide-paper-800">
              {others.slice(0, 20).map(x => (
                <li key={x.at}><button type="button" onClick={() => onSwap(x.at)} className="w-full flex items-center gap-3 py-2 text-left rounded-lg hover:bg-paper-50 dark:hover:bg-paper-800">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={cardImage(x.card.id, "small")} alt="" loading="lazy" className="w-10 shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
                  <span className="min-w-0"><span className="block font-medium">{x.binder}</span><span className={`block text-sm ${soft}`}>{x.card.sn} #{x.card.cn}{finish(x.card) && `, ${finish(x.card).toLowerCase()}`}{aboutCopy(x.card) && `, ${aboutCopy(x.card)}`}, {plural(x.card.q, "copy", "copies")}</span></span>
                </button></li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Dialog>
  );
}
