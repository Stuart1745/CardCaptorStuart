"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChartLine, Flashlight, Loader2, Settings2, Volume2, VolumeX } from "lucide-react";
import { isPile } from "@/lib/putAway";
import { CONDITIONS, CONDITION_LABEL, countOf, isList, newBinderId, type CardChange, type CollectionCard, type CollectionOp } from "@/lib/collection";
import { cardPrice, formatPrice, pricePrintings, printingPrice, type PriceRows } from "@/lib/cardPrices";
import { FOIL_LINE } from "@/lib/scan/foil";
import { track } from "@/lib/usage";
import { inputCls, labelCls, neutralBtn, primaryBtn } from "../formStyles";
import { PrintingPicker } from "../collection/PrintingPicker";
import { BulkDialog, CopyFields, Dialog, Languages, NEW_COPY, Problem, cardImage, copyOf, detailsOf, plural, readPaid, todayDate, type CopyDetails } from "../collection/ui";
import { useCollection, type CollectionApi } from "../collection/useCollection";
import type { Got } from "@/lib/trade";
import { NO_GROUP, costGroup, shareCost, type GroupInfo, type SavedGroup } from "@/lib/scan/groups";
import { GUIDE } from "@/lib/scan/matcher";
import { pickNames, releases, type Release } from "@/lib/scan/sets";
import type { GroupsApi } from "./groupsApi";
import { ReviewScans } from "./ReviewScans";
import { useCostGroups } from "../collection/useCostGroups";
import { DayCost, GroupFields, SavedGroups } from "./ScanGroups";
import { ScanRow } from "./ScanRow";
import { SetFilter } from "./SetFilter";
import { play, wakeSounds } from "./sounds";
import type { Finish, FromWorker, ScanCard, ToWorker } from "./worker";

/** One scanned card waiting to be saved */
export interface Scanned {
  key: string; card: ScanCard; options: ScanCard[]; q: number; f: "foil" | "etched" | undefined;
  /** Where the finish came from, so the page can say when it's only a guess. "mark": read off the card. */
  by: "only" | "set" | "guess" | "mark" | "tap"; unsure: boolean;
  /** Hard to read: it may be another card */
  doubt?: boolean;
  /** Read twice in a row: two copies, or the same one again? */
  again?: boolean;
  /** Condition, language and marks as in the collection. Without a price paid, it is saved with today's. */
  c?: string; l?: string; p?: number; misprint?: boolean; altered?: boolean; signed?: boolean; proxy?: boolean;
}
/** Pictures kept from a scan, to measure and tune the scanner: small ones as it was held, or one photo (JPEG). The rest is in the usage log, under the same key. */
export type ScanPictures = { looks: Uint8Array[] } | { photo: Uint8Array };

const TRAY = "ccs-scan-tray", GROUP = "ccs-scan-group", SETTINGS = "ccs-scan-settings";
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

const foilOf = (card: ScanCard) => (card.finishes.includes("foil") ? "foil" as const : "etched" as const);
/** What the mark on the card says, when the printing comes that way */
const marked = (card: ScanCard, foil: boolean | undefined): Partial<Scanned> =>
  foil === undefined || !card.finishes.includes("nonfoil") || card.finishes.length < 2 ? {} : { f: foil ? foilOf(card) : undefined, by: "mark" };

/** Everything about one scanned copy */
function ScanDetails({ scan, onSave, onClose }: { scan: Scanned; onSave: (d: Partial<Scanned>) => void; onClose: () => void }) {
  const [d, setD] = useState<CopyDetails>(() => ({ ...NEW_COPY, ...detailsOf(scan) }));
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    const paid = readPaid(d.paid);
    if (paid === null) return setError("Type the price as a number, like 4.50, or leave it empty.");
    onSave({ ...copyOf(d, paid), q: Math.max(1, d.q) });
  };
  return (
    <Dialog title={scan.card.name} onClose={onClose} footer={<div className="flex justify-end"><button type="button" onClick={save} className={primaryBtn}>Done</button></div>}>
      <CopyFields value={d} onChange={setD} finishes={scan.card.finishes} paidHint="Today's price" />
      {error && <Problem>{error}</Problem>}
    </Dialog>
  );
}

/** A foil-only version of a card the same set also has without foil looks just like it: worth a check */
const foilTwin = (card: ScanCard, options: ScanCard[], mode: Finish) =>
  mode === "auto" && !card.finishes.includes("nonfoil") && options.some(o => o.set === card.set && o.finishes.includes("nonfoil"));

