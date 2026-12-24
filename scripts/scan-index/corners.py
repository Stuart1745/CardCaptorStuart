"""Trains the scanner's corner fixer: python scripts/scan-index/corners.py WORKDIR   (after build.py; about 3 minutes)

A tiny network that looks at a badly cropped card and says how far off each corner is. It learns
from build.py's pictures laid on made-up tables, with sleeves, tilt, blur, shade and glare, and is
written to public/scan. The scanner then needs one or two looks instead of a hundred small nudges.
"""
import glob, hashlib, json, os, sys, time
from multiprocessing import Pool
import cv2
import numpy as np
from common import raw

W, H, PAD = 40, 56, 16
CORNERS, UNIT = np.float32([[0, 0], [W, 0], [W, H], [0, H]]), np.float32([[0, 0], [1, 0], [1, 1], [0, 1]])
SIZES, ROUNDS, BATCH, HELD = [840, 160, 80, 8], 12, 256, 6000
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "scan")


def table(rng, others):
    w, h = W + 2 * PAD, H + 2 * PAD
    kind, bg = rng.integers(4), np.ones((h, w, 3), np.float32) * rng.uniform(0, .95, 3)
    if kind == 1:  # a printed playmat
        bg = cv2.resize(others[rng.integers(len(others))], (w * 2, h * 2))[:h, :w].astype(np.float32) / 255
    if kind == 2:  # wood
        bg = bg * (1 + .25 * cv2.resize(rng.normal(0, 1, (h // 2, 3)).astype(np.float32), (w, h)))[..., None]
    if rng.random() < .35:  # a sleeve
        e = rng.uniform(.6, 1.8)
        bg[int(PAD - e):int(PAD + H + e + 1), int(PAD - e):int(PAD + W + e + 1)] = rng.uniform(0, .95, 3)
    return bg


def samples(job):
    """Features of badly cropped cards, and where the true corners are as seen from each crop."""
    work, seed, n = job
    cv2.setNumThreads(1)
    rng, T = np.random.default_rng(seed), np.load(f"{work}/thumbs.npy", mmap_mode="r")
    X, Y = np.empty((n, H, W, 3), np.uint8), np.empty((n, 8), np.float32)
    others = T[np.sort(rng.choice(len(T), 64, False))]
    mask = np.ones((H, W, 1), np.float32)
    mask[[0, 0, -1, -1], [0, -1, 0, -1]] = .2
    yy, xx = np.mgrid[0:H, 0:W]
    for k, i in enumerate(np.sort(rng.integers(0, len(T), n))):
        big = table(rng, others)
        big[PAD:PAD + H, PAD:PAD + W] = T[i].astype(np.float32) / 255 * mask + big[PAD:PAD + H, PAD:PAD + W] * (1 - mask)
        z = rng.choice([.35, 1.0], p=[.4, .6])  # near misses and bad ones
        size, turn = 1 + rng.normal(0, .055 * z) + rng.normal(0, .02 * z, 2), rng.normal(0, .05 * z)
        c, s = np.cos(turn), np.sin(turn)
        q = ((CORNERS - [W / 2, H / 2]) * size) @ np.float32([[c, s], [-s, c]]) + [W / 2, H / 2]
        q = q + rng.normal(0, .04 * z, 2) * W + rng.normal(0, .012 * z, (4, 2)) * W
        M = cv2.getPerspectiveTransform((q + PAD).astype(np.float32), CORNERS)
        o = cv2.warpPerspective(big, M, (W, H), borderMode=cv2.BORDER_REPLICATE)
        Y[k] = (cv2.perspectiveTransform((CORNERS + PAD)[None], M)[0] / [W, H] - UNIT).ravel()
        b = rng.uniform(0, .9)
        if b > .2:
            o = cv2.GaussianBlur(o, (0, 0), b)
        a = rng.uniform(0, 6.28)
        o = o * (rng.uniform(.45, 1.2) * (1 + rng.uniform(0, .5) * ((xx / W - .5) * np.cos(a) + (yy / H - .5) * np.sin(a))))[..., None] * (1 + rng.normal(0, .08, 3))
        if rng.random() < .4:
            cx, cy, r = rng.uniform(0, W), rng.uniform(0, H), rng.uniform(3, 11)
            o = o + (rng.uniform(.2, .9) * np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / (2 * r * r)))[..., None]
        X[k] = (np.clip(o + rng.normal(0, .018, o.shape), 0, 1) * 255).astype(np.uint8)
    return raw(X).astype(np.float16), Y


def forward(P, x):
    a = [x]
    for l in range(3):
        z = a[-1] @ P[2 * l] + P[2 * l + 1]
        a.append(np.maximum(z, 0) if l < 2 else z)
    return a


def train(X, Y, rng):
    mean = X[:40_000].astype(np.float32).mean(0)
    P = []
    for a, b in zip(SIZES, SIZES[1:]):
        P += [rng.normal(0, np.sqrt(2 / a), (a, b)).astype(np.float32), np.zeros(b, np.float32)]
    P[4] *= .1
    m1, m2, step, total = [np.zeros_like(p) for p in P], [np.zeros_like(p) for p in P], 0, ROUNDS * (len(X) // BATCH)
    for _ in range(ROUNDS):
        for b in np.array_split(rng.permutation(len(X)), len(X) // BATCH):
            b = np.sort(b)
            a = forward(P, X[b].astype(np.float32) - mean)
            g, G = np.clip(a[3] - Y[b], -1, 1) / len(b), [None] * 6
            for l in (2, 1, 0):
                G[2 * l], G[2 * l + 1] = a[l].T @ g, g.sum(0)
                if l:
                    g = (g @ P[2 * l].T) * (a[l] > 0)
            step += 1
            rate = .75e-3 * (1 + np.cos(np.pi * min(1, step / total)))
            for i in range(6):
                m1[i], m2[i] = .9 * m1[i] + .1 * G[i], .999 * m2[i] + .001 * G[i] ** 2
                move = m1[i] / (1 - .9 ** step) / (np.sqrt(m2[i] / (1 - .999 ** step)) + 1e-7)
                P[i] -= (rate * (move + (1e-4 * P[i] if i % 2 == 0 else 0))).astype(np.float32)
    return mean, P


if __name__ == "__main__":
    t = time.time()
    with Pool(4) as pool:
        got = pool.map(samples, [(sys.argv[1], s, 3000) for s in range(28)])
    X, Y = np.concatenate([g[0] for g in got]), np.concatenate([g[1] for g in got]) * 20
    del got
    mean, P = train(X[HELD:], Y[HELD:], np.random.default_rng(0))
    before, after = np.abs(Y[:HELD]).max(1) / 20, np.abs(forward(P, X[:HELD].astype(np.float32) - mean)[3] - Y[:HELD]).max(1) / 20
    print(f"worst corner off by {np.median(before):.1%} before, {np.median(after):.1%} after one fix ({time.time() - t:.0f} s)")
    b = np.concatenate([np.float32(SIZES), mean] + [p.ravel() for p in P]).astype("<f4").tobytes()
    name, info = f"corners-{hashlib.sha256(b).hexdigest()[:10]}.bin", json.load(open(f"{OUT}/index.json", encoding="utf8"))
    for p in glob.glob(f"{OUT}/corners-*.bin"):
        os.remove(p)
    open(f"{OUT}/{name}", "wb").write(b)
    json.dump(info | {"corners": name}, open(f"{OUT}/index.json", "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print(name, len(b), "bytes")
