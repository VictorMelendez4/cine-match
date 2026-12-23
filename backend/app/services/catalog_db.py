"""Fast local SQLite + FTS5 catalog store with accent-insensitive prefix search and safe caching."""

from __future__ import annotations

import json
import re
import sqlite3
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

from app.models.schemas import MediaTypeFilter, PlatformId, TitleItem
from app.services.url_safety import is_safe_poster_url

DB_PATH = Path(__file__).resolve().parent.parent / "data" / "catalog.db"

_WORD_RE = re.compile(r"[\w]+", re.UNICODE)
_FTS_RESERVED = {"and", "or", "not", "near"}


@dataclass(frozen=True, slots=True)
class _CachedRow:
    item: TitleItem
    priority: int
    platforms: frozenset[str]
    genres_lower: frozenset[str]


_CACHE_LOCK = threading.Lock()
_CACHE_MTIME_NS: int | None = None
_CACHE_ROWS: tuple[_CachedRow, ...] = ()
_CACHE_BY_ID: dict[str, TitleItem] = {}
_CACHE_GENRES: tuple[str, ...] = ()


def catalog_db_available() -> bool:
    return DB_PATH.is_file()


@contextmanager
def _open_ro_conn() -> Iterator[sqlite3.Connection]:
    """Open a read-only SQLite connection and guarantee it is closed on exit."""
    conn = sqlite3.connect(f"file:{DB_PATH.as_posix()}?mode=ro", uri=True, timeout=5.0)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


def _row_to_item(row: sqlite3.Row) -> TitleItem:
    raw_poster = str(row["poster_url"] or "")
    safe_poster = raw_poster if (raw_poster and is_safe_poster_url(raw_poster)) else ""
    return TitleItem.model_construct(
        id=row["id"],
        tmdb_id=row["tmdb_id"],
        title=row["title"],
        original_title=row["original_title"],
        media_type=row["media_type"],
        year=row["year"],
        runtime_minutes=row["runtime_minutes"],
        genres=json.loads(row["genres_json"]),
        overview=row["overview"],
        keywords=json.loads(row["keywords_json"]),
        director=row["director"],
        cast=json.loads(row["cast_json"]),
        mood_tags=json.loads(row["mood_tags_json"]),
        original_language=row["original_language"],
        rating=float(row["rating"]),
        poster_url=safe_poster,
        platforms_mx=json.loads(row["platforms_json"]),
    )


def _load_cache() -> tuple[tuple[_CachedRow, ...], dict[str, TitleItem], tuple[str, ...]]:
    """Load and cache all parsed catalog rows in memory, invalidating on DB mtime change."""
    global _CACHE_MTIME_NS, _CACHE_ROWS, _CACHE_BY_ID, _CACHE_GENRES
    if not catalog_db_available():
        return (), {}, ()
    try:
        mtime_ns = DB_PATH.stat().st_mtime_ns
    except OSError:
        return (), {}, ()

    with _CACHE_LOCK:
        if mtime_ns == _CACHE_MTIME_NS and _CACHE_ROWS:
            return _CACHE_ROWS, _CACHE_BY_ID, _CACHE_GENRES

        with _open_ro_conn() as conn:
            raw_rows = conn.execute(
                "SELECT * FROM titles ORDER BY priority DESC, rating DESC"
            ).fetchall()

        cached_rows: list[_CachedRow] = []
        by_id: dict[str, TitleItem] = {}
        genres_set: set[str] = set()
        for row in raw_rows:
            item = _row_to_item(row)
            genres_set.update(item.genres)
            cached_rows.append(
                _CachedRow(
                    item=item,
                    priority=int(row["priority"] or 0),
                    platforms=frozenset(item.platforms_mx),
                    genres_lower=frozenset(g.strip().lower() for g in item.genres if g.strip()),
                )
            )
            by_id[item.id] = item

        _CACHE_MTIME_NS = mtime_ns
        _CACHE_ROWS = tuple(cached_rows)
        _CACHE_BY_ID = by_id
        _CACHE_GENRES = tuple(sorted(genres_set))
        return _CACHE_ROWS, _CACHE_BY_ID, _CACHE_GENRES


def _build_fts_query(raw: str) -> str:
    tokens = [
        tok
        for tok in _WORD_RE.findall(raw.strip())
        if tok and tok.lower() not in _FTS_RESERVED
    ]
    if not tokens:
        return ""
    return " ".join(f'"{tok}"*' for tok in tokens[:8])


