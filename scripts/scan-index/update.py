"""Adds printings released since the scanner's index was built (daily, .github/workflows/scanner-index.yml).

The big file from build.py stays as it is. Everything newer goes in one small extra file, written
again each time. What the set filter knows about sets is brought up to date too. Run: python scripts/scan-index/update.py   (needs numpy and opencv-python-headless)
"""
import datetime, hashlib, json, os, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from common import FEATURES, columns, id_bytes, printings, set_info, thumb, vectors

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "scan")
info = json.load(open(f"{OUT}/index.json", encoding="utf8"))
D, base = info["dims"], info["files"][0]
raw = open(f"{OUT}/{base['file']}", "rb").read()
at = FEATURES * 4 * (1 + D)
mean, project = np.frombuffer(raw, "<f4", FEATURES), np.frombuffer(raw, "<f4", FEATURES * D, FEATURES * 4).reshape(FEATURES, D)

known, old_extra = {}, {}
blobs = [(raw[at:at + base["count"] * D], raw[at + base["count"] * D:], base["count"])]
for f in info["files"][1:]:
    b = open(f"{OUT}/{f['file']}", "rb").read()
    blobs.append((b[:f["count"] * D], b[f["count"] * D:], f["count"]))
for k, (q, ids, n) in enumerate(blobs):
    for i in range(n):
        known[ids[i * 16:i * 16 + 16].hex()] = (k, i)

cards = printings()
if len(cards) < 90_000:
    sys.exit(f"Only {len(cards)} printings from Scryfall: that can't be right")
key = lambda c: c["id"].replace("-", "")
fresh = [c for c in cards if key(c) not in known]
if not fresh:
    was = json.dumps([info["sets"], info.get("boxes")])
    set_info(cards, info)
    if json.dumps([info["sets"], info["boxes"]]) != was:
        json.dump(info, open(f"{OUT}/index.json", "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
        print("Set details changed")
    print("No new printings")
    sys.exit()
with ThreadPoolExecutor(8) as ex:
    pictures = list(ex.map(lambda c: thumb(c["id"]), fresh))
fresh, pictures = zip(*[(c, p) for c, p in zip(fresh, pictures) if p is not None])
new = vectors(np.stack(pictures), mean, project)

# The extra file again: what it had, then what's new
b = b"".join(q for q, _, _ in blobs[1:]) + new.tobytes() + b"".join(ids for _, ids, _ in blobs[1:]) + id_bytes(fresh)
count = sum(n for _, _, n in blobs[1:]) + len(fresh)
# Pictures shared with older printings: number them as index.json does
info["_arts"] = {}
by_id, row = {key(c): c["art"] for c in cards}, 0
for _, ids, n in blobs:
    for i in range(n):
        a = by_id.get(ids[i * 16:i * 16 + 16].hex())
        if a:
            info["_arts"][a] = info["art"][row]
        row += 1
top = max(info["art"]) + 1
arts, info["_arts"] = info["_arts"], {}
for c in fresh:
    if c["art"] not in arts:
        arts[c["art"]] = top
        top += 1


class Numbers(dict):
    def setdefault(self, k, _):
        return arts[k]


info["_arts"] = Numbers()
columns(fresh, info)
del info["_arts"]
set_info(cards, info)
name = f"extra-{hashlib.sha256(b).hexdigest()[:10]}.bin"
for f in info["files"][1:]:
    os.remove(f"{OUT}/{f['file']}")
info["files"] = [base, {"file": name, "count": count}]
info["built"] = datetime.date.today().isoformat()
open(f"{OUT}/{name}", "wb").write(b)
json.dump(info, open(f"{OUT}/index.json", "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
print(f"Added {len(fresh)} printings; {info['count']} in all")
