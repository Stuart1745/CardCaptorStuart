// Says who is asking when the site looks something up on another site: Web Bot Auth, a signature on each
// request (RFC 9421) that anyone can check against the public key this site publishes at DIRECTORY.
// Shopify's stores ask this of every program: https://shopify.dev/docs/api/usage/web-bot-auth
// Their product search (UCP) asks more of the same signature, or it counts as missing: it must cover the
// whole request, body included, and name our profile, which must list the key:
// https://ucp.dev/latest/specification/signatures/#wba-interop
//
// The private key lives in Google Secret Manager. It is read when first needed and stays in memory.
import { createHash, createPrivateKey, createPublicKey, randomBytes, sign, type KeyObject } from "node:crypto";
import { PROJECT, accessToken } from "./firestore";

const SECRET = "site-request-signing-key", SITE = "https://ccs.stuartrampy.me";
const DIRECTORY = `${SITE}/.well-known/http-message-signatures-directory`;
/** What this site can do as a shopping program: search a catalog, nothing else */
export const PROFILE = `${SITE}/ucp-agent.json`;

export interface SigningKey { key: KeyObject; id: string; x: string }
export function keyFrom(pem: string): SigningKey {
  const key = createPrivateKey(pem), x = createPublicKey(key).export({ format: "jwk" }).x!;
  return { key, x, id: createHash("sha256").update(JSON.stringify({ crv: "Ed25519", kty: "OKP", x })).digest("base64url") };
}

let kept: SigningKey | null = null, missingAt = -Infinity;
/** The site's key, or null when none has been made */
export async function signingKey(): Promise<SigningKey | null> {
  if (kept || Date.now() - missingAt < 60_000) return kept;
  const res = await fetch(`https://secretmanager.googleapis.com/v1/projects/${PROJECT}/secrets/${SECRET}/versions/latest:access`, { headers: { Authorization: `Bearer ${await accessToken()}` }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  // Not made yet, or this site may not read it
  if (res.status === 404 || res.status === 403) { missingAt = Date.now(); return null; }
  if (!res.ok) throw new Error(`Secret Manager answered ${res.status}`);
  const { payload } = await res.json() as { payload: { data: string } };
  return (kept = keyFrom(Buffer.from(payload.data, "base64").toString("utf8")));
}

/** What is published at DIRECTORY and in the profile: the public half only */
export const directory = (k: SigningKey | null) => ({ keys: k ? [{ kty: "OKP", crv: "Ed25519", alg: "EdDSA", use: "sig", kid: k.id, x: k.x }] : [] });

/** Headers that sign a POST of `body` (JSON, sent exactly as given) to a store's product search, good for five minutes */
export function signed(url: string, body: string, k: SigningKey, now = Math.floor(Date.now() / 1000)): Record<string, string> {
  const { host, pathname } = new URL(url), type = "application/json", agent = `profile="${PROFILE}"`, digest = `sha-256=:${createHash("sha256").update(body).digest("base64")}:`;
  const covered = [
    ['"@method"', "POST"], ['"@authority"', host], ['"@path"', pathname], ['"signature-agent";key="sig1"', `"${DIRECTORY}"`],
    ['"ucp-agent"', agent], ['"content-digest"', digest], ['"content-type"', type],
  ];
  const params = `(${covered.map(([name]) => name).join(" ")});created=${now};expires=${now + 300};nonce="${randomBytes(64).toString("base64url")}";keyid="${k.id}";tag="web-bot-auth"`;
  const base = [...covered, ['"@signature-params"', params]].map(([name, value]) => `${name}: ${value}`).join("\n");
  return {
    "Content-Type": type, "Content-Digest": digest, "UCP-Agent": agent, "Signature-Agent": `sig1="${DIRECTORY}"`,
    "Signature-Input": `sig1=${params}`, Signature: `sig1=:${sign(null, Buffer.from(base), k.key).toString("base64")}:`,
  };
}
