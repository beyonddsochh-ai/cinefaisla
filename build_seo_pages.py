"""
CineFaisla Phase 5 — Static Pre-Renderer for SEO-Friendly Movie & Upcoming Pages
Reads catalog.json and index.html template, generating pre-rendered HTML files
under movie/<id>/index.html and upcoming/<id>/index.html with unique title,
meta description, canonical URL, OpenGraph tags, and JSON-LD structured data.
"""

import html
import json
import os

ROOT = r"C:\Users\Admin\.gemini\antigravity\scratch\cinefaisla"


def esc(s):
    return html.escape(str(s or ""), quote=True)


def main():
    with open(os.path.join(ROOT, "index.html"), "r", encoding="utf-8") as f:
        template = f.read()
    with open(os.path.join(ROOT, "catalog.json"), "r", encoding="utf-8") as f:
        cat = json.load(f)

    def render_page(rel_dir, title, desc, canonical, ld_obj):
        out_dir = os.path.join(ROOT, rel_dir)
        os.makedirs(out_dir, exist_ok=True)
        page = template
        page = page.replace(
            "<title>CineFaisla — Public Reviews. Real Verdicts.</title>",
            f"<title>{esc(title)}</title>",
        )
        page = page.replace(
            '<meta name="description" content="Explore movies, anime, Korean dramas and web series, audience verdicts, upcoming hype and waiting ratings. Interactive fictional-data prototype.">',
            f'<meta name="description" content="{esc(desc)}">',
        )
        page = page.replace(
            '<meta property="og:title" content="CineFaisla — Public Reviews. Real Verdicts.">',
            f'<meta property="og:title" content="{esc(title)}">',
        )
        page = page.replace(
            '<meta property="og:description" content="Forget the hype. Discover trending movies, anime, K-dramas & web series and see what the audience really felt.">',
            f'<meta property="og:description" content="{esc(desc)}">',
        )
        page = page.replace(
            '<link rel="canonical" href="https://cinefaisla.pages.dev/">',
            f'<link rel="canonical" href="{esc(canonical)}">',
        )
        page = page.replace(
            '<script type="application/ld+json" id="cf-jsonld">{}</script>',
            f'<script type="application/ld+json" id="cf-jsonld">{json.dumps(ld_obj, ensure_ascii=False)}</script>',
        )
        with open(os.path.join(out_dir, "index.html"), "w", encoding="utf-8") as out:
            out.write(page)

    count = 0
    for item in cat.get("released", []):
        ld_type = "TVSeries" if item.get("group") in ("Web Series", "Korean", "Anime") else "Movie"
        title = f"{item['name']} ({item.get('year', '')}) Audience Verdict & Review — CineFaisla"
        desc = f"{item['name']} ({item.get('genre', '')}) · {item.get('platform', 'Theatrical')}. {item.get('synopsis', '')}"[:160]
        canonical = f"https://cinefaisla.pages.dev/movie/{item['id']}"
        ld = {
            "@context": "https://schema.org",
            "@type": ld_type,
            "name": item["name"],
            "genre": item.get("genre", ""),
            "datePublished": item.get("date", ""),
            "description": item.get("synopsis", ""),
            "url": canonical,
        }
        render_page(os.path.join("movie", item["id"]), title, desc, canonical, ld)
        count += 1

    for item in cat.get("upcoming", []):
        title = f"{item['name']} — Release Countdown & Hype — CineFaisla"
        desc = f"{item['name']} ({item.get('genre', '')}) releasing {item.get('date', '')}. {item.get('synopsis', '')}"[:160]
        canonical = f"https://cinefaisla.pages.dev/upcoming/{item['id']}"
        ld = {
            "@context": "https://schema.org",
            "@type": "Movie",
            "name": item["name"],
            "genre": item.get("genre", ""),
            "datePublished": item.get("date", ""),
            "description": item.get("synopsis", ""),
            "url": canonical,
        }
        render_page(os.path.join("upcoming", item["id"]), title, desc, canonical, ld)
        count += 1

    for slug, t, d in [
        ("privacy", "Privacy Policy — CineFaisla", "CineFaisla Privacy Policy, Google OAuth data handling, and account deletion rights."),
        ("terms", "Terms of Use — CineFaisla", "CineFaisla Terms of Use, community guidelines, and content attribution."),
        ("contact", "Contact Us — CineFaisla", "Contact CineFaisla for feedback, copyright inquiries, or catalogue requests."),
        ("rankings", "Audience Reality Charts & Rankings — CineFaisla", "Top audience satisfaction and expectation gap charts on CineFaisla."),
        ("watchlist", "My Watchlist — CineFaisla", "Your saved movies, anime, Korean dramas and web series on CineFaisla."),
        ("faceoff", "Movie Face-off Comparison — CineFaisla", "Compare two titles side by side on CineFaisla."),
    ]:
        render_page(slug, t, d, f"https://cinefaisla.pages.dev/{slug}", {"@context": "https://schema.org", "@type": "WebPage", "name": t, "description": d})
        count += 1

    print(f"Pre-rendered {count} static SEO HTML pages.")


if __name__ == "__main__":
    main()
