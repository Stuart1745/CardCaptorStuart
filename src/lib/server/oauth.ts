// Sign-in for the MCP server (/mcp): a small OAuth 2.1 authorization server, so Claude, Gemini
// and Antigravity can connect with the owner's OK and never see a password or key.
//
// How it goes: the app registers (/oauth/register), sends the browser to /oauth/authorize, the
// owner signs in with Google and picks "view" or "view and edit", and the app swaps the one-time
// code for tokens (/oauth/token, PKCE required).
//
// Nothing secret is stored: codes and tokens are random, and Firestore holds only their SHA-256
// hashes. There is no signing key or client secret to look after. The collections below are
// closed to browsers by firestore.rules.
//   mcpCodes/{hash}   one-time codes, 5 minutes
//   mcpTokens/{hash}  access tokens (1 hour) and refresh tokens (90 days, renewed on use)
//   mcpGrants/{id}    one per connected app, listed on /connect

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { OAuthError, OAuthErrorCode, type AuthInfo } from "@modelcontextprotocol/server";
import { ADMIN_EMAILS } from "@/lib/admin";
import { ConflictError, commit, findDocs, getDoc, listDocs } from "./firestore";

/** The site's public address. Requests reach the server through a proxy, so it can't be read from them. */
export const SITE = process.env.SITE_ORIGIN
  || (process.env.NODE_ENV === "production" ? "https://ccs.stuartrampy.me" : "http://localhost:3000");
export const MCP_URL = `${SITE}/mcp`;

export type Scope = "read" | "write";
const SCOPES: Scope[] = ["read", "write"];

const CODE_MS = 5 * 60_000;
const ACCESS_MS = 60 * 60_000;
const REFRESH_MS = 90 * 24 * 60 * 60_000;
/** A replaced refresh token still works this long, for an app that lost the answer or asked twice at once. */
const REFRESH_GRACE_MS = 10 * 60_000;

