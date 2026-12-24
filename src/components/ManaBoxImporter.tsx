"use client";

import React, { useMemo, useState } from "react";
import Papa from "papaparse";
import { AlertCircle, Upload } from "lucide-react";
import { MANABOX_COLUMNS, addFileOps, binderFromManaBox, countOf, newInFile, paidOf, untouched, type CollectionBinder, type FileBinder } from "@/lib/collection";
import { formatPrice } from "@/lib/cardPrices";
import { neutralBtn, primaryBtn } from "./formStyles";
import type { CollectionStore } from "./collection/useCollection";
import { plural } from "./collection/ui";

/**
 * Read a ManaBox export (Collection > Export > CSV in the ManaBox app). Until something is changed
 * on the site, the collection is made to match the file. After that the site is in charge: only
 * cards it doesn't have are added. Says what will happen first; nothing is saved until the button.
 */
export function ManaBoxImporter({ binders, change, onDone }: { binders: CollectionBinder[]; change: CollectionStore["change"]; onDone: () => void }) {
  const [parsed, setParsed] = useState<{ file: string; binders: FileBinder[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setParsed(null);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: res => {
        const cols = res.meta.fields ?? [];
        const missing = MANABOX_COLUMNS.filter(c => !cols.includes(c));
        if (missing.length) {
          setError(`This doesn't look like a ManaBox export: it has no ${missing.join(", ")} column${missing.length > 1 ? "s" : ""}.`);
          return;
        }
        const found = binderFromManaBox(res.data);
        if (!found.length) { setError("The file has no cards in it."); return; }
        setParsed({ file: file.name, binders: found });
      },
      error: err => setError(`Couldn't read the file: ${err.message}`),
    });
  };

  const match = untouched(binders);
  const plan = useMemo(() => parsed && { fresh: newInFile(binders, parsed.binders), gone: newInFile(parsed.binders, binders) }, [binders, parsed]);
  const count = (list: FileBinder[] = []) => countOf(list.flatMap(b => b.cards));
  const file = parsed?.binders ?? [], fresh = count(plan?.fresh), gone = count(plan?.gone);

  const save = () => {
    if (!parsed || !plan) return;
    const e = match
      ? change([{ op: "replaceAll", binders: parsed.binders }], `Your collection matches ${parsed.file}`)
      : change(addFileOps(binders, plan.fresh), `Added ${plural(fresh, "card")} from ${parsed.file}`);
    if (e) setError(e); else onDone();
  };

  return (
    <div className="space-y-4">
      <label className="flex flex-col items-center justify-center gap-2 p-6 border-2 border-dashed border-paper-300 dark:border-paper-700 rounded-xl bg-paper-50 dark:bg-paper-900 hover:bg-paper-100 dark:hover:bg-paper-800 transition-colors cursor-pointer text-center focus-within:ring-2 focus-within:ring-sakura-500">
        <Upload className="w-8 h-8 text-paper-500 dark:text-paper-400" aria-hidden />
        <span className="font-semibold text-paper-800 dark:text-paper-100">Choose a ManaBox CSV export</span>
        <span className="text-sm text-paper-600 dark:text-paper-300">
          {match ? "In ManaBox: Collection, then Export, then CSV." : "Only cards you don't have here are added. Nothing you've moved or changed on this site is touched."}
        </span>
        <input type="file" accept=".csv,text/csv" onChange={onFile} className="sr-only" />
      </label>

      {error && (
        <p role="alert" className="flex items-center gap-2 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden /> {error}
        </p>
      )}

      {parsed && (
        <div className="rounded-xl border border-paper-200 dark:border-paper-700 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-sm text-paper-700 dark:text-paper-200 space-y-1">
            <p><span className="font-semibold">{parsed.file}</span>: {plural(count(file), "card")} in {plural(file.length, "binder or deck", "binders and decks")}, {formatPrice(paidOf(file.flatMap(b => b.cards)))} paid.</p>
            {match ? (
              <p>Your collection here will match this file{binders.length > 0 ? `: ${plural(fresh, "new card")}, ${plural(gone, "card")} gone, and every card in the binder ManaBox has it in` : ""}.</p>
            ) : fresh === 0 ? (
              <p>You already have all of these.</p>
            ) : (
              <p>{plural(fresh, "card")} you don&apos;t have yet will be added: {plan!.fresh.map(b => `${count([b]).toLocaleString("en-US")} to ${b.binder}`).join(", ")}.</p>
            )}
          </div>
          <div className="flex gap-2 shrink-0">
            <button type="button" onClick={() => setParsed(null)} className={neutralBtn}>Cancel</button>
            {(match || fresh > 0) && <button type="button" onClick={save} className={primaryBtn}>{match ? "Import it" : `Add ${plural(fresh, "card")}`}</button>}
          </div>
        </div>
      )}
    </div>
  );
}
