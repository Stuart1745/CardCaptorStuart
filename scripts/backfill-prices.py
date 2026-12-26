"""Past prices for the owner's cards, for the chart at /collection/value.

  python scripts/backfill-prices.py [--keep DIR] [--fetch-only] [--dry-run]

The site records prices itself once a day (src/lib/server/priceHistory.ts). This fills in the time
before that, and gives cards added since the last run their past. TCGplayer sells no old prices;
tcgcsv.com keeps a daily archive of them from 2024-02-08. One file a week is read, and every day of
the last five weeks. The Magic prices of each day are kept in --keep (outside the repo), so no file
is downloaded twice, as tcgcsv asks.

Needs numpy, 7-Zip, and your own Google Cloud sign-in (gcloud); the access token stays in memory.
Days the site has recorded itself are left as they are.
"""
import argparse, base64, datetime, json, pathlib, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.parse, urllib.request, zlib
import numpy as np

args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
args.add_argument("--keep", default=str(pathlib.Path.home() / "ccs-prices")); args.add_argument("--fetch-only", action="store_true"); args.add_argument("--dry-run", action="store_true")
args = args.parse_args()
sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
KEEP = pathlib.Path(args.keep).resolve(); REPO = pathlib.Path(__file__).resolve().parent.parent
if KEEP == REPO or REPO in KEEP.parents: sys.exit("Choose a place outside the repo.")
KEEP.mkdir(parents=True, exist_ok=True)
SEVEN = shutil.which("7z") or r"C:\Program Files\7-Zip\7z.exe"
AGENT = {"User-Agent": "CardBrowser/1.0", "Accept": "application/json"}
FIRST, DAILY = datetime.date(2024, 2, 8), 35

def get(url, tries=5):
    for i in range(tries):
        time.sleep(3)  # the archive is free: one file at a time, and not in a rush
        try: return urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=90).read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404): return None
            if i == tries - 1: raise
            if e.code == 429: time.sleep(max(60, min(600, int(e.headers.get("Retry-After") or 0))))
        except OSError:
            if i == tries - 1: raise
        time.sleep(3 * (i + 1))

def day_prices(day):
    """Magic's market prices on a day: product numbers, whether foil, and dollars. None when there is no file."""
    kept = KEEP / f"{day}.npz"
    if not kept.exists():
        packed = get(f"https://tcgcsv.com/archive/tcgplayer/prices-{day}.ppmd.7z")
        if packed is None: return None
        with tempfile.TemporaryDirectory() as tmp:
            file = pathlib.Path(tmp) / "day.7z"; file.write_bytes(packed)
            subprocess.run([SEVEN, "x", str(file), f"-o{tmp}", f"{day}/1/*", "-y"], check=True, stdout=subprocess.DEVNULL)
            rows = [(p["productId"], p["subTypeName"] == "Foil", p["marketPrice"]) for f in (pathlib.Path(tmp) / str(day) / "1").glob("*/prices")
                    for p in json.loads(f.read_bytes())["results"] if p["marketPrice"] is not None]
        if len(rows) < 50_000: print(f"{day}: only {len(rows)} prices, left out"); return None
        a = np.array(rows, dtype=np.float64)
        np.savez_compressed(kept, id=a[:, 0].astype(np.int32), foil=a[:, 1].astype(bool), usd=a[:, 2].astype(np.float32))
    with np.load(kept) as z: return z["id"], z["foil"], z["usd"]

