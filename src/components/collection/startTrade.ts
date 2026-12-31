/** The trade being put together, in this browser (TradeView) */
export const TRADE = "ccs-trade";
/** Put cards on the owner's side of the trade screen before opening it. The other side stays as it was. */
export function startTrade(give: { from: string; key: string; q: number }[]) {
  try { localStorage.setItem(TRADE, JSON.stringify({ ...JSON.parse(localStorage.getItem(TRADE) ?? "{}"), give })); } catch { /* private mode: it opens empty */ }
}
