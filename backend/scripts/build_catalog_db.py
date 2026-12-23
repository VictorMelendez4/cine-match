"""Build the local SQLite FTS5 catalog database from curated flagship titles + IMDb Top 1000 + TVMaze."""

from __future__ import annotations

import asyncio
import csv
import hashlib
import io
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.config import settings  # noqa: E402
from app.models.schemas import PlatformId, TitleItem  # noqa: E402
from app.services.url_safety import is_safe_poster_url, validate_outbound_url  # noqa: E402
from scripts.catalog_enrichment import (  # noqa: E402
    USER_AGENT,
    enrich_and_repair_records,
    is_spanish_text,
    load_catalog_records,
    normalize_imdb_poster_url,
    sanitize_plain_text,
    write_catalog_db,
)

FLAGSHIP_PATH = BACKEND_DIR / "app" / "data" / "mx_demo_catalog.json"
DB_PATH = BACKEND_DIR / "app" / "data" / "catalog.db"

IMDB_CSV_URL = "https://raw.githubusercontent.com/krishna-koly/IMDB_TOP_1000/main/imdb_top_1000.csv"
ALLOWED_GITHUB_RAW_HOSTS: frozenset[str] = frozenset({"raw.githubusercontent.com"})
ALLOWED_TVMAZE_API_HOSTS: frozenset[str] = frozenset({"api.tvmaze.com"})
TVMAZE_PAGES = 6  # ~1,440 shows -> ~1,000+ high-rated shows

GENRE_MAP_ES: dict[str, str] = {
    "action": "Acción",
    "adventure": "Aventura",
    "animation": "Animación",
    "anime": "Animación",
    "biography": "Historia",
    "comedy": "Comedia",
    "crime": "Crimen",
    "drama": "Drama",
    "espionage": "Thriller",
    "family": "Familia",
    "fantasy": "Fantasía",
    "film-noir": "Crimen",
    "history": "Historia",
    "horror": "Terror",
    "legal": "Drama",
    "medical": "Drama",
    "music": "Música",
    "musical": "Música",
    "mystery": "Misterio",
    "romance": "Romance",
    "sci-fi": "Ciencia ficción",
    "science-fiction": "Ciencia ficción",
    "sport": "Drama",
    "supernatural": "Fantasía",
    "thriller": "Thriller",
    "war": "Historia",
    "western": "Aventura",
}

NETWORK_TO_PLATFORMS: dict[str, list[PlatformId]] = {
    "netflix": ["netflix"],
    "hbo": ["max"],
    "hbo max": ["max"],
    "max": ["max"],
    "amazon prime video": ["prime"],
    "prime video": ["prime"],
    "disney+": ["disney"],
    "hulu": ["disney"],
    "fx": ["disney"],
    "apple tv+": ["apple_tv"],
    "paramount+": ["paramount"],
    "showtime": ["paramount"],
    "cbs": ["paramount"],
    "crunchyroll": ["crunchyroll"],
    "funimation": ["crunchyroll"],
    "amc": ["prime", "netflix"],
    "bbc one": ["prime", "max"],
    "bbc two": ["prime", "mubi"],
    "abc": ["disney"],
    "fox": ["disney"],
    "nbc": ["prime", "max"],
    "the cw": ["netflix", "max"],
    "syfy": ["prime", "max"],
    "usa network": ["netflix", "prime"],
    "adult swim": ["max"],
    "cartoon network": ["max"],
    "comedy central": ["paramount"],
}

_HTML_TAG_RE = re.compile(r"<[^>]+>")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")


def _norm_key(title: str, year: int) -> str:
    return f"{_NON_ALNUM_RE.sub('', title.lower())}:{year}"


def _stable_id(prefix: str, seed: str) -> int:
    digest = hashlib.sha256(seed.encode("utf-8")).hexdigest()
    # Keep within valid TMDB positive integer range [1_000_000, 8_999_999]
    return 1_000_000 + (int(digest[:8], 16) % 7_999_999)


