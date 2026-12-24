"""Builds the card scanner's index from nothing: python scripts/scan-index/build.py WORKDIR

Downloads a small picture of every paper printing (about 104,000; 1.7 GB, an hour, kept as
thumbnails in WORKDIR so it can be stopped and run again), learns which differences between cards
survive a phone photo, and writes public/scan. Only needed when the way cards are described
changes: new sets are added weekly by update.py. Run corners.py after it the first time. Needs numpy and opencv-python-headless.
"""
import datetime, glob, hashlib, json, os, sys, time
from concurrent.futures import ThreadPoolExecutor
import cv2
import numpy as np
from common import FEATURES, SCALE, columns, id_bytes, printings, raw, set_info, thumb, vectors

DIMS, W, H = 80, 40, 56
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "scan")
CORNERS = np.float32([[0, 0], [W, 0], [W, H], [0, H]])


def photo(img, rng, hard=1.0):
    """A flat thumbnail as a straightened phone photo shows it: corners a little off, blur, uneven light, glare, noise."""
    im, pad = img.astype(np.float32) / 255, 8
    big = cv2.copyMakeBorder(im, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=tuple(float(x) for x in rng.uniform(.05, .8, 3)))
    j = rng.normal(0, .013 * hard, (4, 2)) * W + rng.normal(0, .006 * hard, 2) * W
    im = cv2.warpPerspective(big, cv2.getPerspectiveTransform((CORNERS + j + pad).astype(np.float32), CORNERS), (W, H))
    s = rng.uniform(0, .9 * hard)
    if s > .2:
        im = cv2.GaussianBlur(im, (0, 0), s)
    if rng.random() < .3 * hard:
        k, a = np.zeros((5, 5), np.float32), rng.uniform(0, np.pi)
        for t in np.linspace(-1.6, 1.6, 9):
            k[int(round(2 + t * np.sin(a))), int(round(2 + t * np.cos(a)))] += 1
        im = cv2.filter2D(im, -1, k / k.sum())
    yy, xx = np.mgrid[0:H, 0:W]
    xx, yy, a = xx / W - .5, yy / H - .5, rng.uniform(0, 2 * np.pi)
    im = np.clip(im, 0, 1) ** rng.uniform(1 - .3 * hard, 1 + .4 * hard)
    im = im * (1 + rng.uniform(0, .5 * hard) * (xx * np.cos(a) + yy * np.sin(a)))[..., None]
    im = im * rng.uniform(1 - .45 * hard, 1 + .25 * hard) * (1 + rng.normal(0, .09 * hard, 3))
    if rng.random() < .45 * hard:
        (cx, cy), r, e = rng.uniform(-.5, .5, 2), rng.uniform(.08, .3), rng.uniform(.5, 2)
        im = im + (rng.uniform(.2, .9) * np.exp(-(((xx - cx) * e) ** 2 + ((yy - cy) / e) ** 2) / (2 * r * r)))[..., None]
    h = rng.uniform(0, .15 * hard)
    im = im * (1 - h) + h + rng.normal(0, .02 * hard, im.shape)
    return (np.clip(im, 0, 1) * 255).astype(np.uint8)


def pictures(cards, work):
    n = len(cards)
    T, have = np.zeros((n, H, W, 3), np.uint8), np.zeros(n, bool)
    if os.path.exists(f"{work}/ids.json"):
        old, t = {i: k for k, i in enumerate(json.load(open(f"{work}/ids.json")))}, np.load(f"{work}/thumbs.npy", mmap_mode="r")
        for i, c in enumerate(cards):
            if c["id"] in old:
                T[i], have[i] = t[old[c["id"]]], True
        del t
    def one(i):
        t = thumb(cards[i]["id"])
        if t is not None:
            T[i], have[i] = t, True
    todo = np.flatnonzero(~have)
    with ThreadPoolExecutor(12) as ex:
        for a in range(0, len(todo), 10_000):
            list(ex.map(one, todo[a:a + 10_000]))
            np.save(f"{work}/thumbs.npy", T[have])
            json.dump([c["id"] for i, c in enumerate(cards) if have[i]], open(f"{work}/ids.json", "w"))
            print(time.strftime("%H:%M"), have.sum(), "of", n, flush=True)
    keep = np.flatnonzero(have)
    for k, i in enumerate(keep):  # in place: a second copy is 700 MB
        if k != i:
            T[k] = T[i]
    return [cards[i] for i in keep], T[:len(keep)]


