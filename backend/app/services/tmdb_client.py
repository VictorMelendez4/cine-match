from typing import Any

import httpx

from app.config import settings
from app.models.schemas import MediaTypeFilter, PlatformId, TitleItem
from app.services.demo_catalog import get_all_demo_titles, get_demo_title_map, search_demo_titles

# TMDB Watch Provider IDs for Mexico (MX)
# Reference: https://developer.themoviedb.org/reference/watch-providers-movie-list
TMDB_MX_PROVIDER_MAP: dict[int, PlatformId] = {
    8: "netflix",
    1796: "netflix",  # Netflix Basic with Ads
    119: "prime",
    1899: "max",
    384: "max",  # Legacy HBO Max ID
    337: "disney",
    350: "apple_tv",
    2: "apple_tv",
}

PLATFORM_TO_TMDB_IDS: dict[PlatformId, list[int]] = {
    "netflix": [8],
    "prime": [119],
    "max": [1899, 384],
    "disney": [337],
    "apple_tv": [350],
}

TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/w500"


def map_tmdb_providers_mx(provider_payload: dict[str, Any]) -> list[PlatformId]:
    """Extract supported Mexico flatrate streaming platforms from TMDB watch/providers payload."""
    mx_data = provider_payload.get("results", {}).get(settings.watch_region, {})
    flatrate = mx_data.get("flatrate", [])
    platforms: list[PlatformId] = []
    for entry in flatrate:
        pid = entry.get("provider_id")
        if pid in TMDB_MX_PROVIDER_MAP:
            mapped = TMDB_MX_PROVIDER_MAP[pid]
            if mapped not in platforms:
                platforms.append(mapped)
    return platforms


class TMDBCatalogClient:
    """Fetches titles and Mexico streaming availability from TMDB API with offline demo fallback."""

    def __init__(self, api_key: str | None = None) -> None:
        self.api_key = (api_key if api_key is not None else settings.tmdb_api_key).strip()

    @property
    def use_demo(self) -> bool:
        return settings.demo_mode or not self.api_key

    async def search_titles(
        self,
        query: str,
        media_type: MediaTypeFilter = "all",
        limit: int = 15,
    ) -> tuple[list[TitleItem], str]:
        """Search titles via TMDB API or offline demo catalog. Returns (results, mode)."""
        if self.use_demo:
            return search_demo_titles(query, media_type=media_type, limit=limit), "demo"

        if not query.strip():
            return search_demo_titles("", media_type=media_type, limit=limit), "tmdb"

        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(
                    f"{settings.tmdb_base_url}/search/multi",
                    params={
                        "api_key": self.api_key,
                        "query": query,
                        "language": "es-MX",
                        "include_adult": "false",
                    },
                )
                resp.raise_for_status()
                data = resp.json()

            items: list[TitleItem] = []
            for raw in data.get("results", []):
                mtype = raw.get("media_type")
                if mtype not in ("movie", "tv"):
                    continue
                if media_type != "all" and mtype != media_type:
                    continue
                item = await self._fetch_title_details(mtype, raw["id"])
                if item is not None:
                    items.append(item)
                if len(items) >= limit:
                    break
            return items, "tmdb"
        except Exception:
            return search_demo_titles(query, media_type=media_type, limit=limit), "demo"

    async def get_titles_by_ids(self, title_ids: list[str]) -> dict[str, TitleItem]:
        """Resolve title IDs (format 'movie:123' or 'tv:456') from demo cache or TMDB."""
        demo_map = get_demo_title_map()
        resolved: dict[str, TitleItem] = {}

        for tid in title_ids:
            if tid in demo_map:
                resolved[tid] = demo_map[tid]
                continue
            if not self.use_demo and ":" in tid:
                mtype, raw_id = tid.split(":", 1)
                if mtype in ("movie", "tv") and raw_id.isdigit():
                    item = await self._fetch_title_details(mtype, int(raw_id))
                    if item is not None:
                        resolved[tid] = item
        return resolved

    async def get_candidate_pool(
        self,
        selected_platforms: list[PlatformId],
        media_type: MediaTypeFilter = "all",
    ) -> tuple[list[TitleItem], str]:
        """Fetch candidate titles available on MX platforms (TMDB discover + demo catalog)."""
        demo_items = get_all_demo_titles()
        if self.use_demo:
            return demo_items, "demo"

        tmdb_provider_ids: list[str] = []
        for plat in selected_platforms:
            tmdb_provider_ids.extend(str(pid) for pid in PLATFORM_TO_TMDB_IDS.get(plat, []))
        provider_pipe = "|".join(tmdb_provider_ids)

        candidates: dict[str, TitleItem] = {item.id: item for item in demo_items}
        types_to_fetch = ["movie", "tv"] if media_type == "all" else [media_type]

        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                for mtype in types_to_fetch:
                    resp = await client.get(
                        f"{settings.tmdb_base_url}/discover/{mtype}",
                        params={
                            "api_key": self.api_key,
                            "language": "es-MX",
                            "watch_region": settings.watch_region,
                            "with_watch_providers": provider_pipe,
                            "sort_by": "popularity.desc",
                            "vote_count.gte": 200,
                            "page": 1,
                        },
                    )
                    resp.raise_for_status()
                    for raw in resp.json().get("results", [])[:15]:
                        tid = f"{mtype}:{raw['id']}"
                        if tid not in candidates:
                            detail = await self._fetch_title_details(mtype, raw["id"])
                            if detail is not None:
                                candidates[tid] = detail
            return list(candidates.values()), "tmdb"
        except Exception:
            return demo_items, "demo"

    async def _fetch_title_details(self, media_type: str, tmdb_id: int) -> TitleItem | None:
        """Fetch full TMDB details + Mexico watch providers for a single movie or series."""
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(
                    f"{settings.tmdb_base_url}/{media_type}/{tmdb_id}",
                    params={
                        "api_key": self.api_key,
                        "language": "es-MX",
                        "append_to_response": "watch/providers,keywords",
                    },
                )
                resp.raise_for_status()
                data = resp.json()
        except Exception:
            return None

        title = data.get("title") or data.get("name") or "Sin título"
        original_title = data.get("original_title") or data.get("original_name") or title
        release_date = data.get("release_date") or data.get("first_air_date") or "2020-01-01"
        year = int(release_date[:4]) if release_date[:4].isdigit() else 2020

        if media_type == "movie":
            runtime = int(data.get("runtime") or 110)
        else:
            ep_runtimes = data.get("episode_run_time") or []
            runtime = int(ep_runtimes[0]) if ep_runtimes else 45

        genres = [g["name"] for g in data.get("genres", []) if g.get("name")]
        kw_block = data.get("keywords", {})
        kw_list = kw_block.get("keywords") or kw_block.get("results") or []
        keywords = [k["name"] for k in kw_list[:8] if k.get("name")]

        poster_path = data.get("poster_path")
        poster_url = f"{TMDB_IMAGE_BASE}{poster_path}" if poster_path else ""
        platforms_mx = map_tmdb_providers_mx(data.get("watch/providers", {}))

        return TitleItem(
            id=f"{media_type}:{tmdb_id}",
            tmdb_id=tmdb_id,
            title=title,
            original_title=original_title,
            media_type="movie" if media_type == "movie" else "tv",
            year=year,
            runtime_minutes=max(1, runtime),
            genres=genres or ["Drama"],
            overview=data.get("overview") or "",
            keywords=keywords,
            rating=round(float(data.get("vote_average") or 7.0), 1),
            poster_url=poster_url,
            platforms_mx=platforms_mx,
        )
