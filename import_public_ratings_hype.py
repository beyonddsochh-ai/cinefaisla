import concurrent.futures
import gzip
import json
import math
import os
import re
import urllib.parse
import urllib.request

import tempfile

ROOT = os.path.dirname(os.path.abspath(__file__))
CATALOG_PATH = os.path.join(ROOT, "catalog.json")
CACHE_DIR = os.environ.get("IMDB_CACHE_DIR") or os.path.join(tempfile.gettempdir(), "cinefaisla_imdb_cache")
os.makedirs(CACHE_DIR, exist_ok=True)

HEADERS = {"User-Agent": "CineFaisla/1.0 (https://cinefaisla.pages.dev)"}
VALID_TYPES = {"movie", "tvSeries", "tvMiniSeries", "tvMovie", "video"}


def norm(s):
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]+", " ", (s or "").lower())).strip()


def download_if_needed(url, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 1024:
        print(f"Using cached {os.path.basename(dest)}")
        return
    print(f"Downloading {url} ...")
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=120) as resp, open(dest, "wb") as out:
        while True:
            chunk = resp.read(1024 * 256)
            if not chunk:
                break
            out.write(chunk)
    print(f"Saved {dest} ({os.path.getsize(dest):,} bytes)")


def fetch_json(url, timeout=10):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def compute_upcoming_buzz(item):
    name = item["name"]
    is_series = item.get("group") in {"Anime", "Web Series", "K-Drama"} or item.get("format") == "Series"
    best_buzz = 0

    if is_series:
        try:
            q = urllib.parse.quote(name)
            data = fetch_json(f"https://api.tvmaze.com/singlesearch/shows?q={q}", timeout=8)
            weight = int(data.get("weight") or 0)
            if weight > 0:
                best_buzz = max(best_buzz, min(99, max(38, weight)))
        except Exception:
            pass

    try:
        suffix = "series" if is_series else "film"
        q = urllib.parse.quote(f"{name} {suffix}")
        search = fetch_json(
            f"https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch={q}&format=json&srlimit=1",
            timeout=8,
        )
        hits = search.get("query", {}).get("search", [])
        if hits:
            title = hits[0]["title"].replace(" ", "_")
            enc_title = urllib.parse.quote(title, safe="")
            pv = fetch_json(
                f"https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/{enc_title}/daily/20261101/20261130",
                timeout=8,
            )
            views = sum(d.get("views", 0) for d in pv.get("items", []))
            if views > 0:
                wiki_buzz = min(99, max(35, round(18 * math.log10(views + 1) + 12)))
                best_buzz = max(best_buzz, wiki_buzz)
    except Exception:
        pass

    return item["id"], best_buzz or 42


def main():
    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    released = catalog.get("released", [])
    upcoming = catalog.get("upcoming", [])

    ratings_gz = os.path.join(CACHE_DIR, "title.ratings.tsv.gz")
    basics_gz = os.path.join(CACHE_DIR, "title.basics.tsv.gz")
    download_if_needed("https://datasets.imdbws.com/title.ratings.tsv.gz", ratings_gz)
    download_if_needed("https://datasets.imdbws.com/title.basics.tsv.gz", basics_gz)

    print("Loading IMDb ratings...")
    ratings = {}
    with gzip.open(ratings_gz, "rt", encoding="utf-8", errors="replace") as f:
        next(f)  # header
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) >= 3:
                try:
                    ratings[parts[0]] = (float(parts[1]), int(parts[2]))
                except ValueError:
                    pass
    print(f"Loaded {len(ratings):,} IMDb ratings")

    by_norm = {}
    for item in released:
        k = norm(item["name"])
        if k:
            by_norm.setdefault(k, []).append(item)

    best_match = {}  # item_id -> (exact_year_bonus, votes, rating)
    print("Scanning IMDb basics for catalog matches...")
    with gzip.open(basics_gz, "rt", encoding="utf-8", errors="replace") as f:
        next(f)  # header
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 6:
                continue
            tconst, ttype, primary, original, _adult, start_year = parts[:6]
            if ttype not in VALID_TYPES or tconst not in ratings:
                continue
            k1 = norm(primary)
            k2 = norm(original)
            cands = []
            if k1 in by_norm:
                cands.extend(by_norm[k1])
            if k2 != k1 and k2 in by_norm:
                cands.extend(by_norm[k2])
            if not cands:
                continue
            try:
                yr = int(start_year) if start_year != "\\N" else 0
            except ValueError:
                yr = 0
            rating, votes = ratings[tconst]
            if votes < 25:
                continue
            for item in cands:
                iy = int(item.get("year") or 0)
                if yr and iy and abs(yr - iy) > 2:
                    continue
                is_series_item = item.get("group") in {"Anime", "Web Series", "K-Drama"} or item.get("format") == "Series"
                type_match = 1 if ((ttype in {"tvSeries", "tvMiniSeries"}) == is_series_item) else 0
                exact_yr = 1 if (yr and iy and yr == iy) else 0
                score_tuple = (type_match, exact_yr, votes)
                prev = best_match.get(item["id"])
                if not prev or score_tuple > prev[0]:
                    best_match[item["id"]] = (score_tuple, rating, votes)

    matched_count = 0
    for item in released:
        m = best_match.get(item["id"])
        if m:
            _, rating, votes = m
            item["extRating"] = round(rating, 1)
            item["extVotes"] = votes
            item["extSource"] = "IMDb"
            matched_count += 1
    print(f"Matched IMDb ratings for {matched_count}/{len(released)} released titles")

    print(f"Computing pre-release buzz for {len(upcoming)} upcoming titles...")
    buzz_map = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        for item_id, buzz in ex.map(compute_upcoming_buzz, upcoming):
            buzz_map[item_id] = buzz
    for item in upcoming:
        item["extBuzz"] = buzz_map.get(item["id"], 42)
    print(f"Updated pre-release buzz for {len(upcoming)} upcoming titles")

    with open(CATALOG_PATH, "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)
    print("Saved catalog.json")


if __name__ == "__main__":
    main()