def learn(T, rng):
    """The mix of numbers that differs most between cards compared with how much a photo changes it."""
    F = lambda i: raw(T[i])
    n, sample = len(T), rng.permutation(len(T))
    mean = sum(F(slice(a, a + 4000)).sum(0, dtype=np.float64) for a in range(0, n, 4000)) / n
    spread = np.zeros((FEATURES, FEATURES))
    for a in range(0, n, 4000):
        x = F(slice(a, a + 4000)) - mean
        spread += x.T @ x / n
    change, m = np.zeros((FEATURES, FEATURES)), 0
    for a in range(0, 10_000, 1000):
        b = np.sort(sample[a:a + 1000])
        flat = F(b)
        for _ in range(4):
            d = raw(np.stack([photo(i, rng) for i in T[b]])) - flat
            change += d.T @ d
            m += len(d)
    change = change / m + np.eye(FEATURES) * 2e-3
    inv = np.linalg.inv(np.linalg.cholesky(change))
    w, V = np.linalg.eigh(inv @ spread @ inv.T)
    w = w[::-1][:DIMS]
    P = inv.T @ V[:, ::-1][:, :DIMS] * np.sqrt(np.maximum(1 - 1 / np.maximum(w, 1.0001), .05))
    return mean.astype("<f4"), P.astype("<f4"), sample[10_000:11_000]


if __name__ == "__main__":
    work, rng = sys.argv[1], np.random.default_rng(1)
    cv2.setNumThreads(2)
    cards, T = pictures(printings(), work)
    mean, P, test = learn(T, rng)
    Q = np.concatenate([vectors(T[a:a + 4000], mean, P) for a in range(0, len(T), 4000)])
    names = np.array([c["name"] for c in cards])
    sets = np.array([c["set"] for c in cards])
    for hard in (1.0, 1.5):  # cards the learning never saw
        e = (raw(np.stack([photo(T[i], rng, hard) for i in test])) - mean) @ P
        top, inset = [], []
        for a in range(0, len(test), 50):
            S = sum((e[a:a + 50, d:d + 10] @ Q[:, d:d + 10].T.astype(np.float32)) for d in range(0, DIMS, 10))
            top += list(S.argmax(1))
            inset += [(m := np.flatnonzero(sets == sets[i]))[S[k, m].argmax()] for k, i in enumerate(test[a:a + 50])]
        top = np.array(top)
        print(f"photos x{hard}: right card {np.mean(names[top] == names[test]):.2%}, exact printing {np.mean(top == test):.2%}; "
              f"limited to its set: {np.mean(names[inset] == names[test]):.2%}, {np.mean(np.array(inset) == test):.2%}")
    b = mean.tobytes() + P.tobytes() + Q.tobytes() + id_bytes(cards)
    name = f"cards-{hashlib.sha256(b).hexdigest()[:10]}.bin"
    old = json.load(open(f"{OUT}/index.json", encoding="utf8")) if os.path.exists(f"{OUT}/index.json") else {}
    info = dict(corners=old.get("corners", ""), built=datetime.date.today().isoformat(), files=[dict(file=name, count=len(cards))], dims=DIMS, scale=SCALE, count=0,
                names=[], sets=[], name=[], set=[], number=[], rarity="", finishes="", art=[], _arts={})
    columns(cards, info)
    del info["_arts"]
    set_info(cards, info)
    os.makedirs(OUT, exist_ok=True)
    for p in glob.glob(f"{OUT}/cards-*.bin") + glob.glob(f"{OUT}/extra-*.bin"):
        os.remove(p)
    open(f"{OUT}/{name}", "wb").write(b)
    json.dump(info, open(f"{OUT}/index.json", "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print(name, f"{len(b) / 1e6:.1f} MB,", len(cards), "printings")
