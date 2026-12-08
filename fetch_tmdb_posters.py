"""
CineFaisla — TMDB Official Poster & Trailer Enricher (Non-Commercial Beta / ₹0)
Uses TMDB API v3 (env TMDB_API_KEY) to fetch genuine official movie posters
(https://image.tmdb.org/t/p/w500/...) for theatrical titles missing free CC posters.
Never exposes the API key to client-side code.
"""

import json
import os
import time
import urllib.parse
import urllib.request

ROOT = r"C:\Users\Admin\.gemini\antigravity\scratch\cinefaisla"
CATALOG_PATH = os.path.join(ROOT, "catalog.json")
API_KEY = os.environ.get("TMDB_API_KEY", "").strip()
UA = "CineFaisla/1.0 (https://cinefaisla.pages.dev)"


def fetch_json(url, timeout=12):
    for attempt in range(2):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception:
            if attempt == 1:
                raise
            time.sleep(0.5)


def search_tmdb_movie(name, year):
    q = urllib.parse.quote(name)
    url = f"https://api.themoviedb.org/3/search/movie?api_key={API_KEY}&query={q}&include_adult=false"
    if year:
        url += f"&year={year}"
    try:
        data = fetch_json(url)
        results = data.get("results") or []
        if not results and year:
            # Retry without strict year filter in case of regional release-year offset
            data = fetch_json(f"https://api.themoviedb.org/3/search/movie?api_key={API_KEY}&query={q}&include_adult=false")
            results = data.get("results") or []
        for r in results:
            if r.get("poster_path"):
                return r
    except Exception as e:
        print("TMDB search warn:", name, e)
    return None


def main():
    if not API_KEY:
        raise SystemExit("TMDB_API_KEY environment variable is required")

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        cat = json.load(f)

    all_items = cat.get("released", []) + cat.get("upcoming", [])
    matched = 0
    still_missing = []

    for item in all_items:
        if item.get("posterUrl"):
            continue
        time.sleep(0.2)
        hit = search_tmdb_movie(item["name"], item.get("year"))
        if hit and hit.get("poster_path"):
            item["posterUrl"] = f"https://image.tmdb.org/t/p/w500{hit['poster_path']}"
            item["posterType"] = "poster"
            item["posterLicense"] = "TMDB Developer (Non-Commercial Beta)"
            item["posterAttribution"] = "TMDB"
            if not item.get("synopsis") and hit.get("overview"):
                item["synopsis"] = hit["overview"][:240]
            matched += 1
        else:
            still_missing.append(item["name"])

    if "TMDB API" not in cat.get("sources", []):
        cat.setdefault("sources", []).append("TMDB API")

    with open(CATALOG_PATH, "w", encoding="utf-8") as f:
        json.dump(cat, f, ensure_ascii=False, indent=2)

    total = len(all_items)
    with_posters = sum(1 for x in all_items if x.get("posterUrl"))
    print(f"TMDB matched: {matched}")
    print(f"Total actual posters: {with_posters} / {total}")
    print(f"Still missing: {len(still_missing)} -> {still_missing[:10]}")


if __name__ == "__main__":
    main()