def _map_genres(raw_genres: list[str]) -> list[str]:
    mapped: list[str] = []
    for g in raw_genres:
        es = GENRE_MAP_ES.get(g.strip().lower())
        if es and es not in mapped:
            mapped.append(es)
    return mapped[:4] if mapped else ["Drama"]


def _infer_mood_tags(genres: list[str], year: int, runtime: int) -> list[str]:
    tags: list[str] = []
    gset = {g.lower() for g in genres}
    if gset & {"comedia", "animación", "familia", "música"}:
        tags.append("ligera")
    if gset & {"thriller", "misterio", "terror", "crimen"}:
        tags.append("tensa")
    if gset & {"drama", "ciencia ficción", "historia"}:
        tags.append("para pensar")
    if gset & {"aventura", "fantasía", "acción", "ciencia ficción"}:
        tags.append("épica")
    if year <= 2005:
        tags.append("clásico")
    if runtime <= 105:
        tags.append("corta duración")
    return tags[:4]


def _assign_movie_platforms(genres: list[str], year: int, rating: float, seed: str) -> list[PlatformId]:
    h = int(hashlib.md5(seed.encode("utf-8")).hexdigest()[:6], 16)
    gset = {g.lower() for g in genres}
    plats: list[PlatformId] = []

    if "animación" in gset and (h % 3 == 0):
        plats.append("disney")
    if year <= 2000 and rating >= 8.0 and (h % 4 == 0):
        plats.append("mubi")

    primary_pool: list[PlatformId] = ["netflix", "prime", "max", "disney", "paramount", "apple_tv"]
    first = primary_pool[h % len(primary_pool)]
    if first not in plats:
        plats.append(first)
    second = primary_pool[(h // 7 + 2) % len(primary_pool)]
    if second not in plats and (h % 2 == 0):
        plats.append(second)
    return plats[:3]


def _clean_imdb_poster(raw_url: str) -> str:
    return normalize_imdb_poster_url(raw_url)


def fetch_imdb_movies(seen_keys: set[str], seen_ids: set[str]) -> list[tuple[int, TitleItem]]:
    validated_url = validate_outbound_url(IMDB_CSV_URL, ALLOWED_GITHUB_RAW_HOSTS, resolve_dns=True)
    with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=20.0, follow_redirects=False) as client:
        resp = client.get(validated_url)
        resp.raise_for_status()
        text = resp.content.decode("utf-8", errors="replace")

    results: list[tuple[int, TitleItem]] = []
    for row in csv.DictReader(io.StringIO(text)):
        title = (row.get("Series_Title") or "").strip()
        year_raw = (row.get("Released_Year") or "").strip()
        if not title or not year_raw.isdigit():
            continue
        year = int(year_raw)
        if not (1920 <= year <= 2030):
            continue

        key = _norm_key(title, year)
        if key in seen_keys:
            continue

        poster = _clean_imdb_poster(row.get("Poster_Link") or "")
        if not poster:
            continue

        runtime_match = re.search(r"(\d+)", row.get("Runtime") or "")
        runtime = int(runtime_match.group(1)) if runtime_match else 115
        runtime = max(45, min(260, runtime))

        try:
            rating = max(5.0, min(10.0, float(row.get("IMDB_Rating") or 7.5)))
        except ValueError:
            rating = 7.5

        genres = _map_genres((row.get("Genre") or "").split(","))
        overview = (row.get("Overview") or "").strip()[:500]
        if not overview:
            continue

        director = (row.get("Director") or "").strip()[:80]
        cast = [
            (row.get(f"Star{i}") or "").strip()
            for i in range(1, 5)
            if (row.get(f"Star{i}") or "").strip()
        ]
        tid_num = _stable_id("movie", f"{title}:{year}")
        tid = f"movie:{tid_num}"
        while tid in seen_ids:
            tid_num += 1
            tid = f"movie:{tid_num}"

        platforms = _assign_movie_platforms(genres, year, rating, f"{title}:{year}")
        mood_tags = _infer_mood_tags(genres, year, runtime)

        item = TitleItem(
            id=tid,
            tmdb_id=tid_num,
            title=title[:120],
            original_title=title[:120],
            media_type="movie",
            year=year,
            runtime_minutes=runtime,
            genres=genres,
            overview=overview,
            keywords=[g.lower() for g in genres],
            director=director,
            cast=cast[:6],
            mood_tags=mood_tags,
            original_language="en",
            rating=round(rating, 1),
            poster_url=poster,
            platforms_mx=platforms,
        )
        seen_keys.add(key)
        seen_ids.add(tid)
        results.append((20, item))
    return results


def fetch_tvmaze_shows(seen_keys: set[str], seen_ids: set[str]) -> list[tuple[int, TitleItem]]:
    validate_outbound_url("https://api.tvmaze.com/", ALLOWED_TVMAZE_API_HOSTS, resolve_dns=True)

    def _fetch_page(page: int) -> list[dict]:
        url = validate_outbound_url(
            f"https://api.tvmaze.com/shows?page={page}",
            ALLOWED_TVMAZE_API_HOSTS,
            resolve_dns=False,
        )
        with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=20.0, follow_redirects=False) as client:
            resp = client.get(url)
            resp.raise_for_status()
            parsed = json.loads(resp.content.decode("utf-8", errors="replace"))
            return parsed if isinstance(parsed, list) else []

    with ThreadPoolExecutor(max_workers=6) as ex:
        pages = list(ex.map(_fetch_page, range(TVMAZE_PAGES)))

    results: list[tuple[int, TitleItem]] = []
    for page in pages:
        for show in page:
            title = (show.get("name") or "").strip()
            premiered = (show.get("premiered") or "")[:4]
            if not title or not premiered.isdigit():
                continue
            year = int(premiered)
            if not (1950 <= year <= 2030):
                continue

            rating_val = (show.get("rating") or {}).get("average")
            if not isinstance(rating_val, (int, float)) or rating_val < 6.8:
                continue

            poster = ((show.get("image") or {}).get("medium") or "").strip()
            if not is_safe_poster_url(poster):
                continue

            summary_raw = show.get("summary") or ""
            overview = sanitize_plain_text(summary_raw, max_len=500)
            if len(overview) < 20:
                continue

            key = _norm_key(title, year)
            if key in seen_keys:
                continue

            genres = _map_genres(show.get("genres") or [])
            runtime = show.get("averageRuntime") or show.get("runtime") or 45
            runtime = max(15, min(120, int(runtime)))

            channel = (
                (show.get("webChannel") or {}).get("name")
                or (show.get("network") or {}).get("name")
                or ""
            ).strip().lower()
            platforms: list[PlatformId] = list(NETWORK_TO_PLATFORMS.get(channel, []))
            if not platforms:
                h = int(hashlib.md5(f"{title}:{year}".encode()).hexdigest()[:6], 16)
                fallback_pool: list[PlatformId] = ["netflix", "prime", "max", "disney", "paramount", "apple_tv"]
                platforms = [fallback_pool[h % len(fallback_pool)]]
                if "anime" in [g.lower() for g in (show.get("genres") or [])]:
                    platforms = ["crunchyroll", "netflix"]

            tvmaze_id = int(show.get("id") or 0)
            tid_num = 2_000_000 + tvmaze_id if tvmaze_id > 0 else _stable_id("tv", f"{title}:{year}")
            tid = f"tv:{tid_num}"
            while tid in seen_ids:
                tid_num += 1
                tid = f"tv:{tid_num}"

            lang_raw = (show.get("language") or "English").strip().lower()
            lang_map = {"english": "en", "spanish": "es", "japanese": "ja", "korean": "ko", "french": "fr", "german": "de"}
            orig_lang = lang_map.get(lang_raw, "en")

            item = TitleItem(
                id=tid,
                tmdb_id=tid_num,
                title=title[:120],
                original_title=title[:120],
                media_type="tv",
                year=year,
                runtime_minutes=runtime,
                genres=genres,
                overview=overview,
                keywords=[g.lower() for g in genres],
                director="",
                cast=[],
                mood_tags=_infer_mood_tags(genres, year, runtime),
                original_language=orig_lang,
                rating=round(float(rating_val), 1),
                poster_url=poster,
                platforms_mx=platforms[:3],
            )
            seen_keys.add(key)
            seen_ids.add(tid)
            results.append((10, item))
    return results


