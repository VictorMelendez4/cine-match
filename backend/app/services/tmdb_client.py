import asyncio
from typing import Any

import httpx

from app.config import settings
from app.models.schemas import TITLE_ID_RE, MediaTypeFilter, PlatformId, RegionCode, TitleItem
from app.services.demo_catalog import get_all_demo_titles, get_demo_title_map, search_demo_titles
from app.services.url_safety import (
    ALLOWED_TMDB_API_HOSTS,
    POSTER_PATH_RE,
    is_safe_poster_url,
    validate_outbound_url,
)

# TMDB Watch Provider IDs
# Reference: https://developer.themoviedb.org/reference/watch-providers-movie-list
TMDB_PROVIDER_MAP: dict[int, PlatformId] = {
    8: "netflix",
    1796: "netflix",  # Netflix Basic with Ads
    119: "prime",
    1899: "max",
    384: "max",  # Legacy HBO Max ID
    337: "disney",
    350: "apple_tv",
    2: "apple_tv",
    619: "vix",  # ViX / ViX Premium
    457: "vix",
    531: "paramount",
    283: "crunchyroll",
    11: "mubi",
}

PLATFORM_TO_TMDB_IDS: dict[PlatformId, list[int]] = {
    "netflix": [8],
    "prime": [119],
    "max": [1899, 384],
    "disney": [337],
    "apple_tv": [350],
    "vix": [619, 457],
    "paramount": [531],
    "crunchyroll": [283],
    "mubi": [11],
}

REGION_LANGUAGE_MAP: dict[RegionCode, str] = {
    "MX": "es-MX",
    "CO": "es-MX",
    "AR": "es-MX",
    "CL": "es-MX",
    "PE": "es-MX",
    "ES": "es-ES",
    "US": "en-US",
}

TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/w500"


def map_tmdb_providers_for_region(
    provider_payload: dict[str, Any],
    region: RegionCode = "MX",
) -> list[PlatformId]:
    """Extract supported flatrate streaming platforms for a given TMDB watch region."""
    region_data = provider_payload.get("results", {}).get(region, {})
    flatrate = region_data.get("flatrate", [])
    platforms: list[PlatformId] = []
    for entry in flatrate:
        pid = entry.get("provider_id")
        if pid in TMDB_PROVIDER_MAP:
            mapped = TMDB_PROVIDER_MAP[pid]
            if mapped not in platforms:
                platforms.append(mapped)
    return platforms


def map_tmdb_providers_mx(provider_payload: dict[str, Any]) -> list[PlatformId]:
    """Backward-compatible helper for Mexico watch providers."""
    return map_tmdb_providers_for_region(provider_payload, region="MX")


