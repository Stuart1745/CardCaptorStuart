"use client";

// A photo of the whole pool on the mat: the set, the photo, what was read on it, and putting right what wasn't.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, ImagePlus, Loader2, Plus, Send, Trash2 } from "lucide-react";
import { cardKey } from "@/lib/cardName";
import { pictureOf } from "@/lib/brew";
import type { Opened } from "@/lib/pools";
import { pickNames, releases, type Release } from "@/lib/scan/sets";
import { track } from "@/lib/usage";
import { Dialog, Problem, plural, todayDate } from "../collection/ui";
import { inputCls, labelCls, neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { frontOf, good, panelCls, soft, warm } from "../brew/parts";
import { SetFilter } from "../scan/SetFilter";
import type { ScanCard } from "../scan/worker";
import type { FromMat, OnMat, ToMat } from "./mat-worker";

interface Spot extends OnMat { key: number; /** Looked at by a person */ checked?: boolean }
type Step = { at: "index" | "pictures"; part: number } | { at: "ready" } | { at: "reading" } | { at: "done" } | { at: "failed"; why: string };

/** The photo as it's sent to be checked: large enough to read every name, small enough for a slow connection */
async function jpegOf(file: Blob): Promise<Uint8Array> {
  const b = await createImageBitmap(file), k = Math.min(1, 3200 / Math.max(b.width, b.height)), c = document.createElement("canvas"); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  const g = c.getContext("2d")!; g.imageSmoothingQuality = "high"; g.drawImage(b, 0, 0, c.width, c.height); b.close();
  const out = await new Promise<Blob | null>(r => c.toBlob(r, "image/jpeg", 0.85)); if (!out) throw new Error("no picture");
  return new Uint8Array(await out.arrayBuffer());
}

export function MatPhoto({ each, into = "pool", lone = false, picks, onPicks, onDone, onSend }: { /** Cards in a pack, when every column is one */ each: number | null; /** What the photo is of */ into?: "pool" | "deck"; /** A promo lies next to the packs */ lone?: boolean; onSend: (jpeg: Uint8Array, about: object) => Promise<void>; picks: string[]; onPicks: (picks: string[]) => void; onDone: (cards: Opened[]) => void }) {
  const worker = useRef<Worker | null>(null), [step, setStep] = useState<Step>({ at: "index", part: 0 });
  const [all, setAll] = useState<Release[] | null>(null), [cards, setCards] = useState<ScanCard[]>([]), [choosing, setChoosing] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null), [spots, setSpots] = useState<Spot[]>([]), [fix, setFix] = useState<number | "new" | null>(null);
  const chosen = useRef(picks.join()), keys = useRef(0), began = useRef(0), more = useRef(onPicks);
  const file = useRef<File | null>(null), read = useRef<object[]>([]), [sent, setSent] = useState<"no" | "sending" | "yes" | "failed">("no");
  const send = (m: ToMat, move: Transferable[] = []) => worker.current?.postMessage(m, move);

  useEffect(() => {
    const w = new Worker(new URL("./mat-worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    w.onmessage = (e: MessageEvent<FromMat>) => {
      const m = e.data;
      if (m.type === "loading") setStep({ at: m.what, part: m.done / m.total });
      else if (m.type === "index") { const l = releases(m.sets, m.boxes, todayDate()), whole = l.find(r => r.code === chosen.current)?.picks; setAll(l);
        // A set picked by itself, when the pool was made: with the bonus sheets in its boosters
        if (whole && whole.length > 1) { chosen.current = whole.join(); more.current(whole); }
        if (chosen.current) w.postMessage({ type: "sets", picks: chosen.current.split(",") } satisfies ToMat); else setStep({ at: "ready" }); }
      else if (m.type === "ready") { setCards(m.cards); setStep({ at: "ready" }); }
      else if (m.type === "failed") { track("mat failed", { why: m.message.slice(0, 80) }); setStep({ at: "failed", why: m.message }); }
      else {
        setSpots(m.cards.map(c => ({ ...c, key: keys.current++ })));
        if (m.done) { read.current = m.cards.map(c => ({ id: c.card.id, name: c.card.name, sure: c.sure, column: c.column, quad: c.quad.map(v => Math.round(v * 1e4) / 1e4) })); setStep({ at: "done" }); track("mat read", { cards: m.cards.length, unsure: m.cards.filter(c => !c.sure).length, secs: Math.round(m.ms / 100) / 10 }); }
      }
    };
    w.onerror = () => setStep({ at: "failed", why: "Photos can't be read in this browser. Update Chrome and try again." });
    return () => { w.terminate(); worker.current = null; };
  }, []);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  const close = () => {
    setChoosing(false);
    if (picks.join() === chosen.current) return;
    chosen.current = picks.join(); setCards([]);
    if (picks.length) { setStep({ at: "pictures", part: 0 }); send({ type: "sets", picks }); } else setStep({ at: "ready" });
  };
  const take = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const taken = e.target.files?.[0]; e.target.value = "";
    if (!taken) return;
    try {
      const image = await createImageBitmap(taken); file.current = taken; read.current = []; setSent("no");
      began.current = performance.now(); setSpots([]); setPhoto(URL.createObjectURL(taken)); setStep({ at: "reading" });
      send({ type: "photo", image, each }, [image]);
    } catch { setStep({ at: "failed", why: "That picture couldn't be opened. Use a photo (JPEG or PNG)." }); }
  };
  const unsure = spots.filter(s => !s.sure && !s.checked), names = all && picks.length ? pickNames(picks, all).map(p => p.name).join(", ") : null;
  const put = (s: Spot) => setSpots(l => (l.some(x => x.key === s.key) ? l.map(x => (x.key === s.key ? s : x)) : [...l, s]));
  const columns = useMemo(() => inColumns(spots), [spots]);
  // One short column at the side is the promo
  const promo = (columns.at(-1)?.length ?? 9) <= 3 ? columns.length - 1 : (columns[0]?.length ?? 9) <= 3 ? 0 : -1;
  const short = each ? columns.map((l, i) => ({ n: i + 1, has: l.length, cut: l.filter(s => s.quad.slice(0, 4).some(v => v < -0.004 || v > 1.004)).length > 1 })).filter(c => c.n - 1 !== promo && c.has !== each) : [], cut = short.filter(c => c.cut);
  const sendPhoto = async () => {
    if (!file.current) return;
    setSent("sending");
    try {
      const jpeg = await jpegOf(file.current), now = spots.map(s => ({ id: s.card.id, name: s.card.name, checked: !!s.checked, quad: s.quad.map(v => Math.round(v * 1e4) / 1e4) }));
      // Without a connection the database would wait for one forever
      await Promise.race([onSend(jpeg, { picks, each, read: read.current, now, screen: [innerWidth, innerHeight] }), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 60_000))]);
      setSent("yes"); track("mat sent", { cards: spots.length, kb: Math.round(jpeg.length / 1024) });
    } catch { setSent("failed"); }
  };
  const finish = () => {
    const n = new Map<string, number>();
    for (const s of spots) n.set(s.card.id, (n.get(s.card.id) ?? 0) + 1);
    track("mat added", { cards: spots.length, fixed: spots.filter(s => s.checked).length });
    onDone([...n].map(([id, qty]) => ({ id, qty })));
  };
  const ready = picks.length > 0 && cards.length > 0 && (step.at === "ready" || step.at === "done" || step.at === "failed");
  const pick = (label: string, Icon: typeof Camera, cls: string, camera: boolean) => (
    <label className={`${cls} ${ready ? "cursor-pointer" : "opacity-50 pointer-events-none"} focus-within:outline-2 focus-within:outline-offset-2`}>
      <Icon className="w-4 h-4" aria-hidden /> {label}
      <input type="file" accept="image/*" {...(camera ? { capture: "environment" as const } : {})} disabled={!ready} onChange={e => void take(e)} className="sr-only" />
    </label>
  );

  return (
    <div className="space-y-5">
      <div className={`p-4 ${panelCls}`}>
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0"><span className={`block text-sm ${soft}`}>Set</span><span className="block font-semibold">{names ?? "Not picked yet"}</span></p>
          <button type="button" disabled={!all} onClick={() => setChoosing(true)} className={picks.length ? neutralBtn : primaryBtn}>{picks.length ? "Change" : "Pick the set"}</button>
        </div>
        {(step.at === "index" || step.at === "pictures") && (
          <div role="status" className="mt-3 text-sm">
            {step.at === "index" ? "Opening the card index" : "Getting the set's pictures, once for each set"}…
            <span className="mt-1.5 block h-2 rounded-full bg-paper-200 dark:bg-paper-800 overflow-hidden"><span className="block h-full rounded-full bg-sakura-500 transition-[width]" style={{ width: `${Math.round(step.part * 100)}%` }} /></span>
          </div>
        )}
      </div>

      {!photo && (
        <div className="space-y-2 text-sm">
          <h2 className="text-base font-semibold">Lay the cards out</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>{each ? "One column for each pack, six in all, with the promo by itself." : "Straight columns, of any length."} Each card covers the one above it up to its name.</li>
            <li>Keep every name in sight, all facing the same way, with a finger&apos;s width between columns.</li>
            <li>Hold the phone flat above the mat and fill the picture with the cards, every name whole and a little mat showing at the sides. Even light works best: watch for glare on foils.</li>
            <li>A mat with a picture on it is fine. If cards go missing, a plain sheet under them helps.</li>
            <li>{into === "deck" ? "Get the whole deck in one picture. Basic lands can stay out: add those afterwards." : "Too many for one picture? Take two, each of different cards. They add up."}</li>
          </ul>
          <p className={soft}>The photo is read on this phone and isn&apos;t sent anywhere, unless you send it to be checked.</p>
        </div>
      )}
      {step.at === "failed" && <Problem>{step.why}</Problem>}
      {step.at !== "reading" && <div className="flex flex-wrap gap-2">{pick(photo ? "Take it again" : "Take the photo", Camera, photo ? neutralBtn : primaryBtn, true)}{pick("Choose a photo", ImagePlus, neutralBtn, false)}</div>}

      {photo && (
        <>
          <div className="relative rounded-xl overflow-hidden bg-paper-200 dark:bg-paper-800">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt={`Your ${into} on the mat`} className="block w-full h-auto" />
            <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden className="absolute inset-0 w-full h-full">
              {/* Lowest last, as the cards lie */}
              {[...spots].filter(s => s.quad.length).sort((a, b) => a.quad[1] - b.quad[1]).map(s => (
                <polygon key={s.key} onClick={() => setFix(s.key)} points={[0, 2, 4, 6].map(i => `${s.quad[i] * 1000},${s.quad[i + 1] * 1000}`).join(" ")} vectorEffect="non-scaling-stroke" strokeWidth={2.5}
                  className={`cursor-pointer ${s.sure || s.checked ? "stroke-emerald-400 fill-emerald-400/10" : "stroke-amber-400 fill-amber-400/35"}`} />
              ))}
            </svg>
          </div>
          <p role="status" className="font-semibold">
            {step.at === "reading" ? <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Reading the cards… {spots.length > 0 && `${spots.length} so far`}</span>
              : <>{plural(spots.length, "card")} {unsure.length > 0 ? <span className={warm}>· {unsure.length} to check</span> : spots.length > 0 && <span className={good}>· all read clearly</span>}</>}
          </p>
          {step.at === "done" && short.length > 0 && <p className={`text-sm ${warm}`}>{short.map(c => `Column ${c.n} has ${c.has}`).join(", ")}. A pack has {each}, so look {short.length === 1 ? "there" : "at those"} for cards that were missed or added twice.{cut.length > 0 && ` The names in column ${cut.map(c => c.n).join(" and ")} run off the edge of the photo. Take it again from a little higher, with every name inside.`}</p>}
          {step.at === "done" && lone && promo < 0 && columns.length > 3 && !spots.some(s => !s.quad.length) && <p className={`text-sm ${warm}`}>The promo wasn&apos;t found. It has to lie all inside the photo. You can also add it with &ldquo;One it missed&rdquo;.</p>}
          {(step.at === "done" || step.at === "failed") && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {sent === "yes" ? <p role="status" className={`text-sm font-semibold ${good}`}>Sent, with what was read on it.</p>
                : <button type="button" disabled={sent === "sending"} onClick={() => void sendPhoto()} className={neutralBtn}><Send className="w-4 h-4" aria-hidden /> {sent === "sending" ? "Sending…" : "Read badly? Send this photo"}</button>}
              {sent === "failed" ? <Problem>It couldn&apos;t be sent. Check your connection and try again.</Problem> : sent === "no" && <p className={`text-sm ${soft}`}>It goes to your own account only, to make the reading better.</p>}
            </div>
          )}
          {step.at === "done" && !spots.length && <p className="text-sm">No cards were found. Check that the right set is picked, that the names are in sight, and that the cards fill the picture.</p>}
          {step.at === "done" && spots.length > 0 && (
            <>
              <p className={`text-sm ${soft}`}>{into === "deck" ? "Count them against your deck." : each ? "Count them against your pool: a prerelease pool is usually six packs of 14 and the promo, 85 in all." : "Count them against your pool."} Tap a card, here or in the picture, to change it.</p>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {columns.map((l, i) => (
                  <section key={l[0].key} aria-label={`Column ${i + 1}`} className={`${panelCls} overflow-hidden`}>
                    {columns.length < 14 && <h3 className={`px-3 pt-2 text-sm ${soft}`}>Column {i + 1} · <span className={short.some(c => c.n === i + 1) ? `font-semibold ${warm}` : ""}>{l.length}{each && i !== promo && ` of ${each}`}</span></h3>}
                    <ol>{l.map(s => (
                      <li key={s.key}><button type="button" onClick={() => setFix(s.key)} className="w-full min-h-11 px-3 py-1.5 flex items-center justify-between gap-2 text-left text-sm hover:bg-paper-100 dark:hover:bg-paper-800">
                        <span className="min-w-0 truncate">{frontOf(s.card.name)}</span>{!s.sure && !s.checked ? <span className={`shrink-0 font-semibold ${warm}`}>Check</span> : s.checked && <Check className={`shrink-0 w-4 h-4 ${good}`} aria-label="Checked" />}
                      </button></li>
                    ))}</ol>
                  </section>
                ))}
              </div>
              <div className="sticky bottom-3 flex flex-wrap gap-2 p-3 rounded-xl shadow-lg bg-white/95 dark:bg-paper-900/95 border border-paper-200 dark:border-paper-800">
                <button type="button" onClick={finish} className={`${primaryBtn} flex-1`}>Add {plural(spots.length, "card")} to the {into}</button>
                <button type="button" onClick={() => setFix("new")} className={neutralBtn}><Plus className="w-4 h-4" aria-hidden /> One it missed</button>
              </div>
            </>
          )}
        </>
      )}
      {choosing && all && <SetFilter all={all} picks={picks} onChange={onPicks} onClose={close} />}
      {fix !== null && <FixSpot spot={fix === "new" ? null : spots.find(s => s.key === fix) ?? null} photo={photo} cards={cards} onClose={() => setFix(null)}
        onPick={card => { const s = spots.find(x => x.key === fix); put(s ? { ...s, card, checked: true } : { card, quad: [], sure: true, checked: true, column: 1e6, key: keys.current++ }); setFix(null); }}
        onRemove={() => { setSpots(l => l.filter(s => s.key !== fix)); setFix(null); }} />}
    </div>
  );
}