/** Hands over what was scanned instead of saving it. */
export interface ScanInto {
  /** Those scans are a pile of their own, by this name */
  pile: string;
  /** Where the cards go, for the buttons: "the trade" */
  label: string;
  /** Start limited to what this set's boosters hold; `extras` adds its Commander and promo cards */
  set?: { code: string; extras: boolean };
  done: (cards: Got[]) => void;
}

export function ScanView({ api, keep, into, groups }: { api: CollectionApi | null; keep?: (key: string, pictures: ScanPictures) => void; into?: ScanInto; groups?: GroupsApi | null }) {
  const pile = into ? `${TRAY}-${into.pile}` : TRAY, limit = useRef(into?.set);
  const { binders, change, notice, saving, waiting } = useCollection(api);
  const video = useRef<HTMLVideoElement>(null), worker = useRef<Worker | null>(null), camera = useRef<MediaStreamTrack | null>(null);
  const [state, setState] = useState<{ step: "off" | "starting" | "on" } | { step: "failed"; why: string }>({ step: "off" });
  const [index, setIndex] = useState<{ releases: Release[]; count: number } | null>(null);
  const [loaded, setLoaded] = useState(0);
  const [seen, setSeen] = useState<{ quad: number[] | null; name: string | null; ms: number }>({ quad: null, name: null, ms: 0 });
  const [size, setSize] = useState({ w: 720, h: 1280 });
  const [torch, setTorch] = useState<boolean | null>(null);
  const [tray, setTray] = useState<Scanned[]>([]);
  const [settings, setSettings] = useState<{ sets: string[]; finish: Finish; to: string; sound: boolean; condition: string; language: string; priceSounds: boolean; skipCheap: boolean }>({ sets: [], finish: "auto", to: "", sound: true, condition: "near_mint", language: "en", priceSounds: false, skipCheap: false });
  const [rows, setRows] = useState<PriceRows>({});
  const [dialog, setDialog] = useState<"sets" | "add" | "settings" | "groups" | "cost" | { bulk: string[] } | { fix: string } | { details: string } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  /** What the camera saw of each card, as image links */
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [undo, setUndo] = useState<{ text: string; tray: Scanned[]; group: GroupInfo } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** What the scans being worked on are called and cost, and the groups that were put away */
  const [group, setGroup] = useState<GroupInfo>(NO_GROUP), [putAway, setPutAway] = useState<SavedGroup<Scanned>[]>([]), [moving, setMoving] = useState(false), [costing, setCosting] = useState(false), [said, setSaid] = useState<string | null>(null);
  const session = useRef("");
  /** What the foil mark said, by card */
  const marks = useRef(new Map<string, boolean>()), guessed = useRef(new Set<string>());
  const finish = useRef<Finish>("auto"), sound = useRef(true), priceSounds = useRef(false), copy = useRef<Pick<Scanned, "c" | "l">>({});
  /** Cards whose price hasn't been heard yet */
  const unheard = useRef(new Set<string>());
  const newest = useRef<{ key: string; name: string } | null>(null), twice = useRef(new Set<string>()), sent = useRef<{ tray: Scanned[]; group: GroupInfo } | null>(null), added = useRef(0);
  const keeper = useRef(keep), own = !into;
  useEffect(() => { keeper.current = keep; }, [keep]);

  /* eslint-disable react-hooks/set-state-in-effect -- read from this browser's storage */
  useEffect(() => {
    session.current = crypto.randomUUID().slice(0, 8);
    setSettings(s => recall(SETTINGS, s));
    setTray(recall<{ list: Scanned[] }>(pile, { list: [] }).list);
    if (own) setGroup(recall(GROUP, NO_GROUP));
  }, [pile, own]);
  /* eslint-enable react-hooks/set-state-in-effect */
  const update = useCallback((fn: (t: Scanned[]) => Scanned[]) => setTray(t => { const n = fn(t); remember(pile, { list: n }); return n; }), [pile]);
  const nameGroup = useCallback((g: Partial<GroupInfo>) => setGroup(now => { const n = { ...now, ...g }; remember(GROUP, n); return n; }), []);
  useEffect(() => { void groups?.load().then(setPutAway).catch(() => {}); }, [groups]);
  // A box's own limit is for that box only, so it isn't remembered
  const set = (s: Partial<typeof settings>) => setSettings(v => { const n = { ...v, ...s }; remember(SETTINGS, limit.current ? { ...n, sets: recall(SETTINGS, { sets: [] as string[] }).sets } : n); return n; });

  // --- Worker ---
  const send = (m: ToWorker, move: Transferable[] = []) => worker.current?.postMessage(m, move);
  const busy = useRef(false);
  const heard = useCallback((m: FromWorker) => {
    if (m.type === "loading") setLoaded(m.done / m.total);
    else if (m.type === "ready") {
      const all = releases(m.sets, m.boxes, todayDate()), only = limit.current && all.find(r => r.code === limit.current!.code);
      if (only) setSettings(v => ({ ...v, sets: [...only.picks, ...(limit.current!.extras ? only.extras.filter(e => e.label !== "Tokens").map(e => e.pick) : [])] }));
      setIndex({ releases: all, count: m.count });
      track("scan index", { ms: Math.round(m.ms), downloaded: m.downloaded, built: m.built, count: m.count });
    }
    else if (m.type === "failed") { setState({ step: "failed", why: m.message }); track("scan failed", { why: m.message }); }
    else if (m.type === "seen") { busy.current = false; setSeen(m); }
    else if (m.type === "stats") { track("scan stats", { ...m, type: undefined, ms: Math.round(m.ms), slowest: Math.round(m.slowest), light: Math.round(m.light), glare: r3(m.glare), detail: r3(m.detail) }); }
    else if (m.type === "stuck") {
      if (sound.current && m.score > 0.5) play("miss");
      track("scan stuck", { key: `${session.current}-${m.key}`, secs: r3(m.secs), score: r3(m.score), near: m.near, nextScore: r3(m.nextScore) });
    } else if (m.type === "photo") {
      const key = `${session.current}-${m.key}`;
      keeper.current?.(key, { photo: m.photo });
      if (!m.key.startsWith("s")) setPhotos(p => ({ ...p, [key]: URL.createObjectURL(new Blob([m.photo as BlobPart], { type: "image/jpeg" })) }));
    }
    else if (m.type === "error") track("error", { on: "/scan", message: m.message });
    else {
      const key = `${session.current}-${m.key}`;
      if (m.type === "card") {
        const again = newest.current?.name === m.card.name;
        if (again || m.doubt) twice.current.add(key);
        newest.current = { key, name: m.card.name };
        unheard.current.add(m.card.id);
        track("scan card", { key, id: m.card.id, name: m.card.name, set: m.card.set, number: m.card.number, score: r3(m.score), next: m.next, nextScore: r3(m.nextScore), ms: Math.round(m.ms), gap: Math.round(m.gap), options: m.options.length, again, landed: m.landed, doubt: m.doubt });
        update(t => [{ key, card: m.card, options: m.options, q: 1, again, ...copy.current, doubt: m.doubt, unsure: m.doubt || !m.settled || foilTwin(m.card, m.options, finish.current), ...finishOf(m.card, finish.current) }, ...t]);
      } else if (m.type === "done") {
        // The next card can go down. Buzzing would shake the phone, so only when the sound is off.
        track("scan done", { key, ms: Math.round(m.ms) });
        if (sound.current) play(twice.current.has(key) ? "again" : marks.current.get(key) ? "foil" : "done"); else navigator.vibrate?.(40);
      } else if (m.type === "printing") {
        track("scan printing", { key, id: m.card.id, chance: r3(m.chance), looks: m.looks, ms: Math.round(m.ms) });
        update(t => t.map(s => (s.key !== key || s.by === "tap" ? s : { ...s, card: m.card, options: m.options, unsure: s.doubt || m.chance < 0.9 || (!marks.current.has(key) && foilTwin(m.card, m.options, finish.current)), ...(m.card.id === s.card.id ? {} : { ...finishOf(m.card, finish.current), ...(finish.current === "auto" ? marked(m.card, marks.current.get(key)) : {}) }) })));
      } else if (m.type === "mark") {
        track("scan mark", { key, foil: m.foil, sure: m.sure, ms: Math.round(m.ms), marks: m.marks.map(k => [r3(k.letters), r3(k.star)]) });
        if (m.sure) marks.current.set(key, m.foil); else guessed.current.add(key);
        update(t => t.map(s => (s.key === key && s.by === "guess" ? { ...s, ...marked(s.card, m.foil), ...(m.sure ? {} : { by: "guess" }) } : s)));
      } else {
        track("scan foil", { key, shift: m.shift === null ? null : Math.round(m.shift * 1e5) / 1e5, looks: m.looks.length });
        keeper.current?.(`${key}-looks`, { looks: m.looks });
        if (m.shift !== null && !guessed.current.has(key)) update(t => t.map(s => (s.key === key && s.by === "guess" ? { ...s, f: m.shift! > FOIL_LINE ? (s.card.finishes.includes("foil") ? "foil" : "etched") : undefined } : s)));
      }
    }
  }, [update]);
  useEffect(() => {
    sound.current = settings.sound; priceSounds.current = settings.priceSounds;
    copy.current = { c: settings.condition === "near_mint" ? undefined : settings.condition, l: settings.language === "en" ? undefined : settings.language };
  }, [settings]);
  useEffect(() => { finish.current = settings.finish; send({ type: "limit", sets: settings.sets, finish: settings.finish }); track("scan limit", { sets: settings.sets, finish: settings.finish }); }, [settings.sets, settings.finish, state.step, index]);

  // --- Camera ---
  const start = async () => {
    setState({ step: "starting" });
    wakeSounds();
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
    if (state.step !== "on" || !index || dialog || reviewing) return;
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
  }, [state.step, index, dialog, reviewing]);
  const light = async () => { try { await camera.current?.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch); track("scan torch", { on: !torch }); } catch { setTorch(null); } };

  // --- Tray ---
  const ids = [...new Set(tray.map(s => s.card.id))].sort().join();
  useEffect(() => {
    if (!ids) return;
    // Not stopped when another card comes in: at a card a second no price would ever arrive
    const t = setTimeout(() => void pricePrintings(ids.split(",")).then(r => {
      setRows(now => ({ ...now, ...r.rows }));
      const best = Math.max(0, ...[...unheard.current].filter(id => id in r.rows).map(id => { unheard.current.delete(id); return printingPrice(r.rows[id], finish.current === "foil" ? "foil" : undefined) ?? 0; }));
      if (sound.current && priceSounds.current && best >= 1) play(best >= 10 ? "big" : "some");
    }).catch(() => {}), 400);
    return () => clearTimeout(t);
  }, [ids]);
  const edit = (key: string, s: Partial<Scanned>) => update(t => t.map(x => (x.key === key ? { ...x, ...s } : x)));
  const priceOf = (s: Scanned) => cardPrice(rows, { id: s.card.id, f: s.f, proxy: s.proxy });
  const count = tray.reduce((n, s) => n + s.q, 0), worth = tray.reduce((n, s) => { const price = priceOf(s) ?? 0; return n + (settings.skipCheap && price < 1 ? 0 : price * s.q); }, 0);
  const to = binders?.find(b => b.id === settings.to) ?? binders?.find(b => /unsorted/i.test(b.binder)) ?? binders?.[0];
  const about = (k: "fix" | "details") => (dialog && typeof dialog === "object" && k in dialog ? tray.find(s => s.key === (dialog as Record<string, string>)[k]) : undefined);
  const fixing = about("fix"), detailing = about("details");
  /** Where each card already is, by name */
  const owned = useMemo(() => {
    const by = new Map<string, { q: number; at: Map<string, number>; lists: string[] }>();
    for (const b of binders ?? []) for (const c of b.cards) {
      const o = by.get(c.n) ?? { q: 0, at: new Map<string, number>(), lists: [] };
      if (isList(b)) { if (!o.lists.includes(b.binder)) o.lists.push(b.binder); }
      else { o.q += c.q; o.at.set(b.binder, (o.at.get(b.binder) ?? 0) + c.q); }
      by.set(c.n, o);
    }
    return by;
  }, [binders]);
  const have = (name: string) => {
    if (!binders) return "";
    const o = owned.get(name), at = [...(o?.at ?? [])].sort((a, b) => b[1] - a[1]);
    return [o?.q ? `You have ${o.q}: ${at.slice(0, 2).map(([b, n]) => `${n} in ${b}`).join(", ")}${at.length > 2 ? ` and ${at.length - 2} more places` : ""}` : "New to your collection", o?.lists.length ? `wanted in ${o.lists.join(", ")}` : ""].filter(Boolean).join("; ");
  };

  const remove = (x: Scanned) => {
    track("scan remove", { key: x.key, id: x.card.id, name: x.card.name, again: x.again });
    setUndo({ text: `Removed ${x.card.name}`, tray, group });
    // The last one gone: what is scanned next is another group
    if (tray.length === 1) nameGroup({ ...NO_GROUP, id: undefined });
    if (newest.current?.key === x.key) newest.current = null;
    update(t => t.filter(y => y.key !== x.key));
  };
  const sameOrTwo = (x: Scanned, two: boolean) => { track("scan again", { key: x.key, two }); if (two) edit(x.key, { again: false }); else remove(x); };
  const more = (x: Scanned, by: number) => { track("scan count", { key: x.key, q: x.q + by }); edit(x.key, { q: Math.max(1, x.q + by) }); };
  const flip = (x: Scanned) => edit(x.key, { f: x.f ? undefined : foilOf(x.card), by: "tap" });
  const row = (x: Scanned) => ({ scan: x, price: priceOf(x), have: have(x.card.name), onDetails: () => setDialog({ details: x.key }), onFix: () => setDialog({ fix: x.key }), onMore: (n: number) => more(x, n), onFinish: () => flip(x), onRemove: () => remove(x), onSure: () => { track("scan sure", { key: x.key }); edit(x.key, { unsure: false, doubt: false }); }, onAgain: (two: boolean) => sameOrTwo(x, two) });

  const suggested = useMemo(() => {
    const n = new Map<string, number>();
    for (const s of tray) n.set(s.card.setName, (n.get(s.card.setName) ?? 0) + s.q);
    return `${[...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Scans"}, ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  }, [tray]);
  const { note, takeBack } = useCostGroups(api?.costs);
  const save = () => {
    if ((!binders && !into) || !tray.length) return;
    const cost = into ? undefined : readPaid(group.cost), wanted = !!to && isList(to);
    if (cost === null) return setError("Type the cost as a number, like 41 or 41.50, or leave it empty.");
    // Paid: its share of what the group cost, or what it goes for today, so gains count from the day it came in
    const shares = cost === undefined ? null : shareCost(tray.map(s => ({ q: s.q, value: s.proxy ? 0 : priceOf(s), paid: s.proxy ? 0 : s.p })), cost);
    const cards = tray.map((s, i): CollectionCard => ({ id: s.card.id, n: s.card.name, s: s.card.set, sn: s.card.setName, cn: s.card.number, r: s.card.rarity, q: s.q, a: todayDate(), f: s.f, c: s.c, l: s.l, p: s.p ?? (s.proxy || wanted ? undefined : shares ? shares[i] : priceOf(s) ?? undefined), misprint: s.misprint, altered: s.altered, signed: s.signed, proxy: s.proxy }));
    if (into) {
      track(`scan ${into.pile}`, { cards: cards.length });
      update(() => []);
      return into.done(cards.map((c, i) => ({ ...c, finishes: tray[i].card.finishes })));
    }
    if (!binders) return;
    const id = to?.id ?? newBinderId("Scanned", binders.map(b => b.id));
    const ops: CollectionOp[] = [...(to ? [] : [{ op: "create" as const, id, name: "Scanned" }]), { op: "add", to: id, cards }];
    const e = change(ops, `Added ${plural(count, "card")} to ${to?.binder ?? "Scanned"}`);
    if (e) return setError(e);
    track("scan save", { group: !!group.id, cost: cost !== undefined, cards: tray.map(s => ({ key: s.key, id: s.card.id, name: s.card.name, f: s.f, by: s.by, q: s.q, unsure: s.unsure, again: s.again })) });
    note(cost === undefined || wanted ? null : costGroup({ id: crypto.randomUUID(), name: group.name.trim() || suggested, cost, on: todayDate(), to: id }, cards));
    sent.current = { tray, group };
    // In the collection now. If that is refused, the scans come back here.
    if (group.id) { const { id } = group; setPutAway(l => l.filter(g => g.id !== id)); void groups?.remove(id).catch(() => {}); }
    clear();
  };
  const clear = () => { newest.current = null; setError(null); setUndo(null); setReviewing(false); setSaid(null); setCosting(false); update(() => []); nameGroup({ ...NO_GROUP, id: undefined }); };

  // --- Groups ---
  /** Put the scans away. False when that didn't work: then they are still here. */
  const putDown = async (): Promise<boolean> => {
    if (!groups || !tray.length) return true;
    const g: SavedGroup<Scanned> = { id: group.id ?? crypto.randomUUID(), name: group.name.trim() || suggested, cost: group.cost.trim(), at: new Date().toISOString(), count, tray };
    nameGroup({ id: g.id });
    // Without a connection the save never answers
    try { await Promise.race([groups.save(g), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 12_000))]); }
    catch { setError("This group couldn't be saved for later. The scans are still here; check your connection and try again."); return false; }
    track("scan group", { did: "saved", cards: g.count, cost: !!g.cost });
    setPutAway(l => [g, ...l.filter(x => x.id !== g.id)]);
    clear();
    setSaid(`Saved "${g.name}" for later`);
    return true;
  };
  const later = async () => { setMoving(true); setSaid(null); await putDown(); setMoving(false); };
  /** Carry on with a group. Scans that are here now are put away first. */
  const resume = async (g: SavedGroup<Scanned>) => {
    setMoving(true); setSaid(null);
    if (await putDown()) {
      track("scan group", { did: "resumed", cards: g.count });
      update(() => g.tray); nameGroup({ id: g.id, name: g.name, cost: g.cost });
      setSaid(`Carrying on with "${g.name}"${tray.length ? ". The scans that were here are saved for later" : ""}`);
      setDialog(null);
    }
    setMoving(false);
  };
  const drop = (g: SavedGroup<Scanned>) => { track("scan group", { did: "deleted", cards: g.count }); setPutAway(l => l.filter(x => x.id !== g.id)); void groups?.remove(g.id).catch(() => setError("That group couldn't be deleted. Check your connection and try again.")); };
  // Photos of scans from an earlier visit
  useEffect(() => {
    if (!reviewing || !groups) return;
    let live = true;
    const missing = tray.map(s => s.key).filter(k => !photos[k] && !/-m\d+$/.test(k));
    const next = async () => {
      for (let k = missing.shift(); live && k; k = missing.shift()) {
        const key = k, jpg = await groups.photo(key).catch(() => null);
        if (live && jpg) setPhotos(p => (p[key] ? p : { ...p, [key]: URL.createObjectURL(new Blob([jpg as BlobPart], { type: "image/jpeg" })) }));
      }
    };
    void Promise.all([next(), next(), next(), next()]);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each time the review is opened
  }, [reviewing, groups]);
  // A save that was refused, or never got through: the scans come back. Otherwise their photos can go.
  useEffect(() => {
    if (!notice || saving || waiting || notice.late || !sent.current) return;
    const { tray: back, group: was } = sent.current;
    sent.current = null;
    if (notice.bad) { void takeBack(); update(t => [...t, ...back]); setGroup(g => { const n = g.name || g.cost || g.id ? g : { ...was, id: undefined }; remember(GROUP, n); return n; }); }
    else setPhotos(p => { const n = { ...p }; for (const { key } of back) if (n[key]) { URL.revokeObjectURL(n[key]); delete n[key]; } return n; });
  }, [notice, saving, waiting, update, takeBack]);
  // The same for what earlier cards cost
  useEffect(() => { if (costing && notice?.bad && !notice.late) void takeBack(); }, [costing, notice, takeBack]);

  const others = putAway.filter(g => !tray.length || g.id !== group.id);
  const fields = (id: string, put: boolean) => !into && <GroupFields id={id} group={group} onChange={nameGroup} worth={worth} suggested={suggested} onLater={put && groups ? () => void later() : undefined} busy={moving} />;
  const picked = pickNames(settings.sets, index?.releases ?? []);
  const q = seen.quad, guide = Math.min(size.w, size.h * 0.6) * GUIDE;

  return (
    <div className="max-w-5xl mx-auto">
      {reviewing && (
        <ReviewScans tray={tray} photos={photos} row={row} binders={binders} to={to?.id ?? ""} onTo={id => set({ to: id })} onNew={name => { const id = newBinderId(name, (binders ?? []).map(b => b.id)), e = change([{ op: "create", id, name }], `Made ${name.trim()}`); if (!e) set({ to: id }); return e; }} worth={worth} error={error}
          undo={undo && { text: undo.text, onUndo: () => { update(() => undo.tray); nameGroup(undo.group); setUndo(null); } }}
          onAdd={() => setDialog("add")} onChangeAll={keys => setDialog({ bulk: keys })} onBack={() => { setReviewing(false); setUndo(null); }} onSave={save} fields={fields("review", false)} saveLabel={into && `Add ${plural(count, "card")} to ${into.label}`} />
      )}
      {/* The camera stays on underneath while reviewing, but nothing is read */}
      <div className={reviewing ? "hidden" : "grid lg:grid-cols-[minmax(0,26rem)_1fr] gap-5 items-start"} onPointerDown={() => send({ type: "touched" })}>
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
          {state.step === "on" && (
            <button type="button" aria-pressed={settings.sound} aria-label="Sound" onClick={() => { wakeSounds(); set({ sound: !settings.sound }); if (!settings.sound) play("done"); }} className="absolute top-3 left-3 p-3 rounded-full bg-paper-950/60 text-paper-50">
              {settings.sound ? <Volume2 className="w-5 h-5" aria-hidden /> : <VolumeX className="w-5 h-5" aria-hidden />}
            </button>
          )}
          {state.step === "on" && index && (
            <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 pl-4 pr-3 py-3 bg-paper-950/80">
              {tray[0] ? <>
                <p className="flex-1 min-w-0"><span className="block font-medium truncate">{tray[0].card.name}</span><span className="block text-sm text-paper-200 truncate">{tray[0].doubt ? "Hard to read, check it in the review" : tray[0].again ? "Read twice in a row" : `${plural(tray[0].q, "copy", "copies")}${tray[0].f ? `, ${tray[0].f}` : ""}`}</span></p>
                <button type="button" aria-label={`One more ${tray[0].card.name}`} onClick={() => more(tray[0], 1)} className={`${primaryBtn} shrink-0 min-h-14 min-w-20 text-lg font-semibold`}>+1</button>
              </> : <p className="flex-1 text-center font-medium">{seen.name ?? "Looking for a card"}</p>}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setDialog("settings")} className={neutralBtn}><Settings2 className="w-4 h-4" aria-hidden /> Settings</button>
          <button type="button" onClick={() => setDialog("sets")} disabled={!index} className={neutralBtn}>
            {picked.length === 0 ? "Any set" : picked.length <= 3 ? picked.map(p => p.code).join(", ") : `${picked.length} sets`}
          </button>
          <div role="group" aria-label="Finish" className="inline-flex rounded-lg border border-paper-200 dark:border-paper-700 p-0.5 bg-paper-50 dark:bg-paper-800">
            {([["auto", "Auto"], ["normal", "Normal"], ["foil", "Foil only"]] as const).map(([v, label]) => (
              <button key={v} type="button" aria-pressed={settings.finish === v} onClick={() => set({ finish: v })}
                className={`px-3 py-1.5 text-sm font-medium rounded-md ${settings.finish === v ? "bg-white dark:bg-paper-900 shadow-sm" : "text-paper-600 dark:text-paper-300"}`}>{label}</button>
            ))}
          </div>
          {!into && tray.length > 0 && others.length > 0 && <button type="button" onClick={() => setDialog("groups")} className={neutralBtn}>Saved for later ({others.length})</button>}
        </div>
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-3 mb-2">
          <h2 className="text-lg font-semibold">{count ? plural(count, "card") : "Nothing scanned yet"}</h2>
          {worth > 0 && <p className="font-semibold tabular-nums">{formatPrice(worth)}</p>}
        </div>
        {into && tray.length > 0 && <button type="button" onClick={save} className={`${primaryBtn} w-full sm:w-auto sm:mr-2 mb-2 min-h-12`}>Add {plural(count, "card")} to {into.label}</button>}
        {said && !tray.length === said.startsWith("Saved") && <p role="status" className="mb-3 text-sm font-medium text-emerald-700 dark:text-emerald-400">{said}.</p>}
        {tray.length > 0 && <button type="button" onClick={() => { track("scan review", { cards: count, check: tray.filter(t => t.unsure || t.again).length }); setReviewing(true); }} className={`${into ? neutralBtn : primaryBtn} w-full sm:w-auto mb-4 min-h-12`}>Review {plural(count, "card")}</button>}
        {tray.length > 0 && fields("scan", true)}
        {error && <Problem>{error}</Problem>}
        {waiting > 0 && <p role="status" className="mb-3 text-sm font-medium">No connection. What you added is kept on this device and saved when you&apos;re back online.</p>}
        {(saving || notice) && <p role="status" className={`mb-3 text-sm font-medium ${notice?.bad ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-400"}`}>{saving ? "Saving…" : <>{notice!.text}. {to && isPile(to) && to.cards.length > 0 ? <Link href={`/collection/put-away?from=${encodeURIComponent(to.id)}`} className="underline underline-offset-2">Put them away</Link> : <Link href="/collection" className="underline underline-offset-2">See your binders</Link>}{notice!.undo && costing && <> <button type="button" onClick={() => { setCosting(false); void takeBack(); change(notice!.undo!, "Undone", false); }} className="underline underline-offset-2">Undo</button></>}</>}</p>}
        {!into && !tray.length && others.length > 0 && <section className="mb-4"><h3 className="font-semibold">Saved for later</h3><SavedGroups groups={others} busy={moving} onResume={g => void resume(g)} onDelete={drop} /></section>}
        {!into && !tray.length && api?.costs && <Link href="/collection/groups" className={`${neutralBtn} min-h-11 mr-2 mb-2`}><ChartLine className="w-4 h-4" aria-hidden /> Profit by group</Link>}
        {!into && !tray.length && !!binders?.some(b => b.cards.length) && <button type="button" onClick={() => setDialog("cost")} className={`${neutralBtn} min-h-11 mr-2 mb-2`}>Set what earlier cards cost</button>}
        <ul className="divide-y divide-paper-200 dark:divide-paper-800">
          {tray.map(s => <ScanRow key={s.key} {...row(s)} />)}
        </ul>
      </div>
      </div>

      {dialog === "sets" && index && <SetFilter all={index.releases} picks={settings.sets} onChange={sets => set({ sets })} onClose={() => setDialog(null)} />}
      {fixing && (
        <Dialog title="Which printing is it?" wide onClose={() => setDialog(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photos[fixing.key] && <figure className="mb-6"><img src={photos[fixing.key]} alt={`Your ${fixing.card.name}`} className="w-52 aspect-[5/7] object-cover rounded-xl" /><figcaption className="mt-1 text-sm text-paper-600 dark:text-paper-300">Your card</figcaption></figure>}
          {fixing.options.length > 1 && (
            <ul className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
              {fixing.options.map(o => (
                <li key={o.id}><button type="button" aria-pressed={o.id === fixing.card.id} onClick={() => { track("scan fix", { key: fixing.key, from: fixing.card.id, to: o.id, name: o.name, was: fixing.card.name, how: "options", place: fixing.options.indexOf(o) }); edit(fixing.key, { card: o, unsure: false, doubt: false, ...(o.id === fixing.card.id ? {} : finishOf(o, settings.finish)), by: "tap" }); setDialog(null); }} className={`w-full p-2 rounded-xl text-left ${o.id === fixing.card.id ? "bg-sakura-100 dark:bg-sakura-950" : "hover:bg-paper-100 dark:hover:bg-paper-800"}`}>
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
            edit(fixing.key, { card, options: [card], unsure: false, doubt: false, ...finishOf(card, settings.finish), by: "tap" });
            setDialog(null);
          }} />
        </Dialog>
      )}
      {dialog === "groups" && <Dialog title="Saved for later" onClose={() => setDialog(null)}><p className="text-sm text-paper-600 dark:text-paper-300">Your current scans are saved for later when you carry on with another group.</p>{error && <Problem>{error}</Problem>}<SavedGroups groups={others} busy={moving} onResume={g => void resume(g)} onDelete={drop} /></Dialog>}
      {dialog === "cost" && binders && <DayCost binders={binders} onClose={() => setDialog(null)} onSave={(ops, done, g) => { track("scan cost", { ops: ops.length }); const wrong = ops.length ? change(ops, done) : null; if (!wrong) { setCosting(true); note(g, true); } return wrong; }} />}
      {dialog === "settings" && (
        <Dialog title="Scanning settings" onClose={() => setDialog(null)} footer={<div className="flex justify-end"><button type="button" onClick={() => setDialog(null)} className={primaryBtn}>Done</button></div>}>
          <div className="space-y-4">
            <p className="text-sm text-paper-600 dark:text-paper-300">Cards you scan from now on are recorded with these. Change single cards in the review.</p>
            <div className="grid grid-cols-2 gap-4">
              <div><label className={labelCls} htmlFor="scan-c">Condition</label><select id="scan-c" value={settings.condition} onChange={e => set({ condition: e.target.value })} className={inputCls}>{CONDITIONS.map(c => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="scan-l">Language</label><select id="scan-l" value={settings.language} onChange={e => set({ language: e.target.value })} className={inputCls}><Languages /></select></div>
            </div>
            {([["priceSounds", "Extra sound for cards worth $1 or more, and a bigger one from $10"], ["skipCheap", "Leave cards under $1 out of the total"]] as const).map(([k, label]) => (
              <label key={k} className="flex items-center gap-3 py-1 cursor-pointer"><input type="checkbox" className="w-5 h-5 shrink-0" checked={settings[k]} onChange={e => set({ [k]: e.target.checked })} /> {label}</label>
            ))}
          </div>
        </Dialog>
      )}
      {dialog && typeof dialog === "object" && "bulk" in dialog && <BulkDialog title={`Edit ${plural(countOf(tray.filter(s => dialog.bulk.includes(s.key))), "card")}`} onClose={() => setDialog(null)} onSave={(ch: CardChange) => {
        const { f, ...rest } = ch, keys = new Set(dialog.bulk);
        track("scan bulk", { cards: keys.size, what: Object.keys(ch).join() });
        update(t => t.map(s => (!keys.has(s.key) ? s : {
          ...s, ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v === null || v === false ? undefined : v])),
          // Only into a finish the printing comes in
          ...(f === undefined || !s.card.finishes.includes(f ?? "nonfoil") ? {} : { f: f ?? undefined, by: "tap" as const }),
        })));
        setDialog(null);
        return null;
      }} />}
      {detailing && <ScanDetails key={detailing.key} scan={detailing} onClose={() => setDialog(null)} onSave={d => { track("scan details", { key: detailing.key }); edit(detailing.key, { ...d, ...(d.f === detailing.f ? {} : { by: "tap" }) }); setDialog(null); }} />}
      {dialog === "add" && (
        <Dialog title="Add a card" wide onClose={() => setDialog(null)}>
          <PrintingPicker onPick={p => {
            const card: ScanCard = { row: -1, id: p.id, name: p.n, set: p.s, setName: p.sn, number: p.cn, rarity: p.r, finishes: p.finishes }, key = `${session.current}-m${++added.current}`;
            track("scan add by hand", { key, id: card.id, name: card.name });
            update(t => [{ key, card, options: [card], q: 1, unsure: false, ...finishOf(card, settings.finish) }, ...t]);
            setUndo(null); setDialog(null);
          }} />
        </Dialog>
      )}
    </div>
  );
}
