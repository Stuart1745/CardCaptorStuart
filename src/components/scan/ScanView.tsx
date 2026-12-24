"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Flashlight, Loader2, Minus, Plus, Trash2, X } from "lucide-react";
import { newBinderId, type CollectionCard, type CollectionOp } from "@/lib/collection";
import { formatPrice, pricePrintings, printingPrice, type PriceRows } from "@/lib/cardPrices";
import { FOIL_LINE } from "@/lib/scan/foil";
import { track } from "@/lib/usage";
import { inputCls, labelCls, neutralBtn, primaryBtn } from "../formStyles";
import { PrintingPicker } from "../collection/PrintingPicker";
import { BinderOptions, Dialog, Problem, cardImage, plural, todayDate } from "../collection/ui";
import { useCollection, type CollectionApi } from "../collection/useCollection";
import { GUIDE } from "@/lib/scan/matcher";
import type { Finish, FromWorker, ScanCard, ToWorker } from "./worker";

/** One scanned card waiting to be saved */
export interface Scanned {
  key: string; card: ScanCard; options: ScanCard[]; q: number; f: "foil" | "etched" | undefined;
  /** Where the finish came from, so the page can say when it's only a guess */
  by: "only" | "set" | "guess" | "tap"; unsure: boolean;
}
/** Pictures kept from a scan, to measure and tune the scanner: small ones as it was held, or one photo (JPEG). The rest is in the usage log, under the same key. */
export type ScanPictures = { looks: Uint8Array[] } | { photo: Uint8Array };

const TRAY = "ccs-scan-tray", SETTINGS = "ccs-scan-settings";
const recall = <T,>(key: string, or: T): T => { try { return { ...or, ...JSON.parse(localStorage.getItem(key) ?? "{}") }; } catch { return or; } };
const remember = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } };

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** The finish a card must have, when it only comes in one or the owner has set it */
function finishOf(card: ScanCard, mode: Finish): Pick<Scanned, "f" | "by"> {
  const foil = card.finishes.includes("foil") ? "foil" as const : card.finishes.includes("etched") ? "etched" as const : undefined;
  if (!card.finishes.includes("nonfoil")) return { f: foil, by: "only" };
  if (!foil) return { f: undefined, by: "only" };
  return mode === "auto" ? { f: undefined, by: "guess" } : { f: mode === "foil" ? foil : undefined, by: "set" };
}

/** A foil-only version of a card the same set also has without foil looks just like it: worth a check */
const foilTwin = (card: ScanCard, options: ScanCard[], mode: Finish) =>
  mode === "auto" && !card.finishes.includes("nonfoil") && options.some(o => o.set === card.set && o.finishes.includes("nonfoil"));