export const oauthMetadata = {
  issuer: SITE,
  authorization_endpoint: `${SITE}/oauth/authorize`,
  token_endpoint: `${SITE}/oauth/token`,
  registration_endpoint: `${SITE}/oauth/register`,
  revocation_endpoint: `${SITE}/oauth/revoke`,
  response_types_supported: ["code"],
  response_modes_supported: ["query"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"],
  revocation_endpoint_auth_methods_supported: ["none"],
  scopes_supported: [...SCOPES, "offline_access"],
  authorization_response_iss_parameter_supported: true,
};
export const resourceMetadata = {
  resource: MCP_URL,
  authorization_servers: [SITE],
  scopes_supported: SCOPES,
  bearer_methods_supported: ["header"],
  resource_name: "Cardcaptor Stuart",
  resource_documentation: `${SITE}/connect`,
};
export const RESOURCE_METADATA_URL = `${SITE}/.well-known/oauth-protected-resource/mcp`;

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const random = (prefix: string) => `${prefix}${randomBytes(32).toString("base64url")}`;

// --- Apps ---

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const GOOGLE_REDIRECT_HOST = /^oauth-redirect(-sandbox|-test)?\.googleusercontent\.com$/;

/**
 * Who a redirect address belongs to, or null if it isn't one we send codes to. Anyone can
 * register an app under any name, so this list, not the name, decides who can connect.
 */
export function appForRedirect(uri: string): string | null {
  let u: URL;
  try { u = new URL(uri); } catch { return null; }
  if (u.hash || u.username || u.password) return null;
  if (u.protocol === "http:" && LOOPBACK.has(u.hostname)) return "An app on this computer";
  if (u.protocol !== "https:" || u.port) return null;
  if ((u.hostname === "claude.ai" || u.hostname === "claude.com") && u.pathname === "/api/mcp/auth_callback") return "Claude";
  if (GOOGLE_REDIRECT_HOST.test(u.hostname) && /^\/[ra]\//.test(u.pathname)) return "Gemini";
  if (u.hostname === "antigravity.google" && u.pathname === "/oauth-callback") return "Antigravity";
  if (u.hostname === "antigravity.google.com" && u.pathname === "/oauth/callback") return "Antigravity";
  return null;
}

interface Client { name: string; redirects: string[] }
const CLIENT_PREFIX = "ccs1.";

/** A client ID is the registration itself, encoded: registering is open to anyone, so there is nothing to keep. */
export function registerClient(body: unknown): Record<string, unknown> {
  const b = (body ?? {}) as { client_name?: unknown; redirect_uris?: unknown };
  const redirects = Array.isArray(b.redirect_uris) ? b.redirect_uris.filter((r): r is string => typeof r === "string") : [];
  if (!redirects.length || redirects.length > 10) throw new OAuthError(OAuthErrorCode.InvalidClientMetadata, "Send between 1 and 10 redirect_uris.");
  const refused = redirects.find(r => r.length > 500 || !appForRedirect(r));
  if (refused) throw new OAuthError(OAuthErrorCode.InvalidRedirectUri, "This server connects only to Claude, Gemini, Antigravity and apps on your own computer.");
  const name = (typeof b.client_name === "string" ? b.client_name : "").replace(/[\p{C}]/gu, "").trim().slice(0, 60);
  return {
    client_id: CLIENT_PREFIX + Buffer.from(JSON.stringify([name, ...redirects])).toString("base64url"),
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name || "MCP client",
    redirect_uris: redirects,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: "read write",
  };
}

function readClient(id: string): Client | null {
  if (!id.startsWith(CLIENT_PREFIX) || id.length > 8000) return null;
  try {
    const list = JSON.parse(Buffer.from(id.slice(CLIENT_PREFIX.length), "base64url").toString()) as unknown;
    if (!Array.isArray(list) || list.length < 2 || !list.every(x => typeof x === "string")) return null;
    return { name: list[0].replace(/[\p{C}]/gu, "").slice(0, 60), redirects: list.slice(1) };
  } catch { return null; }
}

/** The redirect must be one the app registered; on this computer, any port (RFC 8252). */
function redirectMatches(registered: string[], uri: string): boolean {
  if (registered.includes(uri)) return true;
  const portless = (s: string) => {
    const u = new URL(s);
    if (u.protocol !== "http:" || !LOOPBACK.has(u.hostname)) return null;
    u.port = "";
    return u.href;
  };
  const want = portless(uri);
  return want !== null && registered.some(r => appForRedirect(r) && portless(r) === want);
}

// --- The authorize request ---

export interface AuthorizeRequest {
  clientId: string; redirectUri: string; challenge: string; state: string;
  /** What to call the app: where it really lives, plus the name it gave when that is this computer */
  app: string;
  /** The most it may be given */
  maxScope: Scope;
}

const AUTHORIZE_FIELDS = ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "state", "scope", "resource"] as const;
export type AuthorizeParams = Partial<Record<(typeof AUTHORIZE_FIELDS)[number], string>>;

export function authorizeParams(get: (name: string) => unknown): AuthorizeParams {
  return Object.fromEntries(AUTHORIZE_FIELDS.flatMap(f => { const v = get(f); return typeof v === "string" ? [[f, v]] : []; }));
}

const sameUrl = (a: string, b: string) => a.replace(/\/$/, "") === b.replace(/\/$/, "");

export function checkAuthorize(p: AuthorizeParams): AuthorizeRequest | { error: string } {
  const client = readClient(p.client_id ?? "");
  if (!client) return { error: "This app isn't registered here. Remove the connection in the app and add it again." };
  const owner = appForRedirect(p.redirect_uri ?? "");
  if (!owner || !redirectMatches(client.redirects, p.redirect_uri!)) return { error: "This app asked to be sent somewhere it didn't register, so it can't be connected." };
  if (p.response_type !== "code") return { error: "This app asked for a kind of sign-in the site doesn't offer." };
  if (p.code_challenge_method !== "S256" || !/^[\w-]{43}$/.test(p.code_challenge ?? "")) return { error: "This app doesn't support the secure sign-in (PKCE) the site needs." };
  if (p.resource && !sameUrl(p.resource, MCP_URL)) return { error: "This app asked for a different server." };
  const asked = (p.scope ?? "").split(" ").filter(s => SCOPES.includes(s as Scope));
  return {
    clientId: p.client_id!, redirectUri: p.redirect_uri!, challenge: p.code_challenge!, state: p.state ?? "",
    app: LOOPBACK.has(new URL(p.redirect_uri!).hostname) && client.name ? `${client.name} on this computer` : owner,
    maxScope: asked.length && !asked.includes("write") ? "read" : "write",
  };
}

export function redirectBack(r: AuthorizeRequest, result: { code: string } | { error: string }): string {
  const u = new URL(r.redirectUri);
  for (const [k, v] of Object.entries(result)) u.searchParams.set(k, v);
  if (r.state) u.searchParams.set("state", r.state);
  u.searchParams.set("iss", SITE);
  return u.href;
}

// --- The owner ---

const PROJECT = process.env.GOOGLE_CLOUD_PROJECT || "cardcaptorstuart";
const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
export interface Owner { uid: string; email: string }

/** Who a Firebase ID token belongs to, if that is the site's owner (same test as firestore.rules). */
export async function ownerFromIdToken(authorization: string | null, keys: JWTVerifyGetKey = googleKeys): Promise<Owner | null> {
  const token = authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, keys, { issuer: `https://securetoken.google.com/${PROJECT}`, audience: PROJECT, algorithms: ["RS256"] });
    const email = payload.email;
    if (!payload.sub || typeof email !== "string" || payload.email_verified !== true || !ADMIN_EMAILS.includes(email)) return null;
    return { uid: payload.sub, email };
  } catch { return null; }
}

