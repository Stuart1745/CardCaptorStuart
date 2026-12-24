// The owner's usage log: what was tapped, how long things took and what went wrong, to see what to
// improve (read it with scripts/usage-report.py). Nothing is recorded until UsageLog starts it, which
// it only does for the owner; for everyone else `track` does nothing.
//
// Events go out in small batches. Each batch waits in this browser until the database has it, so
// closing the page or losing the connection doesn't lose it.

export interface UsageBatch { id: string; session: string; at: string; events: string }
type Save = (batch: UsageBatch) => Promise<void>;

const WAITING = "ccs-usage-", EVERY = 15_000, MOST_WAITING = 40;
let save: Save | null = null, session = "", events: Record<string, unknown>[] = [];

/** Note that something happened. Never put typed text, friends' names or anything secret in `facts`. */
export function track(what: string, facts: Record<string, unknown> = {}) {
  if (save) events.push({ t: Date.now(), what, ...facts });
}

function send(batch: UsageBatch) {
  // Only settles once the server has answered, so a batch sent while offline stays in the browser
  void save?.(batch).catch(e => console.warn("usage log:", e)).then(() => { try { localStorage.removeItem(WAITING + batch.id); } catch { /* private mode */ } });
}

function flush() {
  if (!events.length) return;
  const batch: UsageBatch = { id: `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`, session, at: new Date().toISOString(), events: JSON.stringify(events) };
  events = [];
  try { localStorage.setItem(WAITING + batch.id, JSON.stringify(batch)); } catch { /* full, or private mode */ }
  send(batch);
}

/** Start recording. Returns what stops it. */
export function startUsage(to: Save): () => void {
  save = to; session = crypto.randomUUID().slice(0, 8); events = [];
  try {
    const left = Object.keys(localStorage).filter(k => k.startsWith(WAITING)).sort();
    for (const k of left.splice(0, Math.max(0, left.length - MOST_WAITING))) localStorage.removeItem(k);
    for (const k of left) send(JSON.parse(localStorage.getItem(k)!) as UsageBatch);
  } catch { /* private mode */ }
  const timer = setInterval(flush, EVERY), hidden = () => { if (document.hidden) flush(); };
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", flush);
  return () => { flush(); save = null; clearInterval(timer); document.removeEventListener("visibilitychange", hidden); window.removeEventListener("pagehide", flush); };
}
