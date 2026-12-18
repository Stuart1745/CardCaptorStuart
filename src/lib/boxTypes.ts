// Box-type rules shared by the Play Box list and the set page.

/** Jumpstart-style boxes: each player shuffles two 20-card packs together. */
export const JUMPSTART_PACKS = 2;

/**
 * Cubes, Jumpstart cubes and Beginner Boxes are played and shuffled back in, never opened:
 * nothing is used up, so they have no packs-left count and no per-person cost.
 */
export const isReusableBox = (type?: string) => /cube|jumpstart|beginner/i.test(type ?? "");

/** Packs each player opens: a booster draft is 3 packs, a sealed pool 6. */
export const DRAFT_PACKS = 3;
export const SEALED_PACKS = 6;

/**
 * What a seat costs: the higher of what its packs cost and their EV, to the nearest $5.
 * Null for boxes that are played and shuffled back in, or with nothing to go on.
 */
export function seatCost(b: { type: string; total: number; cost?: string | number }, evPerPack: number | null | undefined, packs = DRAFT_PACKS) {
  const paid = (Number(b.cost) || 0) / b.total * packs, worth = (evPerPack ?? 0) * packs;
  if (isReusableBox(b.type) || !(paid || worth)) return null;
  return { paid, worth, cost: Math.round(Math.max(paid, worth) / 5) * 5 };
}

export const isJumpstartStyle = (type: string) => /jumpstart|beginner/i.test(type);

/** Play Boosters replaced Draft Boosters in 2024; both are made for drafting. */
export const isDraftable = (type: string) => /draft|play booster/i.test(type);

/**
 * What was paid for a box lives in its own document, playBoxCosts/{box ID}, which only the owner
 * can read (firestore.rules). The box itself is public, so it never holds the price.
 */
export const BOX_COSTS = "playBoxCosts";
export interface BoxCost { cost: number }

/** What a new box starts with, from what was typed in. Its price goes in BOX_COSTS. */
export function newBoxData(b: { name: string; setCode: string; type: string; total: number; marketPrice: string; imageUrl: string }) {
  return {
    name: b.name,
    type: b.type,
    capacity: isJumpstartStyle(b.type)
      ? `Up to ${Math.max(2, Math.floor(b.total / JUMPSTART_PACKS))} players, ${JUMPSTART_PACKS} packs each`
      : isDraftable(b.type) ? "Drafts up to 8 players" : "Pack cracking only",
    remaining: b.total,
    total: b.total,
    format: isJumpstartStyle(b.type) ? "Jumpstart" : isDraftable(b.type) ? "Draft" : "Sealed",
    marketPrice: b.marketPrice,
    setCode: b.setCode.toUpperCase(),
    imageUrl: b.imageUrl,
  };
}

/** Which guide (if any) a box gets: Foundations Jumpstart, or the Foundations Beginner Box. */
export function jumpstartProduct(type?: string, setCode?: string): string | null {
  const t = (type ?? "").toLowerCase();
  const set = (setCode ?? "").split(",")[0].trim().toUpperCase();
  if (t.includes("beginner") && set === "FDN") return "fdn-beginner";
  if ((t.includes("jumpstart") || t.includes("cube")) && set === "J25") return "j25";
  return null;
}