// --- Codes and tokens ---

interface CodeDoc extends Record<string, unknown> { uid: string; email: string; clientId: string; redirectUri: string; challenge: string; scope: string; app: string; expiresAt: string }
interface TokenDoc extends Record<string, unknown> { kind: "access" | "refresh"; grantId: string; uid: string; email: string; clientId: string; app: string; scope: string; expiresAt: string; replaced?: boolean }
export interface GrantDoc extends Record<string, unknown> { uid: string; email: string; app: string; scope: string; createdAt: string; lastUsedAt: string }

const expired = (at: string) => Date.parse(at) <= Date.now();
const invalidGrant = (why: string) => new OAuthError(OAuthErrorCode.InvalidGrant, why);

export async function issueCode(owner: Owner, r: AuthorizeRequest, access: Scope): Promise<string> {
  const code = random("ccs_code_");
  const scope = access === "write" && r.maxScope === "write" ? "read write" : "read";
  await commit([{ create: `mcpCodes/${hash(code)}`, data: {
    ...owner, clientId: r.clientId, redirectUri: r.redirectUri, challenge: r.challenge, scope, app: r.app, expiresAt: new Date(Date.now() + CODE_MS),
  } }]);
  return code;
}

function newTokens(base: Pick<TokenDoc, "grantId" | "uid" | "email" | "clientId" | "app" | "scope">) {
  const access = random("ccs_at_"), refresh = random("ccs_rt_");
  const doc = (kind: TokenDoc["kind"], ms: number) => ({ ...base, kind, expiresAt: new Date(Date.now() + ms) });
  return {
    writes: [
      { create: `mcpTokens/${hash(access)}`, data: doc("access", ACCESS_MS) },
      { create: `mcpTokens/${hash(refresh)}`, data: doc("refresh", REFRESH_MS) },
    ],
    answer: { access_token: access, token_type: "Bearer", expires_in: ACCESS_MS / 1000, refresh_token: refresh, scope: base.scope },
  };
}

export async function tokenRequest(form: URLSearchParams): Promise<Record<string, unknown>> {
  const resource = form.get("resource");
  if (resource && !sameUrl(resource, MCP_URL)) throw new OAuthError(OAuthErrorCode.InvalidTarget, "Tokens here are only for this site's MCP server.");
  const clientId = form.get("client_id") ?? "";
  if (!readClient(clientId)) throw new OAuthError(OAuthErrorCode.InvalidClient, "Unknown client. Register again.");
  switch (form.get("grant_type")) {
    case "authorization_code": return redeemCode(form, clientId);
    case "refresh_token": return refreshTokens(form.get("refresh_token") ?? "", clientId);
    default: throw new OAuthError(OAuthErrorCode.UnsupportedGrantType, "Use authorization_code or refresh_token.");
  }
}

