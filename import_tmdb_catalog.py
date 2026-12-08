"""
CineFaisla — Comprehensive TMDB Movie & Series Importer (₹0 Developer Beta)
Imports Bollywood, Hollywood, South Indian, Regional, Anime, Korean Dramas,
and Web Series (released + upcoming) with genuine official posters and metadata.
Merges and deduplicates with TVMaze catalog; preserves zero fictional votes.
"""

import json
import math
import os
import re
import time
import urllib.parse
import urllib.request
from datetime import date

ROOT = r"C:\Users\Admin\.gemini\antigravity\scratch\cinefaisla"
CATALOG_PATH = os.path.join(ROOT, "catalog.json")
API_KEY = os.environ.get("TMDB_API_KEY", "").strip()
TODAY = date.today().isoformat()
UA = "CineFaisla/1.0 (https://cinefaisla.pages.dev)"

GENRE_MAP = {
    28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime",
    99: "Documentary", 18: "Drama", 10751: "Family", 14: "Fantasy", 36: "History",
    27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance",
    878: "Sci-Fi", 53: "Thriller", 10752: "War", 37: "Western",
    10759: "Action & Adventure", 10765: "Sci-Fi & Fantasy",
}

LANG_LABELS = {
    "hi": "Hindi", "en": "English", "te": "Telugu", "ta": "Tamil",
    "ml": "Malayalam", "kn": "Kannada", "mr": "Marathi", "bn": "Bengali",
    "pa": "Punjabi", "ja": "Japanese", "ko": "Korean",
}


def fetch_json(url, timeout=12):
    for attempt in range(2):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception:
            if attempt == 1:
                raise
            time.sleep(0.4)


def slugify(text):
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:48] or "title"


def classify_movie(lang):
    if lang == "hi":
        return "Bollywood"
    if lang in ("te", "ta", "ml", "kn"):
        return "South Indian"
    if lang in ("mr", "bn", "pa"):
        return "Regional"
    if lang == "ja":
        return "Anime"
    if lang == "ko":
        return "Korean"
    return "Hollywood"


def import_tmdb():
    if not API_KEY:
        raise SystemExit("TMDB_API_KEY is required")

    endpoints = [
        # Movies: Bollywood, Hollywood, South Indian, Regional, Upcoming
        ("movie", "discover/movie?with_original_language=hi&sort_by=popularity.desc", [1, 2, 3, 4], "Theatre", "Theatrical"),
        ("movie", f"discover/movie?with_original_language=hi&primary_release_date.gte={TODAY}&sort_by=popularity.desc", [1, 2], "Theatre", "Theatrical"),
        ("movie", "discover/movie?with_original_language=en&sort_by=popularity.desc", [1, 2, 3, 4], "Theatre", "Theatrical"),
        ("movie", f"discover/movie?with_original_language=en&primary_release_date.gte={TODAY}&sort_by=popularity.desc", [1, 2], "Theatre", "Theatrical"),
        ("movie", "discover/movie?with_original_language=te|ta|ml|kn&sort_by=popularity.desc", [1, 2, 3, 4], "Theatre", "Theatrical"),
        ("movie", f"discover/movie?with_original_language=te|ta|ml|kn&primary_release_date.gte={TODAY}&sort_by=popularity.desc", [1], "Theatre", "Theatrical"),
        ("movie", "discover/movie?with_original_language=mr|bn|pa&sort_by=popularity.desc", [1, 2], "Theatre", "Theatrical"),
        ("movie", "movie/now_playing?region=IN", [1, 2], "Theatre", "Theatrical"),
        ("movie", "movie/upcoming?region=IN", [1, 2], "Theatre", "Theatrical"),
        # Anime, K-Dramas & Web Series
        ("tv", "discover/tv?with_genres=16&with_original_language=ja&sort_by=popularity.desc", [1, 2], "OTT", "Streaming"),
        ("tv", "discover/tv?with_original_language=ko&sort_by=popularity.desc", [1, 2], "OTT", "Streaming"),
        ("tv", "discover/tv?with_original_language=hi&sort_by=popularity.desc", [1, 2], "OTT", "OTT Series"),
        ("tv", "discover/tv?with_original_language=en&sort_by=popularity.desc", [1, 2], "OTT", "OTT Series"),
    ]

    imported = []
    for kind, path, pages, fmt, plat in endpoints:
        sep = "&" if "?" in path else "?"
        for pg in pages:
            url = f"https://api.themoviedb.org/3/{path}{sep}api_key={API_KEY}&page={pg}&include_adult=false"
            try:
                data = fetch_json(url)
            except Exception as e:
                print("TMDB warn:", path, pg, e)
                continue
            for r in data.get("results") or []:
                poster_path = r.get("poster_path")
                if not poster_path:
                    continue
                name = (r.get("title") or r.get("name") or "").strip()
                rel = (r.get("release_date") or r.get("first_air_date") or "").strip()
                if not name or len(rel) < 4:
                    continue
                if len(rel) == 4:
                    rel += "-01-01"
                lang = r.get("original_language") or "en"
                lang_label = LANG_LABELS.get(lang, lang.upper())
                gids = r.get("genre_ids") or []
                gnames = [GENRE_MAP[g] for g in gids if g in GENRE_MAP][:2] or ["Feature"]
                if kind == "movie":
                    grp = "Anime" if (lang == "ja" and 16 in gids) else classify_movie(lang)
                    runtime = "Feature Film"
                else:
                    if lang == "ja" and 16 in gids:
                        grp = "Anime"
                    elif lang == "ko":
                        grp = "Korean"
                    else:
                        grp = "Web Series"
                    runtime = "Series"
                pop = float(r.get("popularity") or 0)
                va = float(r.get("vote_average") or 0)
                vc = int(r.get("vote_count") or 0)
                tmdb_buzz = min(99, max(35, round(24 * math.log10(pop + 1) + 28))) if pop > 0 else 0
                imported.append({
                    "extKey": f"tmdb:{kind}:{r['id']}",
                    "name": name,
                    "genre": f"{' · '.join(gnames)} · {lang_label}",
                    "group": grp,
                    "format": fmt,
                    "platform": plat,
                    "date": rel,
                    "year": int(rel[:4]) if rel[:4].isdigit() else 2025,
                    "runtime": runtime,
                    "posterUrl": f"https://image.tmdb.org/t/p/w500{poster_path}",
                    "posterType": "poster",
                    "posterLicense": "TMDB Developer (Non-Commercial Beta)",
                    "posterAttribution": "TMDB",
                    "tmdbRating": round(va, 1) if vc >= 10 and va > 0 else None,
                    "tmdbVotes": vc,
                    "tmdbBuzz": tmdb_buzz,
                    "trailerUrl": "",
                    "cast": [],
                    "creator": "TMDB",
                    "synopsis": (r.get("overview") or "")[:240] or f"{name} ({lang_label} {grp}).",
                    "source": "TMDB API"
                })
            time.sleep(0.12)
    return imported


