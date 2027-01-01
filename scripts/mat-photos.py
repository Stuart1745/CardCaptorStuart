"""Saves the mat photos the owner sent to be checked, with what was read on them.

  python scripts/mat-photos.py DIR

Reads users/{uid}/matPhotos with your own Google Cloud sign-in (gcloud); the access token stays in memory.
DIR has to be outside the repo: it is public, and a photo can show more than cards.
"""
import base64, json, pathlib, subprocess, sys, urllib.request

ROOT = "https://firestore.googleapis.com/v1/projects/cardcaptorstuart/databases/(default)/documents"
if len(sys.argv) != 2: sys.exit(__doc__)
out, repo = pathlib.Path(sys.argv[1]).resolve(), pathlib.Path(__file__).resolve().parent.parent
if repo in [out, *out.parents]: sys.exit("Choose a place outside the repo: it is public.")
token = subprocess.run("gcloud auth print-access-token", shell=True, capture_output=True, text=True, check=True).stdout.strip()
def get(path): return json.load(urllib.request.urlopen(urllib.request.Request(ROOT + path, headers={"Authorization": "Bearer " + token}), timeout=60))

out.mkdir(parents=True, exist_ok=True); found = 0
for user in get("/users?showMissing=true&pageSize=100&mask.fieldPaths=x").get("documents", []):
    at, page = f"/users/{user['name'].rsplit('/', 1)[1]}/matPhotos", ""
    while True:
        r = get(f"{at}?pageSize=100&mask.fieldPaths=about&mask.fieldPaths=parts{page}")
        for d in r.get("documents", []):
            f, key = d.get("fields", {}), d["name"].rsplit("/", 1)[1]
            if "about" not in f: continue
            jpeg = b"".join(base64.b64decode(get(f"{at}/{key}_{i}")["fields"]["data"]["bytesValue"]) for i in range(int(f["parts"]["integerValue"])))
            (out / f"{key}.jpg").write_bytes(jpeg); (out / f"{key}.json").write_text(f["about"]["stringValue"], encoding="utf8"); found += 1
            print(key, f"{len(jpeg) // 1024} KB,", len(json.loads(f["about"]["stringValue"])["read"]), "cards read")
        if not r.get("nextPageToken"): break
        page = "&pageToken=" + r["nextPageToken"]
print(found, "photos in", out)
