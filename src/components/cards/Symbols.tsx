import React from "react";
import { splitSymbols, symbolImage } from "@/lib/cardSearch";

/** Card text with its mana and tap symbols drawn, as in "{T}: Add {G}." */
export function Symbols({ text, size = "1.05em" }: { text: string; size?: string }) {
  return (
    <>
      {splitSymbols(text).map((p, i) => (p.symbol
        // eslint-disable-next-line @next/next/no-img-element
        ? <img key={i} src={symbolImage(p.symbol)} alt={p.text} title={p.text} style={{ width: size, height: size }} className="inline-block align-[-0.15em] mx-px rounded-full" />
        : <React.Fragment key={i}>{p.text}</React.Fragment>))}
    </>
  );
}
