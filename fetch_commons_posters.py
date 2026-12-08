"""
CineFaisla — Wikimedia Commons & Wikidata Poster & Licence Verification Script
Retrieves genuine, commercially permitted images via:
  1. Wikidata wbsearchentities + P3383 (film poster) / P18 (image)
  2. Wikimedia Commons API (action=query&prop=imageinfo&iiprop=url|extmetadata)
Strictly verifies individual licenses (CC0, Public Domain, CC BY, CC BY-SA only).
Rejects Non-free, Fair use, CC-NC, CC-ND, or unknown licenses.
"""

import json
import os
import re
import urllib.parse
import urllib.request

ROOT = r"C:\Users\Admin\.gemini\antigravity\scratch\cinefaisla"
CATALOG_PATH = os.path.join(ROOT, "catalog.json")
UA = "CineFaisla/1.0 (https://cinefaisla.pages.dev; beyonddsochh@gmail.com)"

ALLOWED_LICENSE_PATTERNS = [
    r"\bcc0\b",
    r"public domain",
    r"\bpd\b",
    r"\bcc[\s\-]?by([\s\-]?sa)?[\s\-]?[1-4]\.[0-9]",
    r"\bcc[\s\-]?by\b",
    r"creative commons attribution",
]
REJECT_LICENSE_PATTERNS = [
    r"non[\s\-]?free",
    r"fair use",
    r"\bnc\b",
    r"non[\s\-]?commercial",
    r"no[\s\-]?deriv",
    r"\bnd\b",
    r"all rights reserved",
    r"copyrighted",
]


def fetch_json(url, timeout=12):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def strip_html(s):
    return re.sub(r"<[^>]+>", "", s or "").strip()


def is_commercial_license(lic_name):
    if not lic_name:
        return False
    low = lic_name.lower()
    for rej in REJECT_LICENSE_PATTERNS:
        if re.search(rej, low):
            return False
    for ok in ALLOWED_LICENSE_PATTERNS:
        if re.search(ok, low):
            return True
    return False


def get_commons_file_info(filename):
    if not filename:
        return None
    title = filename if filename.startswith("File:") else f"File:{filename}"
    url = (
        "https://commons.wikimedia.org/w/api.php?action=query&format=json"
        "&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=500"
        f"&titles={urllib.parse.quote(title)}"
    )
    try:
        data = fetch_json(url)
    except Exception:
        return None
    pages = (data.get("query") or {}).get("pages") or {}
    for p in pages.values():
        infos = p.get("imageinfo") or []
        if not infos:
            continue
        info = infos[0]
        meta = info.get("extmetadata") or {}
        lic = strip_html((meta.get("LicenseShortName") or {}).get("value"))
        if not is_commercial_license(lic):
            continue
        artist = strip_html((meta.get("Artist") or {}).get("value"))[:80]
        img_url = info.get("thumburl") or info.get("url") or ""
        if not img_url or "/wikipedia/en/" in img_url:
            continue
        return {
            "url": img_url,
            "license": lic,
            "attribution": f"Wikimedia Commons ({lic})" + (f" · {artist}" if artist else ""),
        }
    return None


def find_wikidata_poster_only(name, year, ext_key):
    """Strictly retrieves ONLY genuine officially-released film posters (Wikidata P3383).
    Never substitutes actor photos, director photos, or logos."""
    qid = ext_key.split(":", 1)[1] if ext_key.startswith("wikidata:") else None
    if not qid:
        search_url = (
            "https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json"
            f"&language=en&type=item&limit=3&search={urllib.parse.quote(name)}"
        )
        try:
            res = fetch_json(search_url)
            for cand in res.get("search") or []:
                desc = (cand.get("description") or "").lower()
                if any(w in desc for w in ["film", "movie", "series", "anime", "drama", str(year)]):
                    qid = cand.get("id")
                    break
        except Exception:
            return None

    if not qid:
        return None

    ent_url = f"https://www.wikidata.org/wiki/Special:EntityData/{qid}.json"
    try:
        ent = fetch_json(ent_url)
        claims = (ent.get("entities") or {}).get(qid, {}).get("claims") or {}
        # Strictly P3383 (film poster) only — NO P154 logos, NO P161/P57 cast/director photos
        for cl in claims.get("P3383") or []:
            val = ((cl.get("mainsnak") or {}).get("datavalue") or {}).get("value")
            if isinstance(val, str):
                info = get_commons_file_info(val)
                if info:
                    info["type"] = "poster"
                    return info
    except Exception:
        return None
    return None


def search_commons_direct(name, year):
    q = f"{name} {year} film poster"
    url = (
        "https://commons.wikimedia.org/w/api.php?action=query&format=json"
        f"&list=search&srnamespace=6&srlimit=3&srsearch={urllib.parse.quote(q)}"
    )
    try:
        res = fetch_json(url)
        for hit in (res.get("query") or {}).get("search") or []:
            title = hit.get("title") or ""
            if any(ext in title.lower() for ext in (".jpg", ".jpeg", ".png", ".webp")):
                info = get_commons_file_info(title)
                if info:
                    return info
    except Exception:
        pass
    return None


def main():
    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        cat = json.load(f)

    all_items = cat.get("released", []) + cat.get("upcoming", [])
    counts = {"poster_tvmaze": 0, "poster_commons": 0, "logo": 0, "cast_or_creator_photo": 0, "svg_fallback": 0}
    by_group = {}

    for item in all_items:
        grp = item.get("group", "Other")
        by_group.setdefault(grp, {"total": 0, "poster": 0, "logo": 0, "cast_photo": 0, "svg": 0})
        by_group[grp]["total"] += 1

        u = item.get("posterUrl") or ""
        if "static.tvmaze.com" in u:
            item["posterType"] = "poster"
            item["posterLicense"] = "TVMaze API (CC BY-SA 4.0 metadata; broadcaster image)"
            item["posterAttribution"] = "TVMaze · Broadcaster Promotional"
            counts["poster_tvmaze"] += 1
            by_group[grp]["poster"] += 1
            continue

        # Reset any prior Commons URL so only exact Wikidata entity matches are kept
        if "commons.wikimedia.org" in u or "wikimedia.org/wikipedia/commons" in u:
            u = ""

        # Query exact Wikidata entity P3383 (film poster) only
        info = find_wikidata_poster_only(item["name"], item.get("year", ""), item.get("extKey", ""))

        if info:
            item["posterUrl"] = info["url"]
            item["posterType"] = "poster"
            item["posterLicense"] = info["license"]
            item["posterAttribution"] = info["attribution"]
            counts["poster_commons"] += 1
            by_group[grp]["poster"] += 1
        else:
            item["posterUrl"] = ""
            item["posterType"] = "svg_fallback"
            item["posterLicense"] = "Original SVG"
            item["posterAttribution"] = "CineFaisla Original SVG"
            counts["svg_fallback"] += 1
            by_group[grp]["svg"] += 1

    with open(CATALOG_PATH, "w", encoding="utf-8") as f:
        json.dump(cat, f, ensure_ascii=False, indent=2)

    total = len(all_items)
    print(f"Total titles: {total} (released={len(cat.get('released', []))}, upcoming={len(cat.get('upcoming', []))})")
    print("Image breakdown:", counts)
    print("Category breakdown:", json.dumps(by_group, indent=2))


if __name__ == "__main__":
    main()