def main():
    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        existing = json.load(f)

    # Keep existing items, then merge TMDB items, deduplicating by normalized title
    all_raw = existing.get("released", []) + existing.get("upcoming", []) + import_tmdb()
    dedup = {}
    for item in all_raw:
        key = re.sub(r"[^a-z0-9]", "", item["name"].lower())
        if not key:
            continue
        if key not in dedup:
            dedup[key] = item
        else:
            # Prefer item with a posterUrl, and prefer TMDB/curated movie over generic
            if not dedup[key].get("posterUrl") and item.get("posterUrl"):
                dedup[key] = item

    themes = ["fire", "rain", "fort", "cosmos", "sakura", "seoul", "neon", "noir", "storm", "frost"]
    released = []
    upcoming = []
    used_ids = set()

    for idx, item in enumerate(dedup.values()):
        base_id = slugify(item["name"])
        uid = base_id
        c = 2
        while uid in used_ids:
            uid = f"{base_id}-{c}"
            c += 1
        used_ids.add(uid)
        item["id"] = uid
        item.setdefault("theme", themes[idx % len(themes)])
        if item["date"] > TODAY:
            upcoming.append(item)
        else:
            released.append(item)

    with open(CATALOG_PATH, "w", encoding="utf-8") as f:
        json.dump({
            "syncedAt": TODAY,
            "sources": ["TVMaze API (CC BY-SA 4.0)", "Wikidata SPARQL (CC0 1.0)", "Wikipedia (CC BY-SA 4.0)", "TMDB API"],
            "released": released,
            "upcoming": upcoming,
        }, f, ensure_ascii=False, indent=2)

    import collections
    by_grp = collections.Counter(x["group"] for x in released + upcoming)
    with_posters = sum(1 for x in released + upcoming if x.get("posterUrl"))
    print(f"Total unique titles: {len(released) + len(upcoming)} (released={len(released)}, upcoming={len(upcoming)})")
    print(f"With genuine posters: {with_posters} / {len(released) + len(upcoming)}")
    print("By group:", dict(by_grp))


if __name__ == "__main__":
    main()
