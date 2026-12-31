"use client";

import React, { useMemo, useState } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { identityOf, packageFor, shelfOf, stockOf, type Brew, type BrewCard, type Package, type Shelf } from "@/lib/brew";
import { cardKey } from "@/lib/cardName";
import type { CollectionBinder } from "@/lib/collection";
import { newDeckId, parseDecklist } from "@/lib/decks";
import { stapleBinder } from "@/lib/putAway";
import { cycleFor } from "@/lib/staples";
import { track } from "@/lib/usage";
import { useCycles } from "../build/useFile";
import { knownRules } from "../collection/putAwayApi";
import { Dialog, Problem, plural } from "../collection/ui";
import { dangerBtn, inputCls, labelCls, neutralBtn, primaryBtn } from "../formStyles";
import { PickCards } from "./PickCards";
import { fromLines } from "./cardsByName";
import { frontOf, panelCls, soft } from "./parts";
import type { BrewApi } from "./useBrewApi";

/** The deck that is open, when a package can be added to one */
export interface Into { deck: Brew; shelf: Shelf | null; add: (cards: BrewCard[], said: string) => void }

/** The owner's packages: made, changed, and added to the deck that is open */
export function PackageShelf({ api, packages, onChange, binders, into }: { api: BrewApi; packages: Package[] | null; onChange: (l: Package[]) => void; binders: CollectionBinder[] | null; into?: Into }) {
  const [editing, setEditing] = useState<Package | "new" | null>(null), [open, setOpen] = useState<{ title: string; about?: string; cards?: BrewCard[]; names?: { name: string; qty: number }[]; from?: Package } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const given = into?.shelf, shelf = useMemo(() => given ?? (binders ? shelfOf(binders, "") : null), [given, binders]);
  const cycles = useCycles(!!into), ci = into ? identityOf(into.deck.cards) : null, there = new Set((into?.deck.cards ?? []).map(c => cardKey(c.name)));
  const staples = into && binders ? stapleBinder(binders, knownRules().staples) : undefined;
  const save = async (p: Package) => {
    try { await api.packages.save(p); } catch { return "That couldn't be saved. Try again in a moment."; }
    onChange([...(packages ?? []).filter(x => x.id !== p.id), p].sort((a, b) => a.name.localeCompare(b.name))); setEditing(null); track("deck builder", { did: "package saved", cards: p.cards.length });
    return null;
  };
  const remove = async (p: Package) => { try { await api.packages.remove(p.id); onChange((packages ?? []).filter(x => x.id !== p.id)); setEditing(null); return null; } catch { return "That couldn't be deleted. Try again in a moment."; } };
  const add = (cards: BrewCard[], title: string) => { into!.add(cards.map(c => ({ ...c, board: "main" })), `${title} added`); setOpen(null); track("deck builder", { did: "package added", cards: cards.length }); };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-4"><button type="button" onClick={() => { setError(null); setEditing("new"); }} className={into ? neutralBtn : primaryBtn}><Plus className="w-4 h-4" aria-hidden /> New package</button></div>
      {error && <Problem>{error}</Problem>}
      {!packages ? <p role="status" className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading your packages…</p>
        : !packages.length ? <p className={`max-w-prose ${soft}`}>{into ? "You have no packages yet. Make one from a category of this deck, or paste a list." : "No packages yet."}</p>
        : (
          <ul className={into ? "space-y-3" : "grid sm:grid-cols-2 lg:grid-cols-3 gap-3"}>
            {packages.map(p => {
              const n = p.cards.reduce((t, c) => t + c.qty, 0), mine = p.cards.filter(c => stockOf(shelf, c.name)?.free).length, fit = into && packageFor(p, into.deck);
              return (
                <li key={p.id} className={`p-4 ${panelCls}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><h3 className="font-semibold leading-snug">{p.name}</h3><p className={`text-sm tabular-nums ${soft}`}>{plural(n, "card")}{shelf && `, you have ${mine}`}{fit && fit.off.length > 0 && `, ${fit.off.length} off color`}</p></div>
                    <button type="button" aria-label={`Change ${p.name}`} onClick={() => setEditing(p)} className="shrink-0 p-2.5 -m-1.5 rounded-lg hover:bg-paper-100 dark:hover:bg-paper-800"><Pencil className="w-4 h-4" aria-hidden /></button>
                  </div>
                  <p className={`mt-1 text-sm line-clamp-2 ${soft}`}>{p.cards.map(c => frontOf(c.name)).join(", ")}</p>
                  {into && (fit!.add.length ? <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => add(fit!.add, p.name)} className={primaryBtn}>Add {fit!.add.length === p.cards.length ? "all" : fit!.add.length}</button><button type="button" onClick={() => setOpen({ title: p.name, cards: p.cards, from: p })} className={neutralBtn}>Choose cards</button></div> : <p className="mt-2 text-sm font-medium">{fit!.had.length ? (fit!.off.length ? "What fits is in this deck already." : "All in this deck.") : "None fit this deck's colors."}</p>)}
                </li>
              );
            })}
          </ul>
        )}

      {into && (
        <section aria-labelledby="ready-heading" className="mt-8">
          <h3 id="ready-heading" className="font-brand font-bold text-lg">Ready to add</h3>
          <p className={`mb-3 text-sm ${soft}`}>Your staples binder, and lands and mana rocks that come in sets, in this deck&apos;s colors.</p>
          <ul className={`divide-y divide-paper-100 dark:divide-paper-800 ${panelCls} px-4`}>
            {staples && staples.cards.length > 0 && <li><button type="button" onClick={() => setOpen({ title: staples.binder, about: "What is in your staples binder and fits this deck.", names: [...new Map(staples.cards.map(c => [cardKey(c.n), { name: c.n, qty: 1 }])).values()] })} className="w-full min-h-12 py-2 flex items-center justify-between gap-3 text-left font-medium">{staples.binder}<span className={`shrink-0 text-sm font-normal tabular-nums ${soft}`}>{plural(staples.cards.length, "card")}</span></button></li>}
            {(cycles.data ?? []).map(c => { const l = cycleFor(c, ci ?? "WUBRG"), left = l.filter(s => !there.has(cardKey(s.n))), mine = left.filter(s => stockOf(shelf, s.n)?.free).length; return l.length > 0 && (
              <li key={c.k}><button type="button" disabled={!left.length} onClick={() => setOpen({ title: c.n, about: `${c.about}.`, names: left.map(s => ({ name: s.n, qty: 1 })) })} className="w-full min-h-12 py-2 flex items-center justify-between gap-3 text-left font-medium disabled:font-normal">{c.n}<span className={`shrink-0 text-sm font-normal tabular-nums ${soft}`}>{left.length ? `${plural(left.length, "card")}, you have ${mine}` : "All in"}</span></button></li>
            ); })}
          </ul>
          {cycles.failed && <p className="mt-2 text-sm">The lands and rocks couldn&apos;t be loaded. <button type="button" onClick={cycles.again} className="font-semibold underline underline-offset-2">Try again</button></p>}
        </section>
      )}
      {editing && <EditPackage was={editing === "new" ? undefined : editing} deck={into?.deck} shelf={shelf} onSave={save} onRemove={remove} onClose={() => setEditing(null)} />}
      {open && into && <PickCards key={open.title} title={open.title} about={open.about} cards={open.cards} names={open.names} deck={into.deck} shelf={shelf} onAdd={l => add(l, open.title)} onClose={() => setOpen(null)} />}
    </>
  );
}

const listOf = (cards: BrewCard[]) => cards.map(c => `${c.qty} ${c.name} (${c.set.toUpperCase()}) ${c.cn}${c.foil ? " *F*" : ""}`).join("\n");
/** Name a package and list its cards. In a deck, a category of it can fill the list. */
export function EditPackage({ was, deck, start, shelf, onSave, onRemove, onClose }: { was?: Package; deck?: Brew; start?: { name: string; cards: BrewCard[] }; shelf: Shelf | null; onSave: (p: Package) => Promise<string | null>; onRemove?: (p: Package) => Promise<string | null>; onClose: () => void }) {
  const [name, setName] = useState(was?.name ?? start?.name ?? ""), [text, setText] = useState(listOf(was?.cards ?? start?.cards ?? [])), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [sure, setSure] = useState(false);
  const groups = [...Map.groupBy((deck?.cards ?? []).filter(c => c.board === "main"), c => c.tags?.[0] ?? "Other")].sort(([a], [b]) => a.localeCompare(b));
  const save = async () => {
    const lines = parseDecklist(text);
    if (!name.trim()) return setError("Give the package a name.");
    if (!lines.length) return setError("List the cards, one a line.");
    setBusy(true); setError(null);
    try {
      const { cards, missed } = await fromLines(lines.map(l => ({ ...l, board: "main" as const })), shelf);
      if (missed.length) { setBusy(false); return setError(`Not a card Scryfall knows: ${missed.slice(0, 5).join(", ")}. Fix or remove ${missed.length === 1 ? "it" : "them"}.`); }
      // What each card is for, as set here before or in the deck
      const tags = new Map([...(deck?.cards ?? []), ...(start?.cards ?? []), ...(was?.cards ?? [])].map(c => [cardKey(c.name), c.tags]));
      const e = await onSave({ id: was?.id ?? `pack-${newDeckId(name)}`, name: name.trim().slice(0, 80), cards: cards.map(c => ({ ...c, tags: tags.get(cardKey(c.name)) ?? c.tags })), at: new Date().toISOString() });
      if (e) { setError(e); setBusy(false); }
    } catch { setError("Scryfall didn't answer. Nothing was saved; try again in a moment."); setBusy(false); }
  };
  const remove = async () => { if (!sure) return setSure(true); setBusy(true); const e = await onRemove!(was!); if (e) { setError(e); setBusy(false); } };
  return (
    <Dialog title={was ? "Change package" : "New package"} onClose={onClose} footer={<div className="flex flex-wrap items-center justify-end gap-2">{was && onRemove && <button type="button" disabled={busy} onClick={() => void remove()} className={`${dangerBtn} mr-auto`}><Trash2 className="w-4 h-4" aria-hidden /> {sure ? "Really delete it?" : "Delete"}</button>}<button type="button" disabled={busy} onClick={() => void save()} className={primaryBtn}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Save</button></div>}>
      <div className="space-y-4">
        <div><label className={labelCls} htmlFor="pk-name">Name</label><input id="pk-name" value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder="Green ramp" className={inputCls} /></div>
        {!was && !start && groups.length > 0 && <div><label className={labelCls} htmlFor="pk-from">Fill it from this deck</label><select id="pk-from" value="" onChange={e => { const g = groups.find(([k]) => k === e.target.value); if (g) { setText(listOf(g[1])); setName(n => n || g[0]); } }} className={inputCls}><option value="">Pick a category</option>{groups.map(([k, l]) => <option key={k} value={k}>{k} ({l.length})</option>)}</select></div>}
        <div><label className={labelCls} htmlFor="pk-list">Cards, one a line</label><textarea id="pk-list" rows={10} value={text} onChange={e => setText(e.target.value)} placeholder={"1 Cultivate\n1 Kodama's Reach\n1 Nature's Lore"} className={`${inputCls} font-mono text-sm`} /></div>
        {error && <Problem>{error}</Problem>}
      </div>
    </Dialog>
  );
}