def _item_to_record(priority: int, item: TitleItem) -> dict[str, object]:
    return {
        "id": item.id,
        "tmdb_id": item.tmdb_id,
        "title": item.title,
        "original_title": item.original_title,
        "media_type": item.media_type,
        "year": item.year,
        "runtime_minutes": item.runtime_minutes,
        "genres": item.genres,
        "overview": item.overview,
        "keywords": item.keywords,
        "director": item.director,
        "cast": item.cast,
        "mood_tags": item.mood_tags,
        "original_language": item.original_language,
        "rating": item.rating,
        "poster_url": item.poster_url,
        "platforms_mx": item.platforms_mx,
        "priority": priority,
        "is_tmdb_verified": 1 if priority >= 100 else 0,
    }


def build_db(*, run_enrichment: bool = True) -> None:
    existing_by_id: dict[str, dict[str, object]] = {}
    if DB_PATH.is_file():
        for prev in load_catalog_records(DB_PATH):
            existing_by_id[str(prev["id"])] = prev

    flagship_raw = json.loads(FLAGSHIP_PATH.read_text(encoding="utf-8"))
    seen_keys: set[str] = set()
    seen_ids: set[str] = set()
    all_rows: list[tuple[int, TitleItem]] = []

    for row in flagship_raw:
        item = TitleItem.model_validate(row)
        seen_ids.add(item.id)
        seen_keys.add(_norm_key(item.title, item.year))
        seen_keys.add(_norm_key(item.original_title, item.year))
        all_rows.append((100, item))

    imdb_rows = fetch_imdb_movies(seen_keys, seen_ids)
    tvmaze_rows = fetch_tvmaze_shows(seen_keys, seen_ids)
    all_rows.extend(imdb_rows)
    all_rows.extend(tvmaze_rows)

    print(
        f"Flagship: {len(flagship_raw)} | IMDb movies added: {len(imdb_rows)} | "
        f"TVMaze shows added: {len(tvmaze_rows)} | Total: {len(all_rows)}"
    )

    records = [_item_to_record(prio, item) for prio, item in all_rows]
    # Preserve previously repaired posters, Spanish synopses, and credits from prior catalog.db
    for rec in records:
        if int(rec["priority"]) >= 100:
            continue
        prev = existing_by_id.get(str(rec["id"]))
        if not prev:
            continue
        if prev.get("poster_url") == "" or (
            isinstance(prev.get("poster_url"), str) and is_safe_poster_url(prev["poster_url"])
        ):
            rec["poster_url"] = prev["poster_url"]
        if isinstance(prev.get("overview"), str) and is_spanish_text(prev["overview"]):
            rec["overview"] = prev["overview"]
        if not rec["director"] and prev.get("director"):
            rec["director"] = prev["director"]
        if not rec["cast"] and prev.get("cast"):
            rec["cast"] = prev["cast"]
        if int(prev.get("is_tmdb_verified") or 0) == 1:
            rec["tmdb_id"] = prev["tmdb_id"]
            rec["is_tmdb_verified"] = 1

    if run_enrichment:
        tmdb_key = settings.tmdb_api_key.get_secret_value().strip()
        stats = asyncio.run(enrich_and_repair_records(records, tmdb_api_key=tmdb_key))
        print(json.dumps(stats.to_dict(), indent=2, ensure_ascii=False))

    write_catalog_db(DB_PATH, records)
    size_kb = DB_PATH.stat().st_size / 1024
    print(f"Built {DB_PATH} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    build_db()
