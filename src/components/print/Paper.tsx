"use client";

// A page made to be printed: white paper on screen whatever the theme, and only the paper when printing.

import React from "react";
import { Printer } from "lucide-react";
import { primaryBtn } from "../formStyles";

export function Paper({ children, controls }: { children: React.ReactNode; controls: React.ReactNode }) {
  return (
    <>
      <div className="print:hidden space-y-4 mb-6">
        {controls}
        <div className="flex flex-wrap items-center gap-3"><button type="button" onClick={() => window.print()} className={primaryBtn}><Printer className="w-4 h-4" aria-hidden /> Print or save as PDF</button><span className="text-sm text-paper-600 dark:text-paper-300">On a phone, pick &quot;Save as PDF&quot; as the printer.</span></div>
      </div>
      <div className="bg-white text-black [color-scheme:light] rounded-xl shadow-md border border-paper-200 p-4 sm:p-8 text-sm leading-snug print:p-0 print:border-0 print:shadow-none print:rounded-none print:text-[10pt]">{children}</div>
    </>
  );
}
/** A line to fill in by hand when nothing was typed */
export const Blank = ({ label, value, className = "" }: { label: string; value?: string; className?: string }) => (
  <div className={`flex items-end gap-2 ${className}`}><span className="shrink-0 font-semibold">{label}</span><span className="flex-1 min-w-0 min-h-6 flex items-end border-b border-black"><span className="min-w-0 break-words">{value}</span></span></div>
);
