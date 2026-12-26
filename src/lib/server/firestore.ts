// Firestore from the server, over its REST API. Server-only: it runs as the site's own service
// account and is not held to firestore.rules, so every caller must check who is asking first.
//
// The access token comes from Google's metadata server at runtime and stays in memory. For local
// work, point FIRESTORE_EMULATOR_HOST at an emulator; no credential is ever read from a file.

export const PROJECT = process.env.GOOGLE_CLOUD_PROJECT || "cardcaptorstuart";
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const API = EMULATOR ? `http://${EMULATOR}/v1` : "https://firestore.googleapis.com/v1";
const ROOT = `projects/${PROJECT}/databases/(default)/documents`;

export interface Doc<T = Record<string, unknown>> { id: string; data: T; updateTime: string }

/** The document changed (or was deleted, or already existed) between the read and the write. */
export class ConflictError extends Error {}

let cached: { token: string; until: number } | null = null;
/** The site's own sign-in to Google Cloud, for this database and for push notifications */
export async function accessToken(): Promise<string> {
  if (EMULATOR) return "owner";
  if (cached && Date.now() < cached.until) return cached.token;
  const res = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", {
    headers: { "Metadata-Flavor": "Google" }, cache: "no-store", signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error("The site couldn't sign in to its database.");
  const t = await res.json() as { access_token: string; expires_in: number };
  cached = { token: t.access_token, until: Date.now() + (t.expires_in - 120) * 1000 };
  return t.access_token;
}

async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T | null> {
  const res = await fetch(`${API}/${path}`, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    ...(init?.body ? { body: JSON.stringify(init.body) } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (res.ok) return await res.json() as T;
  const error = (await res.json().catch(() => null)) as { error?: { status?: string } } | null;
  const status = error?.error?.status;
  if (init?.body && (res.status === 409 || status === "FAILED_PRECONDITION" || status === "NOT_FOUND")) {
    throw new ConflictError("It changed while this was running. Read it again, then retry.");
  }
  if (res.status === 404) return null;
  throw new Error(`The database answered ${res.status}${status ? ` (${status})` : ""}. Try again in a minute.`);
}

// --- Values ---

type Value = Record<string, unknown>;

function encode(v: unknown): Value {
  if (v === null) return { nullValue: null };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (v instanceof Uint8Array) return { bytesValue: Buffer.from(v).toString("base64") };
  if (Array.isArray(v)) return { arrayValue: { values: v.filter(x => x !== undefined).map(encode) } };
  return { mapValue: { fields: encodeFields(v as Record<string, unknown>) } };
}
const encodeFields = (o: Record<string, unknown>): Record<string, Value> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, encode(v)]));

function decode(v: Value): unknown {
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("bytesValue" in v) return new Uint8Array(Buffer.from(v.bytesValue as string, "base64"));
  if ("arrayValue" in v) return ((v.arrayValue as { values?: Value[] }).values ?? []).map(decode);
  if ("mapValue" in v) return decodeFields((v.mapValue as { fields?: Record<string, Value> }).fields);
  return null;
}
const decodeFields = (f: Record<string, Value> = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, decode(v)]));

interface RawDoc { name: string; fields?: Record<string, Value>; updateTime: string }
const toDoc = <T,>(d: RawDoc): Doc<T> => ({ id: d.name.slice(d.name.lastIndexOf("/") + 1), data: decodeFields(d.fields) as T, updateTime: d.updateTime });

// --- Reads ---

const safePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

export async function getDoc<T>(path: string): Promise<Doc<T> | null> {
  const d = await call<RawDoc>(`${ROOT}/${safePath(path)}`);
  return d && toDoc<T>(d);
}

/** Every document in a collection; `fields` limits what is read back. */
export async function listDocs<T>(path: string, fields?: string[]): Promise<Doc<T>[]> {
  const out: Doc<T>[] = [];
  let pageToken = "";
  do {
    const q = new URLSearchParams({ pageSize: "300", ...(pageToken ? { pageToken } : {}) });
    for (const f of fields ?? []) q.append("mask.fieldPaths", f);
    const page = await call<{ documents?: RawDoc[]; nextPageToken?: string }>(`${ROOT}/${safePath(path)}?${q}`);
    out.push(...(page?.documents ?? []).map(d => toDoc<T>(d)));
    pageToken = page?.nextPageToken ?? "";
  } while (pageToken);
  return out;
}

/** Documents of a top-level collection where `field` equals `value`. */
export async function findDocs<T>(collection: string, field: string, value: string): Promise<Doc<T>[]> {
  const rows = await call<{ document?: RawDoc }[]>(`${ROOT}:runQuery`, {
    method: "POST",
    body: { structuredQuery: {
      from: [{ collectionId: collection }],
      where: { fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value: encode(value) } },
    } },
  });
  return (rows ?? []).flatMap(r => (r.document ? [toDoc<T>(r.document)] : []));
}

// --- Writes ---

export type Write =
  /** A new document; refused if one is already there */
  | { create: string; data: Record<string, unknown> }
  /** The whole document, made or replaced, with no condition */
  | { set: string; data: Record<string, unknown> }
  /** Change only the fields given (undefined removes one). Refused if the document is gone, or changed since `ifUpdateTime`. */
  | { patch: string; data: Record<string, unknown>; ifUpdateTime?: string }
  /** Refused if the document is already gone, when mustExist is set, or changed since `ifUpdateTime` */
  | { delete: string; mustExist?: boolean; ifUpdateTime?: string };

/** Apply writes together: all of them, or none (ConflictError when a condition fails). */
export async function commit(writes: Write[]): Promise<void> {
  if (!writes.length) return;
  await call(`${ROOT}:commit`, {
    method: "POST",
    body: { writes: writes.map(w => {
      if ("create" in w) return { update: { name: `${ROOT}/${w.create}`, fields: encodeFields(w.data) }, currentDocument: { exists: false } };
      if ("set" in w) return { update: { name: `${ROOT}/${w.set}`, fields: encodeFields(w.data) } };
      if ("patch" in w) {
        return {
          update: { name: `${ROOT}/${w.patch}`, fields: encodeFields(w.data) },
          updateMask: { fieldPaths: Object.keys(w.data) },
          currentDocument: w.ifUpdateTime ? { updateTime: w.ifUpdateTime } : { exists: true },
        };
      }
      return {
        delete: `${ROOT}/${w.delete}`,
        ...(w.ifUpdateTime ? { currentDocument: { updateTime: w.ifUpdateTime } } : w.mustExist ? { currentDocument: { exists: true } } : {}),
      };
    }) },
  });
}
