// The usage log: nothing recorded unless started, nothing lost when offline. Run: npm run test:usage
import assert from "node:assert/strict";
import { mock } from "node:test";

const store: Record<string, string> = {};
const localStorage = Object.defineProperties(store, {
  getItem: { value: (k: string) => store[k] ?? null }, setItem: { value: (k: string, v: string) => { store[k] = v; } }, removeItem: { value: (k: string) => { delete store[k]; } },
});
const page = new EventTarget(), win = new EventTarget();
Object.assign(globalThis, { localStorage, document: Object.assign(page, { hidden: false }), window: win });
mock.timers.enable({ apis: ["setInterval"] });
const { startUsage, track } = await import("../src/lib/usage");
type Batch = { id: string; events: string };
const sent: Batch[] = [], whats = (b: Batch) => (JSON.parse(b.events) as { what: string }[]).map(e => e.what);
const settle = () => new Promise(r => setImmediate(r));

track("before");
mock.timers.tick(60_000);
assert.equal(Object.keys(store).length, 0, "nothing is recorded before it starts, or for anyone but the owner");

let stop = startUsage(() => new Promise(() => {})); // offline: never answers
track("one"); track("two");
mock.timers.tick(15_000);
await settle();
assert.equal(Object.keys(store).length, 1, "a batch waits in the browser until the database has it");
track("three");
win.dispatchEvent(new Event("pagehide"));
assert.equal(Object.keys(store).length, 2, "closing the page keeps what wasn't sent yet");
stop();

stop = startUsage(async b => { sent.push(b); });
await settle();
assert.deepEqual(sent.map(whats), [["one", "two"], ["three"]], "the next visit sends what was waiting, in order");
assert.equal(Object.keys(store).length, 0, "and then forgets it");
mock.timers.tick(15_000);
assert.equal(sent.length, 2, "nothing happened, nothing sent");
stop();
track("after");
mock.timers.tick(60_000);
assert.equal(sent.length, 2, "nothing is recorded once stopped");
console.log("usage log: all checks passed");