/** Cards by pile, left to right and top to bottom as the cards face */
function inColumns(spots: Spot[]): Spot[][] {
  // Which way they face, all together: by its own tilt, a card that lies crooked would seem to be elsewhere. Fractions of the photo will do.
  let ux = 0, uy = 0; for (const { quad: q } of spots) if (q.length) { const w = Math.hypot(q[2] - q[0], q[3] - q[1]) || 1; ux += (q[2] - q[0]) / w; uy += (q[3] - q[1]) / w; }
  // By the middle of the top edge, where the name is
  const at = (s: Spot) => { const q = s.quad; if (!q.length) return { s, x: 1e6, y: 0 }; const x = (q[0] + q[2]) / 2, y = (q[1] + q[3]) / 2; return { s, x: x * ux + y * uy, y: y * ux - x * uy }; };
  const out = new Map<number, ReturnType<typeof at>[]>(); for (const s of spots) out.set(s.column, [...out.get(s.column) ?? [], at(s)]);
  const middle = (l: { x: number }[]) => l.reduce((n, o) => n + o.x, 0) / l.length;
  return [...out.values()].sort((a, b) => middle(a) - middle(b)).map(l => l.sort((a, b) => a.y - b.y).map(c => c.s));
}

/** The piece of the photo a card was read from, large */
function Piece({ photo, quad }: { photo: string; quad: number[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      const c = canvas.current; if (!c) return;
      const xs = [0, 2].map(i => quad[i] * img.naturalWidth), ys = [1, 3].map(i => quad[i] * img.naturalHeight), all = [0, 2, 4, 6].map(i => [quad[i] * img.naturalWidth, quad[i + 1] * img.naturalHeight]);
      // The top of the card, where its name is, from whichever side the photo was taken
      const along = Math.atan2(ys[1] - ys[0], xs[1] - xs[0]), w = Math.hypot(xs[1] - xs[0], ys[1] - ys[0]), g = c.getContext("2d")!, k = c.width / (w * 1.06);
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
      g.scale(k, k); g.translate(w * 0.03, w * 0.03); g.rotate(-along); g.translate(-all[0][0], -all[0][1]); g.drawImage(img, 0, 0);
    };
    img.src = photo;
    return () => { img.onload = null; };
  }, [photo, quad]);
  return <canvas ref={canvas} width={800} height={260} role="img" aria-label="This card in your photo" className="w-full h-auto rounded-lg bg-paper-200 dark:bg-paper-800" />;
}

