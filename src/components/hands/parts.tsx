import React from "react";
import type { HandCard } from "@/lib/hands";

export const panelCls = "bg-white dark:bg-paper-900 rounded-2xl border border-paper-200 dark:border-paper-800 shadow-sm";
export const grid = "grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2 sm:gap-3";

/** The card's picture, or its name when there is none, as for a token */
export function Face({ c }: { c: HandCard }) {
  const src = c.turned ? c.card.image?.replace("/front/", "/back/") : c.card.image;
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" className="w-full h-full object-cover" /> : <span className="flex h-full flex-col justify-center px-1 pt-7 pb-2 text-center text-xs sm:text-sm leading-tight font-semibold break-words">{c.card.name}{c.token && <span className="mt-1 text-xs font-normal">Token</span>}</span>;
}

export function CardButton({ c, picked, on, onClick, label }: { c: HandCard; picked?: boolean; /** Pressed, without looking picked */ on?: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on ?? picked} aria-label={label}
      className={`relative block w-full aspect-[488/680] rounded-[4.5%/3.2%] overflow-hidden bg-paper-200 dark:bg-paper-800 shadow-sm ring-1 ring-paper-900/10 dark:ring-white/10 hover:ring-2 hover:ring-sakura-500 transition-[opacity,box-shadow] duration-150 ${picked ? "opacity-50 !ring-4 !ring-sakura-500" : ""}`}>
      <Face c={c} />
    </button>
  );
}