def _is_valid_tmdb_id(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= 9_999_999_999


class TMDBCatalogClient:
    """Fetches titles and multi-region streaming availability from TMDB API with demo fallback."""

    def __init__(self, api_key: str | None = None) -> None:
        raw_key = api_key if api_key is not None else settings.tmdb_api_key.get_secret_value()
        self.api_key = raw_key.strip()
        self._client: httpx.AsyncClient | None = None

    @property
    def use_demo(self) -> bool:
        return settings.demo_mode or not self.api_key

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(connect=3.0, read=5.0, write=5.0, pool=5.0),
                follow_redirects=False,
                limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
            )
        return self._client

    async def aclose(self) -> None:
        """Close the shared HTTP client cleanly on application shutdown."""
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()
            self._client = None

    async def _validated_base_url(self) -> str:
        return await asyncio.to_thread(
            validate_outbound_url,
            settings.tmdb_base_url,
            ALLOWED_TMDB_API_HOSTS,
            True,
        )

    async def search_titles(
        self,
        query: str,
        media_type: MediaTypeFilter = "all",
        limit: int = 15,
        region: RegionCode = "MX",
    ) -> tuple[list[TitleItem], str]:
        """Search titles via TMDB API or offline curated catalog. Returns (results, mode)."""
        if self.use_demo:
            return search_demo_titles(query, media_type=media_type, limit=limit), "demo"

        if not query.strip():
            return search_demo_titles("", media_type=media_type, limit=limit), "tmdb"

        language = REGION_LANGUAGE_MAP.get(region, "es-MX")
        try:
            base_url = await self._validated_base_url()
            client = self._get_client()
            resp = await client.get(
                f"{base_url}/search/multi",
                params={
                    "api_key": self.api_key,
                    "query": query,
                    "language": language,
                    "include_adult": "false",
                },
            )
            resp.raise_for_status()
            data = resp.json()

            items: list[TitleItem] = []
            for raw in data.get("results", []):
                mtype = raw.get("media_type")
                raw_id = raw.get("id")
                if mtype not in ("movie", "tv") or not _is_valid_tmdb_id(raw_id):
                    continue
                if media_type != "all" and mtype != media_type:
                    continue
                item = await self._fetch_title_details(
                    mtype,
                    int(raw_id),
                    region=region,
                    base_url=base_url,
                    client=client,
                )
                if item is not None:
                    items.append(item)
                if len(items) >= limit:
                    break
            return items, "tmdb"
        except Exception:
            return search_demo_titles(query, media_type=media_type, limit=limit), "demo"

    async def get_titles_by_ids(
        self,
        title_ids: list[str],
        region: RegionCode = "MX",
    ) -> dict[str, TitleItem]:
        """Resolve title IDs (format 'movie:123' or 'tv:456') from demo cache or TMDB."""
        demo_map = get_demo_title_map()
        resolved: dict[str, TitleItem] = {}
        missing_for_tmdb: list[tuple[str, str, int]] = []

        for tid in title_ids:
            if tid in demo_map:
                resolved[tid] = demo_map[tid]
                continue
            if not self.use_demo and TITLE_ID_RE.fullmatch(tid):
                mtype, raw_id = tid.split(":", 1)
                missing_for_tmdb.append((tid, mtype, int(raw_id)))

        if missing_for_tmdb:
            try:
                base_url = await self._validated_base_url()
                client = self._get_client()
                for tid, mtype, tmdb_id in missing_for_tmdb:
                    item = await self._fetch_title_details(
                        mtype,
                        tmdb_id,
                        region=region,
                        base_url=base_url,
                        client=client,
                    )
                    if item is not None:
                        resolved[tid] = item
            except Exception:
                return resolved

        return resolved

    async def get_candidate_pool(
        self,
        selected_platforms: list[PlatformId],
        media_type: MediaTypeFilter = "all",
        region: RegionCode = "MX",
        seed_title_ids: list[str] | None = None,
    ) -> tuple[list[TitleItem], str]:
        """Fetch candidate titles available in the selected region (TMDB discover/recs + demo)."""
        demo_items = get_all_demo_titles()
        if self.use_demo:
            return demo_items, "demo"

        tmdb_provider_ids: list[str] = []
        for plat in selected_platforms:
            tmdb_provider_ids.extend(str(pid) for pid in PLATFORM_TO_TMDB_IDS.get(plat, []))
        provider_pipe = "|".join(tmdb_provider_ids)
        language = REGION_LANGUAGE_MAP.get(region, "es-MX")

        candidates: dict[str, TitleItem] = {item.id: item for item in demo_items}
        types_to_fetch = ["movie", "tv"] if media_type == "all" else [media_type]

        try:
            base_url = await self._validated_base_url()
            client = self._get_client()
            for mtype in types_to_fetch:
                resp = await client.get(
                    f"{base_url}/discover/{mtype}",
                    params={
                        "api_key": self.api_key,
                        "language": language,
                        "watch_region": region,
                        "with_watch_providers": provider_pipe,
                        "sort_by": "popularity.desc",
                        "vote_count.gte": 200,
                        "page": 1,
                    },
                )
                resp.raise_for_status()
                for raw in resp.json().get("results", [])[:15]:
                    raw_id = raw.get("id")
                    if not _is_valid_tmdb_id(raw_id):
                        continue
                    tid = f"{mtype}:{raw_id}"
                    if tid not in candidates:
                        detail = await self._fetch_title_details(
                            mtype,
                            int(raw_id),
                            region=region,
                            base_url=base_url,
                            client=client,
                        )
                        if detail is not None:
                            candidates[tid] = detail

            # Expand candidate pool with TMDB recommendations from up to 3 group favorites
            for seed_tid in (seed_title_ids or [])[:3]:
                if not TITLE_ID_RE.fullmatch(seed_tid):
                    continue
                seed_mtype, raw_seed_id = seed_tid.split(":", 1)
                if media_type != "all" and seed_mtype != media_type:
                    continue
                rec_resp = await client.get(
                    f"{base_url}/{seed_mtype}/{raw_seed_id}/recommendations",
                    params={
                        "api_key": self.api_key,
                        "language": language,
                        "page": 1,
                    },
                )
                if rec_resp.status_code != 200:
                    continue
                for raw in rec_resp.json().get("results", [])[:6]:
                    raw_id = raw.get("id")
                    if not _is_valid_tmdb_id(raw_id):
                        continue
                    tid = f"{seed_mtype}:{raw_id}"
                    if tid not in candidates:
                        detail = await self._fetch_title_details(
                            seed_mtype,
                            int(raw_id),
                            region=region,
                            base_url=base_url,
                            client=client,
                        )
                        if detail is not None:
                            candidates[tid] = detail

            return list(candidates.values()), "tmdb"
        except Exception:
            return demo_items, "demo"

    async def _fetch_title_details(
        self,
        media_type: str,
        tmdb_id: int,
        region: RegionCode = "MX",
        base_url: str | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> TitleItem | None:
        """Fetch full TMDB details, credits, and regional watch providers for a single title."""
        if media_type not in ("movie", "tv") or not _is_valid_tmdb_id(tmdb_id):
            return None

        language = REGION_LANGUAGE_MAP.get(region, "es-MX")
        try:
            resolved_base_url = base_url or await self._validated_base_url()
            http_client = client or self._get_client()
            resp = await http_client.get(
                f"{resolved_base_url}/{media_type}/{tmdb_id}",
                params={
                    "api_key": self.api_key,
                    "language": language,
                    "append_to_response": "watch/providers,keywords,credits",
                },
            )
            resp.raise_for_status()
            data = resp.json()
        except Exception:
            return None

        title = data.get("title") or data.get("name") or "Sin título"
        original_title = data.get("original_title") or data.get("original_name") or title
        release_date = data.get("release_date") or data.get("first_air_date") or "2020-01-01"
        year = int(release_date[:4]) if isinstance(release_date, str) and release_date[:4].isdigit() else 2020
        year = min(max(year, 1888), 2100)

        if media_type == "movie":
            runtime = int(data.get("runtime") or 110)
        else:
            ep_runtimes = data.get("episode_run_time") or []
            runtime = int(ep_runtimes[0]) if ep_runtimes else 45

        genres = [g["name"] for g in data.get("genres", []) if isinstance(g, dict) and g.get("name")]
        kw_block = data.get("keywords", {})
        kw_list = kw_block.get("keywords") or kw_block.get("results") or []
        keywords = [k["name"] for k in kw_list[:8] if isinstance(k, dict) and k.get("name")]

        credits_block = data.get("credits", {})
        crew = credits_block.get("crew", []) if isinstance(credits_block, dict) else []
        cast_raw = credits_block.get("cast", []) if isinstance(credits_block, dict) else []
        director = ""
        for member in crew:
            if isinstance(member, dict) and member.get("job") == "Director" and member.get("name"):
                director = str(member["name"])
                break
        if not director:
            creators = data.get("created_by") or []
            if creators and isinstance(creators[0], dict) and creators[0].get("name"):
                director = str(creators[0]["name"])
        cast = [
            str(person["name"])
            for person in cast_raw[:3]
            if isinstance(person, dict) and person.get("name")
        ]
        original_language = str(data.get("original_language") or "")

        poster_path = data.get("poster_path")
        poster_url = ""
        if isinstance(poster_path, str) and POSTER_PATH_RE.fullmatch(poster_path):
            candidate_poster = f"{TMDB_IMAGE_BASE}{poster_path}"
            if is_safe_poster_url(candidate_poster):
                poster_url = candidate_poster

        platforms_mx = map_tmdb_providers_for_region(data.get("watch/providers", {}), region=region)

        try:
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
                director=director,
                cast=cast,
                mood_tags=[],
                original_language=original_language,
                rating=round(max(0.0, min(10.0, float(data.get("vote_average") or 7.0))), 1),
                poster_url=poster_url,
                platforms_mx=platforms_mx,
            )
        except Exception:
            return None
