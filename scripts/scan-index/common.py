"""Shared by the scanner index scripts: the card list, card pictures, and how a card is described.
`raw` must give the same numbers as `features` in src/lib/scan/vision.ts (npm run test:scan checks)."""
import gzip, json, threading, time, urllib.request
import cv2
import numpy as np

HEAD = {"User-Agent": "CardBrowser/1.0", "Accept": "*/*"}
RARITY = {"common": "C", "uncommon": "U", "rare": "R", "mythic": "M", "special": "S", "bonus": "B"}
FEATURES = 840


def fetch(url):
    for k in range(4):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=HEAD), timeout=60).read()
        except Exception:
            if k == 3:
                raise
            time.sleep(2 * (k + 1))


def printings():
    """Every paper printing with a picture, newest set first."""
    bulk = json.loads(fetch("https://api.scryfall.com/bulk-data"))["data"]
    url = next(b for b in bulk if b["type"] == "default_cards")["jsonl_download_uri"]
    out = []
    for line in gzip.decompress(fetch(url)).splitlines():
        line = line.strip().rstrip(b",")
        if len(line) < 3:
            continue
        c = json.loads(line)
        if "paper" not in c["games"] or c["digital"] or c["image_status"] in ("missing", "placeholder"):
            continue
        if c["set_type"] == "memorabilia" or c["layout"] == "art_series" or c.get("oversized"):
            continue
        art = c.get("illustration_id") or (c.get("card_faces") or [{}])[0].get("illustration_id") or c["id"]
        out.append({k: c[k] for k in ("id", "name", "set", "set_name", "collector_number", "rarity", "finishes", "released_at")} | {"art": art})
    out.sort(key=lambda c: (c["released_at"], c["set"]), reverse=True)
    return out


_lock, _next = threading.Lock(), [0.0]


def thumb(card_id):
    """A printing's picture as a 40x56 RGB thumbnail, or None. At most 30 a second."""
    with _lock:
        at = max(time.time(), _next[0])
        _next[0] = at + 1 / 30
    time.sleep(max(0, at - time.time()))
    try:
        b = fetch(f"https://cards.scryfall.io/small/front/{card_id[0]}/{card_id[1]}/{card_id}.jpg")
        return cv2.resize(cv2.imdecode(np.frombuffer(b, np.uint8), 1), (40, 56), interpolation=cv2.INTER_AREA)[:, :, ::-1]
    except Exception:
        return None


def raw(x):
    """Thumbnails (n,56,40,3) -> (n,840): brightness evened out block by block, and color without its cast."""
    x = np.asarray(x).astype(np.float32)
    y = x @ np.float32([.299, .587, .114])
    out = []
    for ch, (w, h) in ((y, (20, 28)), (x[..., 0] - y, (10, 14)), (x[..., 2] - y, (10, 14))):
        s = np.stack([cv2.resize(i, (w, h), interpolation=cv2.INTER_AREA) for i in ch])
        if w == 20:
            d = s - np.stack([cv2.blur(i, (9, 9)) for i in s])
            s = d / np.sqrt(np.stack([cv2.blur(i * i, (9, 9)) for i in d]) + 30)
        else:
            s = s - s.mean((1, 2), keepdims=True)
            s = s / (np.sqrt((s * s).mean((1, 2), keepdims=True)) + 6) * .6
        out.append(s.reshape(len(x), -1))
    return np.concatenate(out, 1)


SCALE = 127 * 2.2


def vectors(thumbs, mean, project):
    e = (raw(thumbs) - mean) @ project
    return np.clip(np.round(e / np.linalg.norm(e, axis=1, keepdims=True) * SCALE), -127, 127).astype(np.int8)


def id_bytes(cards):
    return b"".join(bytes.fromhex(c["id"].replace("-", "")) for c in cards)


def columns(cards, info):
    """Add printings to index.json's columns."""
    names, sets = {n: i for i, n in enumerate(info["names"])}, {s[0]: i for i, s in enumerate(info["sets"])}
    arts = info["_arts"]
    for c in cards:
        if c["set"] not in sets:
            sets[c["set"]] = len(sets)
            info["sets"].append([c["set"], c["set_name"], c["released_at"]])
        info["name"].append(names.setdefault(c["name"], len(names)))
        info["set"].append(sets[c["set"]])
        info["number"].append(c["collector_number"])
        info["rarity"] += RARITY[c["rarity"]]
        info["finishes"] += str(("nonfoil" in c["finishes"]) + 2 * ("foil" in c["finishes"]) + 4 * ("etched" in c["finishes"]))
        info["art"].append(arts.setdefault(c["art"], len(arts)))
    info["names"] = list(names)
    info["count"] += len(cards)