export function ScanView({ api, keep }: { api: CollectionApi | null; keep?: (key: string, pictures: ScanPictures) => void }) {
  const { binders, change, notice, saving } = useCollection(api);
  const video = useRef<HTMLVideoElement>(null), worker = useRef<Worker | null>(null), camera = useRef<MediaStreamTrack | null>(null);
  const [state, setState] = useState<{ step: "off" | "starting" | "on" } | { step: "failed"; why: string }>({ step: "off" });
  const [index, setIndex] = useState<{ sets: [string, string][]; count: number } | null>(null);
  const [loaded, setLoaded] = useState(0);
  const [seen, setSeen] = useState<{ quad: number[] | null; name: string | null; ms: number }>({ quad: null, name: null, ms: 0 });
  const [size, setSize] = useState({ w: 720, h: 1280 });
  const [torch, setTorch] = useState<boolean | null>(null);
  const [tray, setTray] = useState<Scanned[]>([]);
  const [settings, setSettings] = useState<{ sets: string[]; finish: Finish; to: string }>({ sets: [], finish: "auto", to: "" });
  const [rows, setRows] = useState<PriceRows>({});
  const [dialog, setDialog] = useState<"sets" | { fix: string } | null>(null);
  const [setSearch, setSetSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const session = useRef("");
  const finish = useRef<Finish>("auto");
  const keeper = useRef(keep);
  useEffect(() => { keeper.current = keep; }, [keep]);

  /* eslint-disable react-hooks/set-state-in-effect -- read from this browser's storage */
  useEffect(() => {
    session.current = crypto.randomUUID().slice(0, 8);
    setSettings(s => recall(SETTINGS, s));
    setTray(recall<{ list: Scanned[] }>(TRAY, { list: [] }).list);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */
  const update = useCallback((fn: (t: Scanned[]) => Scanned[]) => setTray(t => { const n = fn(t); remember(TRAY, { list: n }); return n; }), []);
  const set = (s: Partial<typeof settings>) => setSettings(v => { const n = { ...v, ...s }; remember(SETTINGS, n); return n; });

  // --- Worker ---
  const send = (m: ToWorker, move: Transferable[] = []) => worker.current?.postMessage(m, move);
  const busy = useRef(false);
  const heard = useCallback((m: FromWorker) => {
    if (m.type === "loading") setLoaded(m.done / m.total);
    else if (m.type === "ready") { setIndex({ sets: m.sets, count: m.count }); track("scan index", { ms: Math.round(m.ms), downloaded: m.downloaded, built: m.built, count: m.count }); }
    else if (m.type === "failed") { setState({ step: "failed", why: m.message }); track("scan failed", { why: m.message }); }
    else if (m.type === "seen") { busy.current = false; setSeen(m); }
    else if (m.type === "stats") { track("scan stats", { ...m, type: undefined, ms: Math.round(m.ms), slowest: Math.round(m.slowest), light: Math.round(m.light), glare: r3(m.glare), detail: r3(m.detail) }); }
    else if (m.type === "stuck") track("scan stuck", { key: `${session.current}-${m.key}`, secs: r3(m.secs), score: r3(m.score), near: m.near, nextScore: r3(m.nextScore) });
    else if (m.type === "photo") keeper.current?.(`${session.current}-${m.key}`, { photo: m.photo });
    else if (m.type === "error") track("error", { on: "/scan", message: m.message });
    else {
      const key = `${session.current}-${m.key}`;
      if (m.type === "card") {
        navigator.vibrate?.(40);
        track("scan card", { key, id: m.card.id, name: m.card.name, set: m.card.set, number: m.card.number, score: r3(m.score), next: m.next, nextScore: r3(m.nextScore), ms: Math.round(m.ms), gap: Math.round(m.gap), options: m.options.length });
        update(t => [{ key, card: m.card, options: m.options, q: 1, unsure: !m.settled || foilTwin(m.card, m.options, finish.current), ...finishOf(m.card, finish.current) }, ...t]);
      } else if (m.type === "printing") {
        track("scan printing", { key, id: m.card.id, chance: r3(m.chance), looks: m.looks, ms: Math.round(m.ms) });
        update(t => t.map(s => (s.key !== key || s.by === "tap" ? s : { ...s, card: m.card, options: m.options, unsure: m.chance < 0.9 || foilTwin(m.card, m.options, finish.current), ...(m.card.id === s.card.id ? {} : finishOf(m.card, finish.current)) })));
      } else {
        track("scan foil", { key, shift: m.shift === null ? null : Math.round(m.shift * 1e5) / 1e5, looks: m.looks.length });
        keeper.current?.(`${key}-looks`, { looks: m.looks });
        if (m.shift !== null) update(t => t.map(s => (s.key === key && s.by === "guess" ? { ...s, f: m.shift! > FOIL_LINE ? (s.card.finishes.includes("foil") ? "foil" : "etched") : undefined } : s)));
      }
    }
  }, [update]);
  useEffect(() => { finish.current = settings.finish; send({ type: "limit", sets: settings.sets, finish: settings.finish }); track("scan limit", { sets: settings.sets, finish: settings.finish }); }, [settings.sets, settings.finish, state.step, index]);

  // --- Camera ---
  const start = async () => {
    setState({ step: "starting" });
    const began = performance.now();
    if (!worker.current) {
      worker.current = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      worker.current.onmessage = (e: MessageEvent<FromWorker>) => heard(e.data);
      worker.current.onerror = () => { track("scan failed", { why: "worker" }); setState({ step: "failed", why: "The scanner couldn't start in this browser. Update Chrome and try again." }); };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } });
      const t = stream.getVideoTracks()[0], can = (t.getCapabilities?.() ?? {}) as { torch?: boolean; focusMode?: string[] };
      camera.current = t;
      if (can.focusMode?.includes("continuous")) void t.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => {});
      setTorch(can.torch ? false : null);
      video.current!.srcObject = stream;
      await video.current!.play();
      setState({ step: "on" });
      const s = t.getSettings();
      track("scan start", { ms: Math.round(performance.now() - began), width: s.width, height: s.height, rate: s.frameRate, torch: !!can.torch, focus: can.focusMode?.join() });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      track("scan failed", { why: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
      setState({ step: "failed", why: name === "NotAllowedError" ? "The camera is blocked for this site. Allow it in Chrome's site settings, then try again." : name === "NotFoundError" ? "This device has no camera." : "The camera couldn't be opened. Close other apps that use it and try again." });
    }
  };
  useEffect(() => () => { camera.current?.stop(); worker.current?.terminate(); worker.current = null; }, []);
  useEffect(() => {
    if (state.step !== "on" || !index || dialog) return;
    let live = true, wake: { release(): Promise<void> } | null = null;
    void navigator.wakeLock?.request("screen").then(w => { if (live) wake = w; else void w.release(); }).catch(() => {});
    const el = video.current;
    let next = 0;
    // Once for every new picture from the camera, never the same one twice
    const tick = async () => {
      if (live && el) next = el.requestVideoFrameCallback(() => void tick());
      const v = el;
      if (live && v && !busy.current && v.readyState >= 2 && !document.hidden) {
        busy.current = true;
        setSize(s => (s.w === v.videoWidth && s.h === v.videoHeight ? s : { w: v.videoWidth, h: v.videoHeight }));
        try { const image = await createImageBitmap(v); send({ type: "frame", image }, [image]); } catch { busy.current = false; }
      }
    };
    void tick();
    return () => { live = false; busy.current = false; el?.cancelVideoFrameCallback(next); void wake?.release(); };
  }, [state.step, index, dialog]);
  const light = async () => { try { await camera.current?.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch); track("scan torch", { on: !torch }); } catch { setTorch(null); } };

  // --- Tray ---
  const ids = [...new Set(tray.map(s => s.card.id))].sort().join();
  useEffect(() => {
    if (!ids) return;
    const stop = new AbortController(), t = setTimeout(() => void pricePrintings(ids.split(","), undefined, stop.signal).then(r => { if (!stop.signal.aborted) setRows(r.rows); }).catch(() => {}), 600);
    return () => { clearTimeout(t); stop.abort(); };
  }, [ids]);
  const edit = (key: string, s: Partial<Scanned>) => update(t => t.map(x => (x.key === key ? { ...x, ...s } : x)));
  const count = tray.reduce((n, s) => n + s.q, 0), worth = tray.reduce((n, s) => n + (printingPrice(rows[s.card.id], s.f) ?? 0) * s.q, 0);
  const to = binders?.find(b => b.id === settings.to) ?? binders?.find(b => /unsorted/i.test(b.binder)) ?? binders?.[0];
  const fixing = typeof dialog === "object" && dialog ? tray.find(s => s.key === dialog.fix) : undefined;

  const save = () => {
    if (!binders || !tray.length) return;
    const cards = tray.map((s): CollectionCard => ({ id: s.card.id, n: s.card.name, s: s.card.set, sn: s.card.setName, cn: s.card.number, r: s.card.rarity, q: s.q, a: todayDate(), f: s.f }));
    const id = to?.id ?? newBinderId("Scanned", binders.map(b => b.id));
    const ops: CollectionOp[] = [...(to ? [] : [{ op: "create" as const, id, name: "Scanned" }]), { op: "add", to: id, cards }];
    const e = change(ops, `Added ${plural(count, "card")} to ${to?.binder ?? "Scanned"}`);
    if (e) return setError(e);
    track("scan save", { cards: tray.map(s => ({ key: s.key, id: s.card.id, name: s.card.name, f: s.f, by: s.by, q: s.q, unsure: s.unsure })) });
    setError(null);
    update(() => []);
  };

  const q = seen.quad, guide = Math.min(size.w, size.h * 0.6) * GUIDE;
  const matchingSets = (index?.sets ?? []).filter(([code, name]) => { const s = setSearch.trim().toLowerCase(); return !s || code === s || name.toLowerCase().includes(s); }).slice(0, 60);
  const toggleSet = (code: string) => set({ sets: settings.sets.includes(code) ? settings.sets.filter(c => c !== code) : [...settings.sets, code] });

  return (
    <div className="max-w-5xl mx-auto grid lg:grid-cols-[minmax(0,26rem)_1fr] gap-5 items-start">
      <div className="space-y-3">
        <div className="relative overflow-hidden rounded-2xl bg-paper-950 text-paper-50" style={{ aspectRatio: "3 / 4" }}>
          <video ref={video} playsInline muted className={`absolute inset-0 w-full h-full object-cover ${state.step === "on" ? "" : "invisible"}`} />
          {state.step === "on" && index && (
            <svg className="absolute inset-0 w-full h-full" viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
              <rect x={(size.w - guide) / 2} y={size.h / 2 - (guide * 88) / 126} width={guide} height={(guide * 88) / 63} rx={size.w * 0.035} fill="none" stroke="#fff" strokeOpacity={q ? 0 : 0.7} strokeWidth={size.w * 0.005} strokeDasharray={`${size.w * 0.03} ${size.w * 0.02}`} />
              {q && <polygon points={[0, 2, 4, 6].map(i => `${q[i] * size.w},${q[i + 1] * size.h}`).join(" ")} fill="none" stroke="#6EE7B7" strokeWidth={size.w * 0.009} strokeLinejoin="round" />}
            </svg>
          )}
          {(state.step !== "on" || !index) && (
            <div className="absolute inset-0 grid place-content-center justify-items-center gap-4 p-6 text-center">
              {state.step === "failed" ? <><p role="alert">{state.why}</p><button type="button" onClick={() => void start()} className={primaryBtn}>Try again</button></>
                : state.step === "off" ? <><p>Hold the phone over a card. Each one is added by itself.</p><button type="button" onClick={() => void start()} className={primaryBtn}>Start scanning</button></>
                : <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> {!index && loaded > 0 && loaded < 1 ? `Getting the card index, ${Math.round(loaded * 100)}%. Only the first time.` : "Starting…"}</p>}
            </div>
          )}
          {state.step === "on" && torch !== null && <button type="button" aria-pressed={torch} aria-label="Flashlight" onClick={() => void light()} className={`absolute top-3 right-3 p-3 rounded-full ${torch ? "bg-butter text-paper-950" : "bg-paper-950/60 text-paper-50"}`}><Flashlight className="w-5 h-5" aria-hidden /></button>}
          {state.step === "on" && index && <p className="absolute inset-x-0 bottom-0 px-4 py-3 bg-paper-950/70 text-center font-medium">{seen.name ?? "Looking for a card"}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setDialog("sets")} disabled={!index} className={neutralBtn}>
            {settings.sets.length === 0 ? "Any set" : settings.sets.length <= 3 ? settings.sets.map(s => s.toUpperCase()).join(", ") : `${settings.sets.length} sets`}
          </button>
          <div role="group" aria-label="Finish" className="inline-flex rounded-lg border border-paper-200 dark:border-paper-700 p-0.5 bg-paper-50 dark:bg-paper-800">
            {([["auto", "Auto"], ["normal", "Normal"], ["foil", "Foil only"]] as const).map(([v, label]) => (
              <button key={v} type="button" aria-pressed={settings.finish === v} onClick={() => set({ finish: v })}
                className={`px-3 py-1.5 text-sm font-medium rounded-md ${settings.finish === v ? "bg-white dark:bg-paper-900 shadow-sm" : "text-paper-600 dark:text-paper-300"}`}>{label}</button>
            ))}
          </div>
        </div>
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-3 mb-2">
          <h2 className="text-lg font-semibold">{count ? plural(count, "card") : "Nothing scanned yet"}</h2>
          {worth > 0 && <p className="font-semibold tabular-nums">{formatPrice(worth)}</p>}
        </div>
        {tray.length > 0 && binders && (
          <div className="flex flex-wrap items-end gap-2 mb-4">
            <div className="flex-1 min-w-44">
              <label className={labelCls} htmlFor="scan-to">Save to</label>
              <select id="scan-to" value={to?.id ?? ""} onChange={e => set({ to: e.target.value })} className={inputCls}>{binders.length ? <BinderOptions binders={binders} /> : <option value="">Scanned (new binder)</option>}</select>
            </div>
            <button type="button" onClick={save} className={primaryBtn}>Save {plural(count, "card")}</button>
          </div>
        )}
        {error && <Problem>{error}</Problem>}
        {(saving || notice) && <p role="status" className={`mb-3 text-sm font-medium ${notice?.bad ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-400"}`}>{saving ? "Saving…" : <>{notice!.text}. <Link href="/collection" className="underline underline-offset-2">See your binders</Link></>}</p>}
        <ul className="divide-y divide-paper-200 dark:divide-paper-800">
          {tray.map(s => {
            const price = printingPrice(rows[s.card.id], s.f), both = s.card.finishes.length > 1;
            return (
              <li key={s.key} className="flex gap-3 py-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={cardImage(s.card.id, "small")} alt="" className="w-14 h-fit shrink-0 aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium min-w-0 break-words">{s.card.name}</p>
                    <p className="shrink-0 tabular-nums font-semibold">{price !== null ? formatPrice(price * s.q) : ""}</p>
                  </div>
                  <button type="button" onClick={() => setDialog({ fix: s.key })} className={`py-1 text-left text-sm underline underline-offset-2 decoration-dotted ${s.unsure ? "font-semibold text-amber-800 dark:text-amber-300" : "text-paper-600 dark:text-paper-300"}`}>
                    {s.card.setName} #{s.card.number}{s.unsure ? ": check the printing" : ""}
                  </button>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <button type="button" aria-label={`One less ${s.card.name}`} disabled={s.q <= 1} onClick={() => edit(s.key, { q: s.q - 1 })} className={`${neutralBtn} !p-2.5`}><Minus className="w-4 h-4" aria-hidden /></button>
                    <span className="w-6 text-center tabular-nums font-semibold">{s.q}</span>
                    <button type="button" aria-label={`One more ${s.card.name}`} onClick={() => edit(s.key, { q: s.q + 1 })} className={`${neutralBtn} !p-2.5`}><Plus className="w-4 h-4" aria-hidden /></button>
                    <button type="button" aria-pressed={!!s.f} disabled={!both} onClick={() => edit(s.key, { f: s.f ? undefined : s.card.finishes.includes("foil") ? "foil" : "etched", by: "tap" })}
                      className={`px-3 py-2 rounded-lg text-sm font-medium ${s.f ? "bg-accent text-on-accent" : "bg-paper-100 dark:bg-paper-800 text-paper-700 dark:text-paper-200"} disabled:opacity-70`}>
                      {s.f === "etched" ? "Etched" : s.f ? "Foil" : "Normal"}{s.by === "guess" ? "?" : ""}
                    </button>
                    <button type="button" aria-label={`Remove ${s.card.name}`} onClick={() => { track("scan remove", { key: s.key, id: s.card.id, name: s.card.name }); update(t => t.filter(x => x.key !== s.key)); }} className="ml-auto p-2.5 rounded-lg text-paper-600 dark:text-paper-300 hover:bg-paper-100 dark:hover:bg-paper-800"><Trash2 className="w-4 h-4" aria-hidden /></button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {dialog === "sets" && (
        <Dialog title="Limit to sets" onClose={() => setDialog(null)} footer={
          <div className="flex justify-between gap-2"><button type="button" disabled={!settings.sets.length} onClick={() => set({ sets: [] })} className={neutralBtn}>Any set</button><button type="button" onClick={() => setDialog(null)} className={primaryBtn}>Done</button></div>
        }>
          <div className="space-y-4">
            <p className="text-sm text-paper-600 dark:text-paper-300">Scanning is quicker, and gets the printing right more often, when it only has to look in a few sets.</p>
            {settings.sets.length > 0 && (
              <ul className="flex flex-wrap gap-2">{settings.sets.map(c => (
                <li key={c}><button type="button" onClick={() => toggleSet(c)} className={neutralBtn}>{index?.sets.find(s => s[0] === c)?.[1] ?? c.toUpperCase()} <X className="w-4 h-4" aria-label="Remove" /></button></li>
              ))}</ul>
            )}
            <input type="search" aria-label="Find a set" value={setSearch} onChange={e => setSetSearch(e.target.value)} placeholder="Set name or code" className={inputCls} />
            <ul className="divide-y divide-paper-100 dark:divide-paper-800">
              {matchingSets.map(([code, name]) => (
                <li key={code}><label className="flex items-center gap-3 py-3 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={settings.sets.includes(code)} onChange={() => toggleSet(code)} /><span className="flex-1">{name}</span><span className="text-sm text-paper-600 dark:text-paper-300">{code.toUpperCase()}</span></label></li>
              ))}
            </ul>
          </div>
        </Dialog>
      )}
      {fixing && (
        <Dialog title="Which printing is it?" wide onClose={() => setDialog(null)}>
          {fixing.options.length > 1 && (
            <ul className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
              {fixing.options.map(o => (
                <li key={o.id}><button type="button" aria-pressed={o.id === fixing.card.id} onClick={() => { track("scan fix", { key: fixing.key, from: fixing.card.id, to: o.id, name: o.name, was: fixing.card.name, how: "options", place: fixing.options.indexOf(o) }); edit(fixing.key, { card: o, unsure: false, ...(o.id === fixing.card.id ? {} : finishOf(o, settings.finish)), by: "tap" }); setDialog(null); }} className={`w-full p-2 rounded-xl text-left ${o.id === fixing.card.id ? "bg-sakura-100 dark:bg-sakura-950" : "hover:bg-paper-100 dark:hover:bg-paper-800"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={cardImage(o.id, "normal")} alt="" className="w-full aspect-[488/680] rounded-[5%/3.5%] bg-paper-200 dark:bg-paper-800" />
                  <span className="mt-2 block text-sm font-medium leading-snug">{o.setName}</span><span className="block text-xs text-paper-600 dark:text-paper-300">{o.set.toUpperCase()} #{o.number}</span>
                </button></li>
              ))}
            </ul>
          )}
          <PrintingPicker start={fixing.card.name.split(" // ")[0]} onPick={p => {
            const card: ScanCard = { row: -1, id: p.id, name: p.n, set: p.s, setName: p.sn, number: p.cn, rarity: p.r, finishes: p.finishes };
            track("scan fix", { key: fixing.key, from: fixing.card.id, to: card.id, name: card.name, was: fixing.card.name, how: "search" });
            edit(fixing.key, { card, options: [card], unsure: false, ...finishOf(card, settings.finish), by: "tap" });
            setDialog(null);
          }} />
        </Dialog>
      )}
    </div>
  );
}