def search_catalog_db(
    query: str,
    media_type: MediaTypeFilter = "all",
    limit: int = 30,
    offset: int = 0,
) -> tuple[list[TitleItem], int]:
    """Search SQLite FTS5 catalog with accent-insensitive prefix matching and pagination."""
    fts_q = _build_fts_query(query)
    if not fts_q:
        rows, _, _ = _load_cache()
        filtered = (
            rows
            if media_type == "all"
            else [r for r in rows if r.item.media_type == media_type]
        )
        total = len(filtered)
        return [r.item for r in filtered[offset : offset + limit]], total

    with _open_ro_conn() as conn:
        if media_type == "all":
            total = int(
                conn.execute(
                    "SELECT COUNT(*) FROM titles_fts WHERE titles_fts MATCH ?",
                    (fts_q,),
                ).fetchone()[0]
            )
            rows = conn.execute(
                """
                SELECT t.*
                FROM titles_fts f
                JOIN titles t ON t.id = f.id
                WHERE titles_fts MATCH ?
                ORDER BY bm25(titles_fts, 10.0, 8.0, 6.0, 5.0, 4.0, 3.0, 1.0),
                         t.priority DESC, t.rating DESC
                LIMIT ? OFFSET ?
                """,
                (fts_q, limit, offset),
            ).fetchall()
        else:
            total = int(
                conn.execute(
                    """
                    SELECT COUNT(*)
                    FROM titles_fts f
                    JOIN titles t ON t.id = f.id
                    WHERE titles_fts MATCH ? AND t.media_type = ?
                    """,
                    (fts_q, media_type),
                ).fetchone()[0]
            )
            rows = conn.execute(
                """
                SELECT t.*
                FROM titles_fts f
                JOIN titles t ON t.id = f.id
                WHERE titles_fts MATCH ? AND t.media_type = ?
                ORDER BY bm25(titles_fts, 10.0, 8.0, 6.0, 5.0, 4.0, 3.0, 1.0),
                         t.priority DESC, t.rating DESC
                LIMIT ? OFFSET ?
                """,
                (fts_q, media_type, limit, offset),
            ).fetchall()

        return [_row_to_item(r) for r in rows], total


def get_titles_by_ids_db(ids: list[str]) -> dict[str, TitleItem]:
    if not ids:
        return {}
    _, by_id, _ = _load_cache()
    return {tid: by_id[tid] for tid in ids if tid in by_id}


def get_candidate_pool_db(
    *,
    excluded_ids: set[str],
    avoided_genres: set[str],
    effective_max_runtime: int | None,
    selected_platforms: set[PlatformId],
    media_type_filter: MediaTypeFilter,
    allowed_region_platforms: set[PlatformId],
    favorite_genres: set[str],
    limit: int = 240,
) -> list[TitleItem]:
    """Return a pre-filtered, genre-and-quality-ranked shortlist from the cached catalog."""
    effective_platforms = selected_platforms & allowed_region_platforms
    if not effective_platforms:
        return []

    avoided_lower = {g.strip().lower() for g in avoided_genres if g.strip()}
    fav_genres_lower = {g.strip().lower() for g in favorite_genres if g.strip()}
    rows, _, _ = _load_cache()

    scored: list[tuple[tuple[int, int, float], TitleItem]] = []
    for entry in rows:
        item = entry.item
        if item.id in excluded_ids:
            continue
        if media_type_filter != "all" and item.media_type != media_type_filter:
            continue
        if effective_max_runtime is not None and item.runtime_minutes > effective_max_runtime:
            continue
        if not (entry.platforms & effective_platforms):
            continue
        if avoided_lower and (entry.genres_lower & avoided_lower):
            continue

        genre_overlap = len(entry.genres_lower & fav_genres_lower) if fav_genres_lower else 0
        scored.append(
            (
                (1 if entry.priority >= 100 else 0, genre_overlap, item.rating),
                item,
            )
        )

    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [item for _, item in scored[:limit]]


def get_total_count_db() -> int:
    rows, _, _ = _load_cache()
    return len(rows)


def get_all_genres_db() -> list[str]:
    _, _, genres = _load_cache()
    return list(genres)


def _has_is_tmdb_verified_column(conn: sqlite3.Connection) -> bool:
    cols = {str(row[1]) for row in conn.execute("PRAGMA table_info(titles)").fetchall()}
    return "is_tmdb_verified" in cols


def get_unverified_tmdb_ids() -> set[str]:
    """Return canonical IDs and stringified tmdb_ids for rows with is_tmdb_verified == 0."""
    if not catalog_db_available():
        return set()
    with _open_ro_conn() as conn:
        if _has_is_tmdb_verified_column(conn):
            rows = conn.execute(
                "SELECT id, tmdb_id FROM titles WHERE is_tmdb_verified = 0"
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, tmdb_id FROM titles WHERE priority < 100"
            ).fetchall()
    unverified: set[str] = set()
    for row in rows:
        unverified.add(str(row["id"]))
        unverified.add(str(row["tmdb_id"]))
    return unverified
