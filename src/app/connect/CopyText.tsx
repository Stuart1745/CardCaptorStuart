"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

export function CopyText({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = () => navigator.clipboard?.writeText(value).then(() => setCopied(true), () => { /* the address can still be selected */ });
  return (
    <div className="flex items-center gap-1 sm:gap-2 max-w-xl rounded-lg border border-paper-300 dark:border-paper-700 bg-white dark:bg-paper-900 pl-3 sm:pl-4 pr-1 sm:pr-2 py-2">
      <span className="flex-1 min-w-0 font-mono text-[13px] sm:text-sm break-all text-paper-900 dark:text-paper-50 select-all">{value}</span>
      <button type="button" onClick={copy} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium text-paper-700 dark:text-paper-200 hover:bg-paper-100 dark:hover:bg-paper-800 transition-colors">
        {copied ? <Check className="w-4 h-4" aria-hidden /> : <Copy className="w-4 h-4" aria-hidden />}
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}