function FixSpot({ spot, photo, cards, onPick, onRemove, onClose }: { spot: Spot | null; photo: string | null; cards: ScanCard[]; onPick: (c: ScanCard) => void; onRemove: () => void; onClose: () => void }) {
  const [q, setQ] = useState(""), [name, setName] = useState<string | null>(null);
  const find = cardKey(q), names = useMemo(() => [...new Set(cards.map(c => c.name))].sort((a, b) => a.localeCompare(b)), [cards]);
  const hits = find ? names.filter(n => cardKey(n).includes(find) || n.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 12) : [];
  const prints = cards.filter(c => c.name === (name ?? spot?.card.name));
  return (
    <Dialog title={spot ? "Which card is this?" : "Add a card"} onClose={onClose} footer={spot && (
      <div className="flex justify-between gap-2"><button type="button" onClick={onRemove} className={quietBtn}><Trash2 className="w-4 h-4" aria-hidden /> Not a card</button><button type="button" onClick={() => onPick(spot.card)} className={primaryBtn}>It&apos;s right</button></div>
    )}>
      <div className="space-y-4">
        {spot && photo && spot.quad.length > 0 && <Piece photo={photo} quad={spot.quad} />}
        {spot && <p className="font-semibold">{spot.card.name}{!spot.sure && !spot.checked && <span className={`font-normal ${warm}`}> · only a guess</span>}</p>}
        <div>
          <label htmlFor="mat-name" className={labelCls}>{spot ? "Another card" : "Its name"}</label>
          <input id="mat-name" type="search" autoComplete="off" value={q} onChange={e => { setQ(e.target.value); setName(null); }} placeholder="Part of its name" className={inputCls} />
          {hits.length > 0 && !name && <ul className="mt-1 divide-y divide-paper-100 dark:divide-paper-800">{hits.map(n => <li key={n}><button type="button" onClick={() => { const l = cards.filter(c => c.name === n); if (l.length === 1) onPick(l[0]); else { setName(n); setQ(n); } }} className="w-full min-h-11 text-left px-2 rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800">{n}</button></li>)}</ul>}
          {find && !hits.length && <p className={`mt-2 text-sm ${soft}`}>No card of this set has that in its name. Cards from elsewhere can be added on the pool&apos;s page.</p>}
        </div>
        {(name ?? spot) && prints.length > 1 && (!find || name) && (
          <div><h3 className="text-sm font-semibold mb-2">Which version?</h3>
            <ul className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">{prints.map(c => (
              <li key={c.id}><button type="button" onClick={() => onPick(c)} aria-label={`${c.setName} ${c.number}`} aria-pressed={c.id === spot?.card.id} className={`block w-full rounded-lg overflow-hidden ring-offset-2 dark:ring-offset-paper-900 ${c.id === spot?.card.id ? "ring-2 ring-sakura-500" : ""}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={pictureOf(c.id, "small")} alt="" loading="lazy" className="w-full aspect-[488/680] object-cover" /><span className={`block text-xs py-0.5 ${soft}`}>{c.set.toUpperCase()} {c.number}</span>
              </button></li>
            ))}</ul>
          </div>
        )}
      </div>
    </Dialog>
  );
}
