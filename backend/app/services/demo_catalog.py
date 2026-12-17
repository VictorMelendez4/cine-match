import json
from functools import lru_cache
from pathlib import Path

from app.models.schemas import MediaTypeFilter, TitleItem

_BASE_DATA_DIR = (Path(__file__).resolve().parent.parent / "data").resolve()
DATA_PATH = (_BASE_DATA_DIR / "mx_demo_catalog.json").resolve()
if DATA_PATH.parent != _BASE_DATA_DIR:
    raise RuntimeError("Ruta de catálogo demo fuera del directorio permitido.")


@lru_cache(maxsize=1)
def get_all_demo_titles() -> list[TitleItem]:
    """Load, schema-validate, and cache the curated offline Mexico streaming catalog."""
    raw_items = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    if not isinstance(raw_items, list):
        raise ValueError("El catálogo demo debe ser una lista JSON válida.")
    return [TitleItem.model_validate(item) for item in raw_items]


def get_demo_title_map() -> dict[str, TitleItem]:
    """Return a mapping of title ID -> TitleItem for fast lookup."""
    return {item.id: item for item in get_all_demo_titles()}


def search_demo_titles(
    query: str,
    media_type: MediaTypeFilter = "all",
    limit: int = 15,
) -> list[TitleItem]:
    """Case-insensitive substring search across titles, credits, genres, keywords, and overview."""
    q = query.strip().lower()
    items = get_all_demo_titles()

    if media_type != "all":
        items = [item for item in items if item.media_type == media_type]

    if not q:
        return items[:limit]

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
    return [item for _, item in scored[:limit]]


def get_all_genres() -> list[str]:
    """Return sorted unique list of genres present in the catalog."""
    genres: set[str] = set()
    for item in get_all_demo_titles():
        genres.update(item.genres)
    return sorted(genres)
