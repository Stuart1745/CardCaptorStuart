// Says who is asking when the site looks something up on another site: Web Bot Auth, a signature on each
// request (RFC 9421) that anyone can check against the public key this site publishes at DIRECTORY.
// Shopify's stores ask this of every program: https://shopify.dev/docs/api/usage/web-bot-auth
//
// The private key lives in Google Secret Manager. It is read when first needed and stays in memory.
import { createHash, createPrivateKey, createPublicKey, sign, type KeyObject } from "node:crypto";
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

/** What is published at DIRECTORY: the public half only */
export const directory = (k: SigningKey | null) => ({ keys: k ? [{ kty: "OKP", crv: "Ed25519", alg: "EdDSA", use: "sig", kid: k.id, x: k.x }] : [] });

/** Headers that sign a request to a host, good for five minutes */
export function signed(host: string, k: SigningKey, now = Math.floor(Date.now() / 1000)): Record<string, string> {
  const params = `("@authority" "signature-agent";key="sig1");created=${now};expires=${now + 300};keyid="${k.id}";alg="ed25519";tag="web-bot-auth"`;
  const base = `"@authority": ${host.toLowerCase()}\n"signature-agent";key="sig1": "${DIRECTORY}"\n"@signature-params": ${params}`;
  return { "Signature-Agent": `sig1="${DIRECTORY}"`, "Signature-Input": `sig1=${params}`, Signature: `sig1=:${sign(null, Buffer.from(base), k.key).toString("base64")}:` };
}
