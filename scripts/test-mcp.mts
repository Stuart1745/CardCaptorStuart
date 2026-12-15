// End-to-end test of the MCP server: sign-in, tokens and every tool, with the real MCP client.
// Nothing real is touched: Firestore is a stand-in in this process, filled with copies of the
// site's public decks and boxes. Card and bracket lookups do go to Scryfall and Commander Spellbook.
//   npm run build && npm run test:mcp
import { spawn, execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";

const PORT = 3111, DB_PORT = 3112, SITE = `http://localhost:${PORT}`;
process.env.SITE_ORIGIN = SITE;
process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${DB_PORT}`;

let failed = 0, passed = 0;
const ok = (what: string, pass: unknown, detail = "") => { if (pass) passed++; else { failed++; console.log(`FAIL ${what}${detail ? `\n     ${detail.slice(0, 600)}` : ""}`); } };

// --- A stand-in Firestore ---
type Raw = { name: string; fields: Record<string, unknown>; updateTime: string };
const docs = new Map<string, Raw>();
let tick = Date.now();
const ROOT = "projects/cardcaptorstuart/databases/(default)/documents/";
const put = (path: string, fields: Record<string, unknown>) => docs.set(path, { name: ROOT + path, fields, updateTime: new Date(tick++).toISOString() });
const db = createServer(async (req, res) => {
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
const deckCount = [...docs.keys()].filter(k => k.startsWith("decks/")).length;
const card = (n: string, q: number, extra = {}) => ({ n, s: "fdn", sn: "Foundations", cn: "1", r: "R", q, id: "17844223-f9fb-4cd8-ba8e-d1db07e5ba55", a: "2026-01-01", p: 2.5, ...extra });
put("users/owner1/collection/rares", { binder: { stringValue: "Rares" }, kind: { stringValue: "binder" }, importedAt: { timestampValue: "2026-12-01T12:00:00Z" }, cards: { stringValue: JSON.stringify([card("Sol Ring", 3), card("Blood Artist", 1, { f: "foil" })]) } });

// --- The site ---
const site = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
site.stdout.on("data", d => (log += d)); site.stderr.on("data", d => (log += d));
const stop = () => { if (process.platform === "win32") try { execFileSync("taskkill", ["/PID", String(site.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* gone */ } else site.kill(); db.close(); };
try {
  for (let i = 0; i < 60; i++) { try { await fetch(`${SITE}/brackets`); break; } catch { await new Promise(r => setTimeout(r, 500)); } }
  const oauth = await import("../src/lib/server/oauth");

  // --- Discovery ---
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) => fetch(SITE + path, { method: "POST", headers: { ...(body instanceof URLSearchParams ? {} : { "Content-Type": "application/json" }), ...headers }, body: body instanceof URLSearchParams ? body : JSON.stringify(body) });
  const bare = await post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" });
  ok("no token is refused", bare.status === 401);
  ok("401 says where to sign in", bare.headers.get("www-authenticate")?.includes(`resource_metadata="${SITE}/.well-known/oauth-protected-resource/mcp"`), bare.headers.get("www-authenticate") ?? "");
  ok("401 doesn't narrow what apps ask for", !/scope=/.test(bare.headers.get("www-authenticate") ?? ""));
  for (const p of ["", "/mcp"]) {
    const r = await (await fetch(`${SITE}/.well-known/oauth-protected-resource${p}`)).json() as Record<string, unknown>;
    ok(`resource metadata${p}`, r.resource === `${SITE}/mcp`);
    const a = await (await fetch(`${SITE}/.well-known/oauth-authorization-server${p}`)).json() as Record<string, unknown>;
    ok(`server metadata${p}`, a.token_endpoint === `${SITE}/oauth/token` && a.registration_endpoint);
  }
  ok("other well-known paths 404", (await fetch(`${SITE}/.well-known/oauth-protected-resource/x`)).status === 404);

  // --- Who may register ---
  const CLAUDE = "https://claude.ai/api/mcp/auth_callback";
  for (const [uri, app] of [[CLAUDE, "Claude"], ["https://oauth-redirect.googleusercontent.com/r/abc", "Gemini"], ["https://antigravity.google/oauth-callback", "Antigravity"], ["http://localhost:5555/callback", "An app on this computer"],
    ["https://evil.example/api/mcp/auth_callback", null], ["https://claude.ai.evil.example/api/mcp/auth_callback", null], ["https://claude.ai/other", null], ["https://claude.ai@evil.example/api/mcp/auth_callback", null],
    ["https://claude.ai/api/mcp/auth_callback#x", null], ["http://claude.ai/api/mcp/auth_callback", null], ["https://oauth-redirect.googleusercontent.com.evil.example/r/x", null], ["javascript:alert(1)", null], ["http://localhost.evil.example/cb", null]] as const) {
    ok(`redirect ${uri}`, oauth.appForRedirect(uri) === app);
  }
  ok("unknown redirect can't register", (await post("/oauth/register", { client_name: "Claude", redirect_uris: ["https://evil.example/cb"] })).status === 400);
  const register = async (uri: string, name = "Test") => (await (await post("/oauth/register", { client_name: name, redirect_uris: [uri] })).json() as { client_id: string }).client_id;
  const clientId = await register(CLAUDE);
  ok("registers", clientId?.startsWith("ccs1."));

  // --- The authorize request ---
  const verifier = randomBytes(32).toString("base64url"), challenge = createHash("sha256").update(verifier).digest("base64url");
  const params = { client_id: clientId, redirect_uri: CLAUDE, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", state: "st&1", scope: "read write", resource: `${SITE}/mcp` };
  const good = oauth.checkAuthorize(params);
  if ("error" in good) throw new Error(good.error);
  ok("names the app by where it lives", good.app === "Claude");
  for (const [what, change] of Object.entries({ "no PKCE": { code_challenge: undefined }, "plain PKCE": { code_challenge_method: "plain" }, "unregistered redirect": { redirect_uri: "http://localhost:1/cb" }, "other resource": { resource: "https://x.example/mcp" }, "bad client": { client_id: "ccs1.zzz" },
    "forged client": { client_id: `ccs1.${Buffer.from(JSON.stringify(["Claude", "https://evil.example/"])).toString("base64url")}`, redirect_uri: "https://evil.example/" } })) ok(`authorize refuses ${what}`, "error" in oauth.checkAuthorize({ ...params, ...change }));
  const local = await register("http://localhost:5555/callback", "Claude Code");
  ok("this computer: any port", !("error" in oauth.checkAuthorize({ ...params, client_id: local, redirect_uri: "http://localhost:6001/callback" })));
  ok("this computer: not any path", "error" in oauth.checkAuthorize({ ...params, client_id: local, redirect_uri: "http://localhost:6001/other" }));
  const page = await fetch(`${SITE}/oauth/authorize?${new URLSearchParams(params)}`);
  ok("authorize page can't be framed", page.status === 200 && page.headers.get("x-frame-options") === "DENY" && page.headers.get("content-security-policy")?.includes("frame-ancestors 'none'"));
  ok("approve needs the owner", (await post("/oauth/approve", { params, access: "write" })).status === 403 && (await post("/oauth/approve", { params }, { Authorization: "Bearer abc" })).status === 403);
  ok("connections need the owner", (await fetch(`${SITE}/oauth/connections`)).status === 403);

  // --- The owner's ID token ---
  const keys = await generateKeyPair("RS256"), other = await generateKeyPair("RS256");
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(keys.publicKey)), alg: "RS256" }] });
  const { ADMIN_EMAILS } = await import("../src/lib/admin");
  const idToken = (claims: Record<string, unknown> = {}, o: { aud?: string; exp?: string; key?: typeof keys.privateKey } = {}) => new SignJWT({ email: ADMIN_EMAILS[0], email_verified: true, ...claims }).setProtectedHeader({ alg: "RS256" }).setSubject("owner1")
    .setIssuer("https://securetoken.google.com/cardcaptorstuart").setAudience(o.aud ?? "cardcaptorstuart").setIssuedAt().setExpirationTime(o.exp ?? "1h").sign(o.key ?? keys.privateKey);
  const owner = await oauth.ownerFromIdToken(`Bearer ${await idToken()}`, jwks);
  ok("owner's ID token works", owner?.uid === "owner1");
  for (const [what, t] of Object.entries({ "another person": idToken({ email: "x@example.com" }), "unverified email": idToken({ email_verified: false }), "another project": idToken({}, { aud: "other" }), "expired": idToken({}, { exp: "-1h" }), "wrong signature": idToken({}, { key: other.privateKey }) })) ok(`ID token refused: ${what}`, (await oauth.ownerFromIdToken(`Bearer ${await t}`, jwks)) === null);

  // --- Codes and tokens ---
  type Tokens = { access_token: string; refresh_token: string; scope: string; error?: string };
  const token = async (form: Record<string, string>) => { const r = await post("/oauth/token", new URLSearchParams(form)); return { status: r.status, body: await r.json() as Tokens }; };
  const redeem = (code: string, change: Record<string, string> = {}) => token({ grant_type: "authorization_code", code, redirect_uri: CLAUDE, client_id: clientId, code_verifier: verifier, ...change });
  const code = await oauth.issueCode(owner!, good, "write");
  const back = new URL(oauth.redirectBack(good, { code }));
  ok("sent back with code and state", back.searchParams.get("code") === code && back.searchParams.get("state") === "st&1" && back.origin === "https://claude.ai");
  const both = await Promise.all([redeem(code), redeem(code)]);
  ok("a code works exactly once", both.filter(b => b.status === 200).length === 1 && both.some(b => b.body.error === "invalid_grant"), JSON.stringify(both.map(b => b.status)));
  const t = both.find(b => b.status === 200)!.body;
  for (const [what, change] of Object.entries<Record<string, string>>({ "wrong verifier": { code_verifier: "x".repeat(43) }, "other redirect": { redirect_uri: "https://claude.com/api/mcp/auth_callback" }, "other client": { client_id: local } })) ok(`code refused: ${what}`, (await redeem(await oauth.issueCode(owner!, good, "write"), change)).body.error === "invalid_grant");
  ok("tokens are stored only as hashes", ![...docs].some(([p, d]) => (p + JSON.stringify(d)).includes(t.access_token) || (p + JSON.stringify(d)).includes(t.refresh_token)) && [...docs.keys()].some(k => k.startsWith("mcpTokens/")));
  const r1 = await token({ grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: clientId });
  ok("refresh works", r1.status === 200 && r1.body.refresh_token !== t.refresh_token && r1.body.scope === "read write");
  ok("a refresh asked twice still works", (await token({ grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: clientId })).status === 200);
  ok("an access token can't refresh", (await token({ grant_type: "refresh_token", refresh_token: t.access_token, client_id: clientId })).status === 400);
  ok("a refresh token can't call tools", (await post("/mcp", {}, { Authorization: `Bearer ${t.refresh_token}` })).status === 401);

  // --- Tools ---
  const connect = async (access: string) => { const c = new Client({ name: "test", version: "1" }); await c.connect(new StreamableHTTPClientTransport(new URL(`${SITE}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${access}` } } })); return c; };
  const viewer = await connect((await redeem(await oauth.issueCode(owner!, good, "read"))).body.access_token);
  const readTools = (await viewer.listTools()).tools;
  ok("view only: no changing tools", readTools.length > 5 && readTools.every(x => x.annotations?.readOnlyHint), readTools.map(x => x.name).join());
  const refusedEdit = await viewer.callTool({ name: "delete_deck", arguments: { deck_id: "fin-ffx", confirm_name: "Counter Blitz" } }).then(r => r.isError, () => true);
  ok("view only: edits refused", refusedEdit && docs.has("decks/fin-ffx"));

  const c = await connect(r1.body.access_token);
  const tools = (await c.listTools()).tools;
  ok("every tool has a title and description", tools.every(x => x.title && x.description && x.annotations));
  console.log(`${tools.length} tools: ${tools.map(x => x.name).join(", ")}`);
  const show = process.argv.includes("--show");
  const run = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await c.callTool({ name, arguments: args });
    const out = (r.content as { text: string }[])[0]?.text ?? "";
    if (show) console.log(`\n=== ${name} ${JSON.stringify(args)}${r.isError ? " [error]" : ""}\n${out.slice(0, 1800)}`);
    return { out, error: !!r.isError };
  };
  const expect = async (what: string, name: string, args: Record<string, unknown>, want: (string | RegExp)[], error = false) => {
    const r = await run(name, args);
    ok(what, r.error === error && want.every(w => (typeof w === "string" ? r.out.includes(w) : w.test(r.out))), r.out);
    return r.out;
  };
  const deck = (id: string) => docs.get(`decks/${id}`)?.fields as Record<string, { stringValue?: string; arrayValue?: { values: { mapValue: { fields: Record<string, { stringValue?: string; integerValue?: string; booleanValue?: boolean }> } }[] } }> | undefined;
  const has = (id: string, name: string) => !!deck(id)?.cards.arrayValue?.values.some(v => v.mapValue.fields.name.stringValue === name);

  await expect("list_decks", "list_decks", {}, [`${deckCount} decks`, "fin-ffx", "Bracket 3 · Clash"]);
  await expect("get_deck by name", "get_deck", { deck: "Mono white humans" }, ["mono-white-humans-b3mb", "Greymond", "has a primer", "100 cards"]);
  await expect("get_deck decklist", "get_deck", { deck: "mono-white-humans-b3mb", view: "decklist" }, ["(SLX) 18"]);
  await expect("get_deck unknown", "get_deck", { deck: "nope" }, ["list_decks"], true);
  await expect("get_deck path trick", "get_deck", { deck: "../users/owner1" }, ["No deck"], true);
  await expect("check_bracket", "check_bracket", { deck: "fin-ffx" }, ["Farewell", "Bracket 2", "Austere Command"]);
  await expect("list_game_changers", "list_game_changers", {}, ["59 Game Changers", "Mox Opal"]);
  await expect("search_cards", "search_cards", { query: "!\"Sol Ring\"" }, ["Sol Ring", "3 owned (3 in Rares)"]);
  await expect("search_cards owned", "search_cards", { query: "otag:life-drain id<=b t:creature", owned_only: true }, [/Blood Artist|none is in the collection/]);
  await expect("search_cards none", "search_cards", { query: "!zzzzqq" }, ["No cards match"]);
  await expect("search_cards bad query", "search_cards", { query: "(((" }, [/Scryfall refused/], true);
  await expect("check_collection", "check_collection", { names: ["Sol Ring", "Mana Crypt"] }, ["Owned: 1 of 2", "Mana Crypt"]);
  await expect("search_collection", "search_collection", { finish: "foil" }, ["Blood Artist", "paid $2.50"]);
  await expect("collection_summary", "collection_summary", {}, ["4 cards", "$10.00", "Dec 1, 2026"]);
  await expect("list_play_boxes", "list_play_boxes", {}, ["Reality Fracture", "EV $", "for 6 (sealed)", "Draft cost per person $"]);
  await expect("get_play_box", "get_play_box", { box: "Final Fantasy" }, ["30 of 30", "Market price", "add the most"]);
  await expect("get_draft_guide", "get_draft_guide", { set: "tdm", top_cards: 3 }, ["Jeskai Flurry", "Mobilize", "17Lands"]);

  // Changing a deck: one swap leaves every other card exactly as it was
  const before = JSON.stringify(deck("fin-ffx")!.cards.arrayValue!.values.filter(v => v.mapValue.fields.name.stringValue !== "Farewell"));
  await expect("edit: swap", "edit_deck_cards", { deck: "fin-ffx", cut: [{ name: "farewell" }], add: [{ name: "austere command" }] }, ["cut 1 farewell", "added 1 Austere Command"]);
  ok("edit: other cards untouched", !has("fin-ffx", "Farewell") && has("fin-ffx", "Austere Command") && JSON.stringify(deck("fin-ffx")!.cards.arrayValue!.values.filter(v => v.mapValue.fields.name.stringValue !== "Austere Command")) === before);
  const list = deck("fin-ffx")!.decklistText.stringValue!;
  ok("edit: text matches", list.includes("1 Austere Command") && !/farewell/i.test(list));
  await expect("edit: not in deck", "edit_deck_cards", { deck: "fin-ffx", cut: [{ name: "Black Lotus" }] }, ["isn't in the deck", "Nothing was saved"], true);
  await expect("edit: the commander", "edit_deck_cards", { deck: "fin-ffx", cut: [{ name: "Tidus, Yuna's Guardian" }] }, ["is the commander"], true);
  await expect("edit: misspelled", "edit_deck_cards", { deck: "fin-ffx", add: [{ name: "Sool Ringg" }] }, ["couldn't find"], true);
  await expect("edit: off color", "edit_deck_cards", { deck: "fin-ffx", add: [{ name: "Lightning Bolt" }] }, ["outside the deck's", "over"]);
  const versions = await expect("versions", "restore_deck", { deck_id: "fin-ffx" }, ["Cut 1 farewell", "Added 1 Lightning Bolt"]);
  const first = versions.split("\n").filter(l => l.startsWith("- ")).at(-1)!.slice(2).split(":")[0];
  await expect("restore", "restore_deck", { deck_id: "fin-ffx", version: first }, ["Restored"]);
  ok("restore: back as it was", has("fin-ffx", "Farewell") && !has("fin-ffx", "Lightning Bolt") && !has("fin-ffx", "Austere Command"));

  await expect("update details", "update_deck", { deck: "fin-ffx", description: "New words", bracket: 4, key_cards: ["Sol Ring"], pods: [] }, ["description", "Bracket 4 · High-Power"]);
  ok("update: saved", deck("fin-ffx")!.description.stringValue === "New words" && !("pods" in deck("fin-ffx")!) && deck("fin-ffx")!.cards.arrayValue!.values.filter(v => v.mapValue.fields.key?.booleanValue).length === 1);
  await expect("update: key card not in deck", "update_deck", { deck: "fin-ffx", key_cards: ["Black Lotus"] }, ["Not in the deck"], true);
  await expect("update: bad link", "update_deck", { deck: "fin-ffx", link: "javascript:alert(1)" }, [], true);

  const made = await expect("create", "create_deck", { name: "Test Brew", decklist: "Commander\n1 Krenko, Mob Boss\n\nDeck\n1 Sol Ring #Ramp\n35 Mountain" }, ["Created Test Brew", "37 cards", "63 short"]);
  const id = made.match(/\((test-brew-\w+)\)/)![1];
  ok("create: saved", deck(id)?.commander.stringValue === "Krenko, Mob Boss" && deck(id)!.thumbnail.stringValue?.startsWith("https://"));
  await expect("create: more of a basic", "edit_deck_cards", { deck: id, cut: [{ name: "Mountain", quantity: 5 }], add: [{ name: "Goblin Guide", set: "ZEN", collector_number: "126", foil: true, roles: ["Beater"] }] }, ["added 1 Goblin Guide", "33 cards"]);
  ok("create: text follows", deck(id)!.decklistText.stringValue!.includes("30 Mountain") && deck(id)!.decklistText.stringValue!.includes("1 Goblin Guide (ZEN) 126 *F* #Beater"), deck(id)!.decklistText.stringValue);
  await expect("create: no commander", "create_deck", { name: "X", decklist: "1 Sol Ring" }, ["commander"], true);
  await expect("create: from Archidekt", "create_deck", { archidekt_url: "https://example.com/decks/1" }, ["Archidekt"], true);
  await expect("delete: wrong name", "delete_deck", { deck_id: id, confirm_name: "Other" }, ["Nothing was deleted"], true);
  await expect("delete", "delete_deck", { deck_id: id, confirm_name: "Test Brew" }, ["Deleted"]);
  const gone = await expect("deleted deck's versions", "restore_deck", { deck_id: id }, ["Deleted"]);
  await expect("undelete", "restore_deck", { deck_id: id, version: gone.split("\n").find(l => l.includes('"Deleted"'))!.slice(2).split(":")[0] }, ["Restored Test Brew"]);
  ok("undelete: back", has(id, "Goblin Guide"));

  await expect("open packs", "open_packs", { box: "Avatar", packs: 3 }, ["30 -> 27"]);
  await expect("open too many", "open_packs", { box: "Avatar", packs: 28 }, ["Nothing was changed"], true);
  await expect("put back", "open_packs", { box: "Avatar", packs: -3 }, ["27 -> 30"]);
  await expect("open a cube", "open_packs", { box: "fdn-jumpstart-cube" }, ["replayed"], true);
  await expect("add a box", "add_play_box", { set: "dsk", name: "Duskmourn", packs: 36, cost: 120 }, ["Added Duskmourn"]);
  await expect("add a box: bad set", "add_play_box", { set: "zzzz", name: "X", packs: 36 }, ["no set ZZZZ"], true);
  await expect("update a box", "update_play_box", { box: "Duskmourn", cost: 99.5, packs_left: 20 }, ["99.50", "36 -> 20"]);

  // --- Disconnecting ---
  ok("revoke", (await post("/oauth/revoke", new URLSearchParams({ token: r1.body.refresh_token }))).status === 200);
  ok("revoked: no more calls", (await post("/mcp", {}, { Authorization: `Bearer ${r1.body.access_token}` })).status === 401);
  ok("revoked: no more refresh", (await token({ grant_type: "refresh_token", refresh_token: r1.body.refresh_token, client_id: clientId })).body.error === "invalid_grant");
  ok("revoked: the other app still works", (await viewer.listTools()).tools.length === readTools.length);
} catch (e) {
  failed++;
  console.log("FAIL stopped early:", e);
} finally {
  stop();
}
if (failed) console.log(`\nSite log:\n${log.slice(-2000)}`);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