async function redeemCode(form: URLSearchParams, clientId: string) {
  const path = `mcpCodes/${hash(form.get("code") ?? "")}`;
  const found = await getDoc<CodeDoc>(path);
  if (!found) throw invalidGrant("That code is wrong or already used.");
  const c = found.data;
  // Used up whatever happens next; of two requests with the same code, only one gets past this
  try { await commit([{ delete: path, mustExist: true }]); } catch (e) {
    if (e instanceof ConflictError) throw invalidGrant("That code is wrong or already used.");
    throw e;
  }
  const proof = Buffer.from(createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url"));
  const challenge = Buffer.from(c.challenge);
  if (expired(c.expiresAt) || c.clientId !== clientId || c.redirectUri !== form.get("redirect_uri")
    || proof.length !== challenge.length || !timingSafeEqual(proof, challenge)) {
    throw invalidGrant("That code has expired or belongs to another sign-in. Connect again.");
  }
  const grantId = randomBytes(12).toString("hex");
  const now = new Date();
  const t = newTokens({ grantId, uid: c.uid, email: c.email, clientId, app: c.app, scope: c.scope });
  await commit([{ create: `mcpGrants/${grantId}`, data: { uid: c.uid, email: c.email, app: c.app, scope: c.scope, createdAt: now, lastUsedAt: now } }, ...t.writes]);
  return t.answer;
}

async function refreshTokens(token: string, clientId: string) {
  const path = `mcpTokens/${hash(token)}`;
  const t = (await getDoc<TokenDoc>(path))?.data;
  if (!t || t.kind !== "refresh" || t.clientId !== clientId || expired(t.expiresAt) || !ADMIN_EMAILS.includes(t.email)) {
    throw invalidGrant("This connection has ended. Connect again.");
  }
  const next = newTokens({ grantId: t.grantId, uid: t.uid, email: t.email, clientId, app: t.app, scope: t.scope });
  try {
    await commit([
      // Fails if the app was disconnected, so a refresh can't outlive that
      { patch: `mcpGrants/${t.grantId}`, data: { lastUsedAt: new Date() } },
      ...(t.replaced ? [] : [{ patch: path, data: { replaced: true, expiresAt: new Date(Date.now() + REFRESH_GRACE_MS) } }]),
      ...next.writes,
    ]);
  } catch (e) {
    if (e instanceof ConflictError) throw invalidGrant("This connection has ended. Connect again.");
    throw e;
  }
  return next.answer;
}

/** For requireBearerAuth: who an access token belongs to and what it may do. */
export async function verifyAccessToken(token: string): Promise<AuthInfo> {
  const t = token.startsWith("ccs_at_") ? (await getDoc<TokenDoc>(`mcpTokens/${hash(token)}`))?.data : undefined;
  if (!t || t.kind !== "access" || expired(t.expiresAt) || !ADMIN_EMAILS.includes(t.email)) {
    throw new OAuthError(OAuthErrorCode.InvalidToken, "The access token is unknown or has expired.");
  }
  return {
    token, clientId: t.clientId, scopes: t.scope.split(" "), expiresAt: Math.floor(Date.parse(t.expiresAt) / 1000),
    resource: new URL(MCP_URL), extra: { uid: t.uid, app: t.app },
  };
}

// --- Disconnecting ---

export async function revokeGrant(grantId: string): Promise<void> {
  const tokens = await findDocs<TokenDoc>("mcpTokens", "grantId", grantId);
  // The grant first: with it gone, no refresh can add tokens while the old ones are removed
  await commit([{ delete: `mcpGrants/${grantId}` }]);
  for (let i = 0; i < tokens.length; i += 400) await commit(tokens.slice(i, i + 400).map(t => ({ delete: `mcpTokens/${t.id}` })));
}

export async function revokeToken(token: string): Promise<void> {
  const t = await getDoc<TokenDoc>(`mcpTokens/${hash(token)}`);
  if (t) await revokeGrant(t.data.grantId);
}

export async function listGrants(uid: string) {
  return (await listDocs<GrantDoc>("mcpGrants")).filter(g => g.data.uid === uid)
    .map(g => ({ id: g.id, app: g.data.app, canEdit: g.data.scope.includes("write"), createdAt: g.data.createdAt, lastUsedAt: g.data.lastUsedAt }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// --- Responses ---

const NO_STORE = { "Cache-Control": "no-store" };
export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });

/** OAuth's error shape for anything thrown while answering. */
export function oauthFailure(e: unknown): Response {
  if (e instanceof OAuthError) return json({ error: e.code, error_description: e.message }, e.code === OAuthErrorCode.InvalidClient ? 401 : 400);
  console.error("OAuth request failed:", e instanceof Error ? e.message : "unknown error");
  return json({ error: "server_error", error_description: "Something went wrong. Try again." }, 500);
}
