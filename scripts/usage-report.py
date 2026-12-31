"""What the owner's usage log says: how the scanner and the site did, and where to improve them.

  python scripts/usage-report.py [--days 14] [--photos DIR] [--events FILE] [--from FILE]

Reads users/{uid}/usage with your own Google Cloud sign-in (gcloud); the access token stays in memory.
--photos also saves the pictures the scanner kept, named after the card they were saved as, outside
the repo (it is public). --events writes the raw events to a file, and --from reads them back.
"""
import argparse, base64, collections, datetime, json, pathlib, re, statistics, subprocess, sys, urllib.parse, urllib.request

ROOT = "https://firestore.googleapis.com/v1/projects/cardcaptorstuart/databases/(default)/documents"
REPO = pathlib.Path(__file__).resolve().parent.parent
args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
args.add_argument("--days", type=float, default=14)
args.add_argument("--photos"); args.add_argument("--events"); args.add_argument("--from", dest="source")
args = args.parse_args()
sys.stdout.reconfigure(encoding="utf-8")
for p in (args.photos, args.events):
    if p and REPO in [pathlib.Path(p).resolve(), *pathlib.Path(p).resolve().parents]: sys.exit("Choose a place outside the repo: it is public.")
TOKEN = None

def call(path, body=None, **query):
    global TOKEN
    TOKEN = TOKEN or subprocess.run("gcloud auth print-access-token", shell=True, capture_output=True, text=True, check=True).stdout.strip()
    request = urllib.request.Request(f"{ROOT}{path}?{urllib.parse.urlencode(query)}", json.dumps(body).encode() if body else None, {"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(request, timeout=60))

def recent(user, name, size=100):
    """Documents of users/{user}/{name} from `since` on, oldest first, by their `at`"""
    after = since.isoformat()[:19]
    while True:
        rows = [r["document"] for r in call(f"/users/{user}:runQuery", {"structuredQuery": {
            "from": [{"collectionId": name}], "limit": size, "orderBy": [{"field": {"fieldPath": "at"}}],
            "where": {"fieldFilter": {"field": {"fieldPath": "at"}, "op": "GREATER_THAN", "value": {"stringValue": after}}}}}) if "document" in r]
        yield from rows
        if len(rows) < size: return
        after = rows[-1]["fields"]["at"]["stringValue"]

since = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=args.days)
events, users = [], []
if args.source: batches = json.loads(pathlib.Path(args.source).read_text(encoding="utf8"))
else:
    users = [d["name"].rsplit("/", 1)[1] for d in call("/users", showMissing="true", pageSize=100, **{"mask.fieldPaths": "x"}).get("documents", [])]
    batches = []
    for u in users:
        for d in recent(u, "usage"):
            f = d["fields"]; batches.append({"session": f["session"]["stringValue"], "events": f["events"]["stringValue"]})
if args.events: pathlib.Path(args.events).write_text(json.dumps(batches), encoding="utf8")
for b in batches: events += [{**e, "session": b["session"]} for e in json.loads(b["events"])]
events.sort(key=lambda e: e["t"])
if not events: sys.exit("Nothing in the usage log for that time.")

def of(what): return [e for e in events if e["what"] == what]
def pct(a, b): return f"{a} of {b} ({100 * a / b:.0f}%)" if b else "none"
def mid(v): return statistics.median(v) if v else 0
def high(v): return sorted(v)[min(len(v) - 1, int(len(v) * 0.9))] if v else 0
def central(ms):
    # Central time: daylight time from the second Sunday in March to the first in November, 2 AM
    u = datetime.datetime.fromtimestamp(ms / 1000, datetime.timezone.utc)
    sunday = lambda m, n: (lambda d: d + datetime.timedelta(days=(6 - d.weekday()) % 7 + 7 * (n - 1)))(datetime.datetime(u.year, m, 1, tzinfo=datetime.timezone.utc))
    dst = sunday(3, 2) + datetime.timedelta(hours=8) <= u < sunday(11, 1) + datetime.timedelta(hours=7)
    return f"{u - datetime.timedelta(hours=5 if dst else 6):%b %d %I:%M %p} {'CDT' if dst else 'CST'} ({u:%H:%M} UTC)"
def title(s): print(f"\n{s}\n{'-' * len(s)}")
def most(counter, n=12):
    for k, v in counter.most_common(n): print(f"  {v:>5}  {k}")

title("Visits")
by = collections.defaultdict(list)
for e in events: by[e["session"]].append(e)
print(f"{len(by)} visits, {central(events[0]['t'])} to {central(events[-1]['t'])}")
for a, n in collections.Counter((re.search(r"\(([^)]*)\)", e.get("agent", "")) or ["", e.get("agent", "?")])[1] + (" as an app" if e.get("app") else "") + f", {e.get('width')}x{e.get('height')}, {e.get('cores')} cores, {e.get('memory')} GB" for e in of("open")).most_common(): print(f"  {n}x {a}")
spent, seen = collections.Counter(), collections.Counter(e["on"] for e in of("page"))
for list_ in by.values():
    page, last = None, None
    for e in list_:
        # Gaps over 5 minutes are time away
        if page and last and e["t"] - last < 300_000: spent[page] += e["t"] - last
        last = None if e["what"] == "away" else e["t"]
        page = e.get("on", page) if e["what"] in ("page", "back") else page
print("Minutes on each page (times opened):")
for p, ms in spent.most_common(12): print(f"  {ms / 60000:>6.1f}  {p} ({seen[p]})")

cards = {e["key"]: e for e in of("scan card")}
if of("scan start") or cards:
    title("Scanner: speed")
    for e in of("scan index"): print(f"Index ready in {e['ms'] / 1000:.1f} s, {e['downloaded'] / 1e6:.1f} MB downloaded")
    for k, n in collections.Counter(f"{e.get('width')}x{e.get('height')} at {e.get('rate')} a second, flashlight {'yes' if e.get('torch') else 'no'}, focus {e.get('focus')}" for e in of("scan start")).items(): print(f"Camera: {k} ({n}x), opened in {mid([e['ms'] for e in of('scan start')]) / 1000:.1f} s")
    s = of("scan stats"); frames = sum(e["frames"] for e in s)
    if frames:
        print(f"{frames} frames in about {len(s) * 5 / 60:.1f} minutes: {frames / len(s) / 5:.0f} a second, {mid([e['ms'] for e in s]):.0f} ms each (slowest {max(e['slowest'] for e in s)} ms)")
        print("Frames that were: " + ", ".join(f"{label} {100 * sum(e[k] for e in s) / frames:.0f}%" for k, label in [("read", "read"), ("weak", "a poor match (or no card in view)"), ("unclear", "a toss-up between two cards"), ("nothing", "no card")]))
        first, last = s[:max(1, len(s) // 4)], s[-max(1, len(s) // 4):]
        print(f"First quarter {mid([e['ms'] for e in first]):.0f} ms a frame, last quarter {mid([e['ms'] for e in last]):.0f} ms (a rise means the phone got hot)")
        print("Light, glare, detail (medians): when mostly read " + " / ".join(f"{mid([e[k] for e in s if e['read'] * 2 > e['frames']]):.3g}" for k in ("light", "glare", "detail")) + ", otherwise " + " / ".join(f"{mid([e[k] for e in s if e['read'] * 2 <= e['frames']]):.3g}" for k in ("light", "glare", "detail")))
    c = list(cards.values())
    if c:
        print(f"{len(c)} cards read. From first good look to added: {mid([e['ms'] for e in c]):.0f} ms, slowest tenth over {high([e['ms'] for e in c]):.0f} ms")
        gaps = [e["gap"] / 1000 for e in c if e["gap"]]
        print(f"From one card leaving to the next being added: {mid(gaps):.1f} s, slowest tenth over {high(gaps):.1f} s")

    title("Scanner: accuracy")
    saved = {x["key"]: {**x, "t": e["t"]} for e in of("scan save") for x in e["cards"]}
    fixes, removed = of("scan fix"), of("scan remove")
    known = {k: v for k, v in saved.items() if k in cards}
    wrong = [e for e in fixes if e["name"] != e["was"]]; other = [e for e in fixes if e["name"] == e["was"] and e["from"] != e["to"]]
    printing = {}
    for e in of("scan printing"): printing[e["key"]] = e
    first_ok = [k for k, v in known.items() if cards[k]["name"] == v["name"]]
    final = lambda k: printing.get(k, cards[k])["id"]
    exact = [k for k, v in known.items() if final(k) == v["id"]]
    print("Counts a card as right when you saved it unchanged, so a mistake you didn't notice isn't in here.")
    print(f"Saved {len(saved)} scans ({sum(v['q'] for v in saved.values())} cards). Right card: {pct(len(first_ok), len(known))}. Right printing: {pct(len(exact), len(known))}")
    flagged = [k for k, v in known.items() if v["unsure"] or any(f["key"] == k for f in fixes)]
    print(f"Wrong printings that were not flagged: {len([k for k in known if k not in exact and k in printing and printing[k]['chance'] >= 0.9])}. Saved while still marked 'check the printing': {len([v for v in known.values() if v['unsure']])}")
    for e in wrong: print(f"  Wrong card: read {e['was']}, was {e['name']} (score {cards.get(e['key'], {}).get('score')}, next {cards.get(e['key'], {}).get('next')})")
    for e in other: print(f"  Wrong printing: {e['name']}, {e['from'][:8]} to {e['to'][:8]} by {e['how']} (chance {printing.get(e['key'], {}).get('chance')}, {cards.get(e['key'], {}).get('options')} options)")
    for e in removed: print(f"  Deleted: {e['name']} (score {cards.get(e['key'], {}).get('score')}, {(e['t'] - cards[e['key']]['t']) / 1000:.0f} s after it was read)" if e["key"] in cards else f"  Deleted: {e['name']}")
    stuck = of("scan stuck")
    if stuck:
        print(f"Stuck {len(stuck)} times (a card in view, not read for a while):")
        for e in stuck[:25]:
            nxt = next((x for x in by[e["session"]] if x["what"] == "scan card" and x["t"] > e["t"]), None)
            print(f"  nearest {e['near']} {e['score']} / next {e['nextScore']}; then " + (f"{nxt['name']} after {(nxt['t'] - e['t']) / 1000 + e['secs']:.1f} s" if nxt else "nothing") + f"  [{e['key']}]")

    title("Scanner: foil")
    marks = {e["key"]: e for e in of("scan mark")}
    if marks:
        judged = [(marks[k]["foil"], bool(v.get("f"))) for k, v in known.items() if k in marks and v["by"] in ("mark", "tap")]
        print(f"Read off the card: {len(marks)} of {len(cards)}, {sum(e['foil'] for e in marks.values())} foils, after {mid([e['ms'] for e in marks.values()]):.0f} ms. Saved as read: {pct(sum(a == b for a, b in judged), len(judged))}")
        for k, v in known.items():
            if k in marks and marks[k]["foil"] != bool(v.get("f")): print(f"  {v['name']}: read {'foil' if marks[k]['foil'] else 'normal'}, saved {v.get('f') or 'normal'} by {v['by']}, looks {marks[k]['marks']}")
        print("The rest is the guess from moving colors, for cards without a readable mark:")
    shift = {e["key"]: e["shift"] for e in of("scan foil")}
    line = float(re.search(r"FOIL_LINE = ([\d.]+)", (REPO / "src/lib/scan/foil.ts").read_text(encoding="utf8"))[1])
    # Only cards that come both ways say anything about the guess
    told = [(shift.get(k), bool(v.get("f")), v["by"]) for k, v in known.items() if v["by"] in ("guess", "tap", "set") and shift.get(k) is not None]
    both = [(s, f) for s, f, _ in told]
    if both:
        fo, no = [s for s, f in both if f], [s for s, f in both if not f]
        print(f"{len(fo)} foils, color shift {mid(fo):.4f}; {len(no)} normal, {mid(no):.4f}. The line is {line}: right for {pct(sum((s > line) == f for s, f in both), len(both))}")
        if fo and no:
            best = max(sorted({s for s, _ in both}), key=lambda x: sum((s > x) == f for s, f in both))
            print(f"The best line for these would be {best:.4f}: right for {pct(sum((s > best) == f for s, f in both), len(both))}" + ("" if min(len(fo), len(no)) >= 10 else " (too few to trust yet)"))
    print(f"No guess, because the card left too soon: {sum(1 for v in shift.values() if v is None)} of {len(shift)}")

title("Collection")
ch = of("collection change")
print(f"Loaded {len(of('collection load'))} times, usually {mid([e['ms'] for e in of('collection load')]) / 1000:.1f} s. {len(ch)} changes, usually {mid([e['ms'] for e in ch]) / 1000:.1f} s to save, {sum(1 for e in ch if e['tries'] > 1)} retried, {sum(1 for e in ch if e['undo'])} undone")
most(collections.Counter(e["ops"] for e in ch), 8)

title("Problems")
bad = collections.Counter([f"{e['on']}: {e['message'].splitlines()[0]}" for e in of("error")] + [f"Scanner: {e['why']}" for e in of("scan failed")] + [f"Collection: {e['error']}" for e in ch + of("collection load") if e.get("error")] + [f"{e['to']} answered {e['status']}" for e in of("request") if e.get("status", 0) >= 400])
most(bad, 25) if bad else print("None recorded.")

title("Slow parts")
req = collections.defaultdict(list)
for e in of("request"): req[e["to"]].append(e["ms"])
for k, v in sorted(req.items(), key=lambda x: -high(x[1]))[:10]: print(f"  {k}: usually {mid(v):.0f} ms, slowest tenth over {high(v):.0f} ms ({len(v)}x)")
for k in ("LCP", "INP", "CLS"):
    v = [e for e in of("vital") if e["name"] == k]
    if v: print(f"  {dict(LCP='Page shown', INP='Tap answered', CLS='Things jumping about')[k]}: usually {mid([e['value'] for e in v]):.3g}{'' if k == 'CLS' else ' ms'}, not good on {sum(e['rating'] != 'good' for e in v)} of {len(v)}")

jumps = collections.defaultdict(list)
for e in of("jump"): jumps[(e["on"], " / ".join(e["moved"][:1]))].append(e["value"])
for (on, what), v in sorted(jumps.items(), key=lambda x: -sum(x[1]))[:10]: print(f"  Jumped on {on}: {len(v)}x, up to {max(v):.2f}, first to move: {what}")

title("Most used")
most(collections.Counter(f"{e['on']}  {re.sub(r'[$]?[0-9][0-9,.]*', '#', e['label'])}" for e in of("tap") + of("field") if e.get("label")), 30)

if args.photos and users:
    out = pathlib.Path(args.photos); out.mkdir(parents=True, exist_ok=True); truth = {}
    names = {e["key"]: e["name"] for e in cards.values()} | {x["key"]: x["name"] for e in of("scan save") for x in e["cards"]}
    ids = {x["key"]: x["id"] for e in of("scan save") for x in e["cards"]}
    for u in users:
        for d in recent(u, "scanPictures"):
            key, f = d["name"].rsplit("/", 1)[1], d["fields"]
            base = key.removesuffix("-looks"); name = f"{re.sub(r'[^A-Za-z0-9]+', '-', names.get(base, 'stuck'))}_{key}"
            if "photo" in f: (out / f"{name}.jpg").write_bytes(base64.b64decode(f["photo"]["bytesValue"]))
            else: (out / f"{name}.rgb").write_bytes(b"".join(base64.b64decode(v["bytesValue"]) for v in f["looks"].get("arrayValue", {}).get("values", [])))
            truth[name] = {"saved": ids.get(base), "name": names.get(base)}
    (out / "truth.json").write_text(json.dumps(truth, indent=1), encoding="utf8")
    print(f"\n{len(truth)} pictures in {out}")
