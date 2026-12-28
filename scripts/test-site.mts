// What the tests share: a stand-in Firestore in this process, filled with copies of the site's public
// decks and boxes, and the built site running against it. Nothing real is touched.
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";

const PORT = 3111, DB_PORT = 3112;
export const SITE = `http://localhost:${PORT}`;
process.env.SITE_ORIGIN = SITE;
process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${DB_PORT}`;

let failed = 0, passed = 0;
export const ok = (what: string, pass: unknown, detail = "") => { if (pass) passed++; else { failed++; console.log(`FAIL ${what}${detail ? `\n     ${detail.slice(0, 600)}` : ""}`); } };

// --- A stand-in Firestore ---
export type Raw = { name: string; fields: Record<string, unknown>; updateTime: string };
export const docs = new Map<string, Raw>();
let tick = Date.now();
const ROOT = "projects/cardcaptorstuart/databases/(default)/documents/";
export const put = (path: string, fields: Record<string, unknown>) => docs.set(path, { name: ROOT + path, fields, updateTime: new Date(tick++).toISOString() });
const db = createServer(async (req, res) => {
  // As text, so that a letter cut in two between chunks isn't garbled
  req.setEncoding("utf8");
  let raw = "";
  for await (const c of req) raw += c;
  const url = new URL(req.url!, "http://x"), body = raw ? JSON.parse(raw) : null;
  const path = decodeURIComponent(url.pathname).slice(4 + ROOT.length - 1).replace(/^\//, "");
  const send = (status: number, data: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
  if (url.pathname.endsWith(":commit")) {
    for (const w of body.writes) {
      const p = (w.delete ?? w.update.name).slice(ROOT.length), have = docs.get(p), want = w.currentDocument;
      if (want && (("exists" in want && want.exists !== !!have) || ("updateTime" in want && want.updateTime !== have?.updateTime))) return send(400, { error: { status: "FAILED_PRECONDITION" } });
    }
    for (const w of body.writes) {
      const p = (w.delete ?? w.update.name).slice(ROOT.length);
      if (w.delete) docs.delete(p);
      else if (w.updateMask) {
        const fields = { ...docs.get(p)?.fields };
        for (const f of w.updateMask.fieldPaths) { if (f in (w.update.fields ?? {})) fields[f] = w.update.fields[f]; else delete fields[f]; }
        put(p, fields);
      } else put(p, w.update.fields);
    }
    return send(200, {});
  }
  if (url.pathname.endsWith(":runQuery")) {
    const { from, where } = body.structuredQuery, f = where.fieldFilter;
    return send(200, [...docs].filter(([p, d]) => p.startsWith(`${from[0].collectionId}/`) && JSON.stringify(d.fields[f.field.fieldPath]) === JSON.stringify(f.value)).map(([, document]) => ({ document })));
  }
  if (path.split("/").length % 2 === 0) { const d = docs.get(path); return d ? send(200, d) : send(404, { error: { status: "NOT_FOUND" } }); }
  send(200, { documents: [...docs].filter(([p]) => p.startsWith(`${path}/`) && p.split("/").length === path.split("/").length + 1).map(([, d]) => d) });
}).listen(DB_PORT, "127.0.0.1");

for (const c of ["decks", "playBoxes"]) {
  const r = await (await fetch(`https://firestore.googleapis.com/v1/${ROOT}${c}?pageSize=100`)).json() as { documents: Raw[] };
  for (const d of r.documents) put(d.name.slice(ROOT.length), d.fields);
}

// --- The site ---
const site = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
site.stdout.on("data", d => (log += d)); site.stderr.on("data", d => (log += d));
const stop = () => { if (process.platform === "win32") try { execFileSync("taskkill", ["/PID", String(site.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* gone */ } else site.kill(); db.close(); };

/** Resolves once the site answers. */
export async function ready() {
  for (let i = 0; i < 60; i++) { try { await fetch(`${SITE}/brackets`); break; } catch { await new Promise(r => setTimeout(r, 500)); } }
}

/** Stop the site, say how it went and exit. */
export function finish(): never {
  stop();
  if (failed) console.log(`\nSite log:\n${log.slice(-2000)}`);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
