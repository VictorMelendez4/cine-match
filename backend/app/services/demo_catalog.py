import json
from functools import lru_cache
from pathlib import Path

from app.models.schemas import MediaTypeFilter, TitleItem
from app.services.catalog_db import (
    catalog_db_available,
    get_all_genres_db,
    get_titles_by_ids_db,
    get_total_count_db,
    search_catalog_db,
)

_BASE_DATA_DIR = (Path(__file__).resolve().parent.parent / "data").resolve()
DATA_PATH = (_BASE_DATA_DIR / "mx_demo_catalog.json").resolve()
if DATA_PATH.parent != _BASE_DATA_DIR:
    raise RuntimeError("Ruta de catálogo demo fuera del directorio permitido.")


@lru_cache(maxsize=1)
def get_all_demo_titles() -> list[TitleItem]:
    """Load, schema-validate, and cache the curated offline flagship catalog."""
    raw_items = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    if not isinstance(raw_items, list):
        raise ValueError("El catálogo demo debe ser una lista JSON válida.")
    return [TitleItem.model_validate(item) for item in raw_items]


def get_demo_title_map() -> dict[str, TitleItem]:
    """Return a mapping of title ID -> TitleItem for fast lookup."""
    return {item.id: item for item in get_all_demo_titles()}


def get_demo_titles_by_ids(title_ids: list[str]) -> dict[str, TitleItem]:
    """Resolve title IDs from SQLite FTS5 catalog when available, with JSON fallback."""
    if not title_ids:
        return {}
    if catalog_db_available():
        return get_titles_by_ids_db(title_ids)
    demo_map = get_demo_title_map()
    return {tid: demo_map[tid] for tid in title_ids if tid in demo_map}


def get_demo_catalog_count() -> int:
    """Return total number of titles available in the local catalog."""
    if catalog_db_available():
        return get_total_count_db()
    return len(get_all_demo_titles())


def search_demo_titles_with_total(
    query: str,
    media_type: MediaTypeFilter = "all",
    limit: int = 15,
    offset: int = 0,
) -> tuple[list[TitleItem], int]:
    """Search local catalog with pagination, preferring SQLite FTS5 when available."""
    if catalog_db_available():
        return search_catalog_db(query, media_type=media_type, limit=limit, offset=offset)

    q = query.strip().lower()
    items = get_all_demo_titles()

    if media_type != "all":
        items = [item for item in items if item.media_type == media_type]

    if not q:
        return items[offset : offset + limit], len(items)

    scored: list[tuple[int, TitleItem]] = []
    for item in items:
        title_l = item.title.lower()
        orig_l = item.original_title.lower()
        director_l = item.director.lower()
        cast_l = " ".join(item.cast).lower()
        genres_l = " ".join(item.genres).lower()
        keywords_l = " ".join(item.keywords).lower()

        if title_l.startswith(q) or orig_l.startswith(q):
            scored.append((3, item))
        elif q in title_l or q in orig_l or q in director_l or q in cast_l:
            scored.append((2, item))
        elif q in genres_l or q in keywords_l or q in item.overview.lower():
            scored.append((1, item))

    scored.sort(key=lambda pair: (-pair[0], -pair[1].rating))
    return [item for _, item in scored[offset : offset + limit]], len(scored)


def search_demo_titles(
    query: str,
    media_type: MediaTypeFilter = "all",
    limit: int = 15,
    offset: int = 0,
) -> list[TitleItem]:
    """Case-insensitive search across titles, credits, genres, keywords, and overview."""
    results, _ = search_demo_titles_with_total(
        query,
        media_type=media_type,
        limit=limit,
        offset=offset,
    )
    return results


@lru_cache(maxsize=1)
def get_all_genres() -> list[str]:
    """Return sorted unique list of genres present in the catalog."""
    if catalog_db_available():
        return get_all_genres_db()
    genres: set[str] = set()
    for item in get_all_demo_titles():
        genres.update(item.genres)
    return sorted(genres)
