// Change a pasted decklist in place: cut and add cards while leaving every other line, with its
// printing, foil mark and tags, exactly as it was. The text stays what the Deck Editor shows.
import { parseDecklist, type Board, type DeckCardEntry } from "./decks";

/** "Front // Back" and "Front" are the same card. */
export const cardKey = (name: string) => name.split(" // ")[0].trim().toLowerCase();

export interface AddLine { qty: number; name: string; board: Exclude<Board, "commander">; set?: string; number?: string; foil?: boolean; roles?: string[] }

export const deckLine = (a: Omit<AddLine, "board">) =>
  `${a.qty} ${a.name}${a.set && a.number ? ` (${a.set.toUpperCase()}) ${a.number}` : ""}${a.foil ? " *F*" : ""}${(a.roles ?? []).map(r => ` #${r}`).join("")}`;

/** A decklist for a deck saved without its text. */
export function textFromCards(cards: DeckCardEntry[]): string {
  const section = (title: string, board: Board) => {
    const lines = cards.filter(c => c.board === board).map(c => deckLine({ ...c, roles: c.tags }));
    return lines.length ? [`${title}\n${lines.join("\n")}`] : [];
  };
  return [...section("Commander", "commander"), ...section("Deck", "main"), ...section("Sideboard", "sideboard")].join("\n\n");
}

export function editDecklistText(text: string, cut: { name: string; qty: number }[], add: AddLine[]): string {
  const rows: (string | null)[] = text.split(/\r?\n/);
  const lines = parseDecklist(text);
  const setQty = (row: number, qty: number) => { rows[row] = `${qty} ${rows[row]!.trim().replace(/^\d+\s*x?\s+/, "")}`; };

  for (const c of cut) {
    let left = c.qty;
    for (const l of lines.filter(l => l.board !== "commander" && cardKey(l.name) === cardKey(c.name))) {
      const n = Math.min(left, l.qty);
      if (!n) continue;
      left -= n;
      l.qty -= n;
      if (l.qty) setQty(l.row, l.qty); else rows[l.row] = null;
    }
  }

  const after = new Map<number, string[]>();
  const tail: Record<AddLine["board"], string[]> = { main: [], sideboard: [] };
  for (const a of add) {
    const same = lines.find(l => l.qty > 0 && l.board === a.board && cardKey(l.name) === cardKey(a.name)
      && (!a.set || (l.set === a.set.toLowerCase() && l.number === a.number)) && !!l.foil === !!a.foil);
    if (same) { same.qty += a.qty; setQty(same.row, same.qty); continue; }
    const last = lines.filter(l => l.board === a.board).at(-1)?.row;
    if (last === undefined) tail[a.board].push(deckLine(a));
    else after.set(last, [...(after.get(last) ?? []), deckLine(a)]);
  }
  const out = rows.flatMap((r, i) => [...(r === null ? [] : [r]), ...(after.get(i) ?? [])]).join("\n").trimEnd();
  return [out, tail.main.length ? `Deck\n${tail.main.join("\n")}` : "", tail.sideboard.length ? `Sideboard\n${tail.sideboard.join("\n")}` : ""]
    .filter(Boolean).join("\n\n");
}