# --- What is kept already (see src/lib/priceHistory.ts for how) ---
ROOT = "projects/cardcaptorstuart/databases/(default)/documents"
TOKEN = subprocess.run("gcloud auth print-access-token", shell=True, capture_output=True, text=True, check=True).stdout.strip()
def firestore(path, body=None):
    request = urllib.request.Request(f"https://firestore.googleapis.com/v1/{ROOT}{path}", json.dumps(body).encode() if body else None, {"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(request, timeout=120))
def documents(path):
    found, page = {}, ""
    while True:
        r = firestore(f"{path}?pageSize=300{page}")
        found |= {d["name"].rsplit("/", 1)[1]: d for d in r.get("documents", [])}
        if "nextPageToken" not in r: return found
        page = "&pageToken=" + urllib.parse.quote(r["nextPageToken"])

FINISH = ["", "foil", "etched"]
owners = [u for u in documents("/priceOwners")] or [d["name"].rsplit("/", 1)[1] for d in firestore("/users?showMissing=true&pageSize=100&mask.fieldPaths=x").get("documents", [])]
owners = [u for u in owners if firestore(f"/users/{u}/collection?pageSize=1").get("documents")]
if len(owners) != 1: sys.exit(f"Expected one collection, found {len(owners)}.")
AT = f"/users/{owners[0]}/prices"
binders = [{"kind": d["fields"]["kind"]["stringValue"], "cards": json.loads(d["fields"].get("cards", {}).get("stringValue", "[]"))} for d in documents(f"/users/{owners[0]}/collection").values()]
stored = documents(AT)
blob = lambda d, f: np.frombuffer(base64.b64decode(d["fields"][f]["bytesValue"]), np.uint8)
def grid(d):
    dates = d["fields"]["dates"]["stringValue"].split(",")
    raw = np.frombuffer(zlib.decompress(blob(d, "prices")), np.uint8).astype(np.uint32); half = len(raw) // 2
    steps = (raw[:half] | raw[half:] << 8).reshape(-1, len(dates))
    return dates, (np.cumsum(steps, axis=1) & 0xffff).astype(np.uint16)
def packed(g):
    steps = np.diff(g.astype(np.int64), axis=1, prepend=0).ravel() & 0xffff
    return zlib.compress(np.concatenate([steps & 255, steps >> 8]).astype(np.uint8).tobytes(), 9)

keys, totals = [], {}
if "index" in stored:
    b = blob(stored["index"], "keys").reshape(-1, 17); totals = json.loads(stored["index"]["fields"]["totals"]["stringValue"])
    for r in b: h = r[:16].tobytes().hex(); keys.append(f"{h[:8]}-{h[8:12]}-{h[12:16]}-{h[16:20]}-{h[20:]}|{FINISH[r[16]]}")
seen, before = set(keys), len(keys)
for c in (c for x in binders for c in x["cards"]):
    k = f"{c['id']}|{c.get('f') or ''}"
    if k not in seen: seen.add(k); keys.append(k)
print(f"{len(keys)} cards and finishes, {before} of them kept before")

today = datetime.datetime.now(datetime.timezone.utc).date(); day = datetime.date.fromisoformat
halves = {n: grid(d) for n, d in stored.items() if n not in ("index", "days")}
weekly = sorted(day(d) for dates, _ in halves.values() for d in dates) or [FIRST + datetime.timedelta(days=7 * i) for i in range((today - FIRST).days // 7 + 1)]
daily = [day(d) for d in grid(stored["days"])[0]] if "days" in stored else []
daily = sorted(set(daily) | {today - datetime.timedelta(days=i) for i in range(DAILY)})[-DAILY:]
wanted = sorted(set(weekly) | set(daily))
began = time.time()
have = {}
for n, day in enumerate(wanted, 1):
    have[day] = day_prices(day) is not None
    if n % 20 == 0: print(f"{n} of {len(wanted)} days, {time.time() - began:.0f} s")
print(f"{sum(have.values())} of {len(wanted)} days have prices; missing: {', '.join(str(d) for d, ok in have.items() if not ok) or 'none'}")
if args.fetch_only: sys.exit()

# --- Which TCGplayer product each printing is ---
ids, file = {}, KEEP / "products.json"
if file.exists(): ids = json.loads(file.read_text())
ask = [i for i in dict.fromkeys(k.split("|")[0] for k in keys) if i not in ids]
for i in range(0, len(ask), 75):
    time.sleep(0.55)
    body = json.dumps({"identifiers": [{"id": x} for x in ask[i:i + 75]]}).encode()
    r = json.load(urllib.request.urlopen(urllib.request.Request("https://api.scryfall.com/cards/collection", body, {**AGENT, "Content-Type": "application/json"}), timeout=60))
    for c in r["data"]: p = c.get("prices", {}); ids[c["id"]] = [c.get("tcgplayer_id"), c.get("tcgplayer_etched_id"), p.get("usd"), p.get("usd_foil"), p.get("usd_etched")]
    if i // 75 % 10 == 9: file.write_text(json.dumps(ids)); print(f"{i + 75} of {len(ask)} printings looked up")
file.write_text(json.dumps(ids))

# --- The grids ---
def pack_price(v): return np.where(v <= 0, 0, np.where(v < 400, np.maximum(1, np.round(v * 100)), np.minimum(65535, 40000 + np.round(v - 400)))).astype(np.uint16)
product = np.array([ids.get(k.split("|")[0], [None] * 5)[0] or -1 for k in keys]); etched = np.array([ids.get(k.split("|")[0], [None] * 5)[1] or -1 for k in keys]); finish = np.array([FINISH.index(k.split("|")[1]) for k in keys])
def first(*columns):
    out = columns[0].copy()
    for c in columns[1:]: out = np.where(out > 0, out, c)
    return out
def column(date):
    """A day's price for every card, choosing as the site does: the finish itself, or whatever there is"""
    got = day_prices(date)
    if got is None: return None
    pid, foil, usd = got; top = max(int(pid.max()), int(product.max()), int(etched.max())) + 2
    n, f = np.zeros(top), np.zeros(top); n[pid[~foil]] = usd[~foil]; f[pid[foil]] = usd[foil]
    normal, foiled, etch = n[product], f[product], first(f[etched], n[etched])
    normal[product < 0] = foiled[product < 0] = 0; etch[etched < 0] = 0
    return pack_price(np.select([finish == 0, finish == 1], [first(normal, foiled, etch), first(foiled, etch, normal)], first(etch, foiled, normal)))
kept = {}
for dates, g in [*halves.values(), *([grid(stored["days"])] if "days" in stored else [])]:
    for i, d in enumerate(dates): kept[d] = np.concatenate([g[:, i], np.zeros(len(keys) - len(g), np.uint16)])
def final(date):
    old, new = kept.get(str(date)), column(date)
    if old is None or new is None: return old if new is None else new
    # A day the site recorded stays; only cards that had nothing then are filled in
    return np.where(old > 0, old, new) if str(date) in totals else np.where(new > 0, new, old)
columns = {d: c for d in wanted if (c := final(d)) is not None}
write = {}
def document(name, dates):
    dates = [d for d in dates if d in columns]
    if dates: write[name] = {"dates": {"stringValue": ",".join(map(str, dates))}, "prices": {"bytesValue": base64.b64encode(packed(np.stack([columns[d] for d in dates], axis=1))).decode()}}
for half in sorted({(d.year, 1 if d.month <= 6 else 2) for d in weekly}): document(f"{half[0]}-{half[1]}", [d for d in weekly if (d.year, 1 if d.month <= 6 else 2) == half])
document("days", daily)
raw = b"".join(bytes.fromhex(k.split("|")[0].replace("-", "")) + bytes([FINISH.index(k.split("|")[1])]) for k in keys)
write["index"] = {"keys": {"bytesValue": base64.b64encode(raw).decode()}, "weekly": {"stringValue": str(max(d for d in weekly if d in columns))}, "totals": {"stringValue": json.dumps(totals)}}

# --- Does it add up? The last day against Scryfall's prices now ---
row = {k: i for i, k in enumerate(keys)}; dollars = lambda c: np.where(c < 40000, c / 100, c - 40000.0 + 400)
copies = np.zeros(len(keys))
for x in binders:
    if x["kind"] != "list":
        for c in x["cards"]: copies[row[f"{c['id']}|{c.get('f') or ''}"]] += 0 if c.get("proxy") else c["q"]
num = lambda v: float(v) if v else 0.0
def now(k):
    p = [num(v) for v in (ids.get(k.split("|")[0]) or [0] * 5)[2:]]; f = k.split("|")[1]
    return (p[0] or p[1] or p[2]) if not f else (p[1] or p[2] or p[0]) if f == "foil" else (p[2] or p[1] or p[0])
scry = np.array([now(k) for k in keys]); last = max(columns); lastly = dollars(columns[last]).astype(float)
print(f"No TCGplayer product: {(product < 0).sum()}. No price on {last}: {(lastly == 0).sum()}, on Scryfall: {(scry == 0).sum()}")
print(f"Worth on {last}: ${(lastly * copies).sum():,.0f} here, ${(scry * copies).sum():,.0f} at Scryfall's prices")
gap = np.abs(lastly - scry) * copies
for i in np.argsort(-gap)[:8]: print(f"  {keys[i]}: {lastly[i]:.2f} here, {scry[i]:.2f} on Scryfall, {copies[i]:.0f} copies")
sizes = {n: sum(len(v.get("bytesValue", "")) * 3 // 4 for v in d.values()) for n, d in write.items()}
print("Kilobytes: " + ", ".join(f"{n} {s // 1000}" for n, s in sizes.items()) + f"; {sum(sizes.values()) // 1000} in all")
if max(sizes.values()) > 1_000_000: sys.exit("Too big for one document.")
if args.dry_run: sys.exit("Nothing was saved.")
base = f"{ROOT}{AT}"
result = firestore(":commit", {"writes": [{"update": {"name": f"{base}/{n}", "fields": f}, **({"currentDocument": {"updateTime": stored[n]["updateTime"]}} if n in stored else {"currentDocument": {"exists": False}})} for n, f in write.items()]
    + [{"update": {"name": f"{ROOT}/priceOwners/{owners[0]}", "fields": {"since": {"timestampValue": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")}}}}]})
print(f"Saved {len(result['writeResults']) - 1} documents.")
