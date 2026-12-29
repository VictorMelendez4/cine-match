import asyncio
import time
from collections import OrderedDict
from contextvars import ContextVar
from typing import Any

import httpx

from app.config import settings
from app.models.schemas import (
    REGION_PLATFORMS,
    SUPPORTED_PLATFORMS,
    TITLE_ID_RE,
    MediaTypeFilter,
    PlatformId,
    RegionCode,
    TitleItem,
)
from app.services import catalog_db
from app.services.catalog_db import catalog_db_available, get_candidate_pool_db
from app.services.demo_catalog import (
    get_all_demo_titles,
    get_demo_titles_by_ids,
    search_demo_titles_with_total,
)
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
_LAST_SEARCH_TOTAL: ContextVar[int | None] = ContextVar("_last_search_total", default=None)

_CANONICAL_GENRE_MAP: dict[str, tuple[str, ...]] = {
    "action": ("Acción",),
    "acción": ("Acción",),
    "adventure": ("Aventura",),
    "aventura": ("Aventura",),
    "action & adventure": ("Acción", "Aventura"),
    "animation": ("Animación",),
    "animación": ("Animación",),
    "comedy": ("Comedia",),
    "comedia": ("Comedia",),
    "crime": ("Crimen",),
    "crimen": ("Crimen",),
    "documentary": ("Documental",),
    "documental": ("Documental",),
    "drama": ("Drama",),
    "family": ("Familia",),
    "familia": ("Familia",),
    "kids": ("Familia",),
    "fantasy": ("Fantasía",),
    "fantasía": ("Fantasía",),
    "history": ("Historia",),
    "historia": ("Historia",),
    "horror": ("Terror",),
    "terror": ("Terror",),
    "music": ("Música",),
    "música": ("Música",),
    "mystery": ("Misterio",),
    "misterio": ("Misterio",),
    "romance": ("Romance",),
    "science fiction": ("Ciencia ficción",),
    "ciencia ficción": ("Ciencia ficción",),
    "sci-fi & fantasy": ("Ciencia ficción", "Fantasía"),
    "thriller": ("Thriller",),
    "suspense": ("Thriller",),
    "war": ("Bélica",),
    "bélica": ("Bélica",),
    "war & politics": ("Bélica", "Drama"),
    "western": ("Western",),
}


def normalize_tmdb_genres(raw_genres: list[str]) -> list[str]:
    """Normalize TMDB genres (EN/ES/TV-compound) into canonical Spanish labels."""
    out: list[str] = []
    seen: set[str] = set()
    for name in raw_genres:
        cleaned = name.strip()
        if not cleaned:
            continue
        mapped = _CANONICAL_GENRE_MAP.get(cleaned.lower(), (cleaned,))
        for label in mapped:
            if label not in seen:
                seen.add(label)
                out.append(label)
    return out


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
        self._detail_cache: OrderedDict[tuple[str, int, str], tuple[float, TitleItem]] = OrderedDict()
        self._detail_cache_max = 1024
        self._detail_cache_ttl = 900.0
        self._detail_semaphore = asyncio.Semaphore(6)
        self._trending_cache: OrderedDict[tuple[RegionCode, frozenset[PlatformId], int], tuple[float, list[TitleItem]]] = OrderedDict()
        self._trending_cache_max = 64
        self._trending_cache_ttl = 600.0
        self._inflight_details: dict[tuple[str, int, str], asyncio.Future[TitleItem | None]] = {}
        self._validated_base_cache: tuple[float, str] | None = None
        self._circuit_open_until: float = 0.0
        self._consecutive_failures: int = 0

    @property
    def use_demo(self) -> bool:
        return settings.demo_mode or not self.api_key

    @property
    def _is_bearer_token(self) -> bool:
        return "." in self.api_key and len(self.api_key) > 60

    def _auth_params(self, params: dict[str, Any]) -> dict[str, Any]:
        if self._is_bearer_token:
            return params
        return {"api_key": self.api_key, **params}

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            headers = {"Accept": "application/json"}
            if self._is_bearer_token:
                headers["Authorization"] = f"Bearer {self.api_key}"
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(connect=3.0, read=5.0, write=5.0, pool=5.0),
                follow_redirects=False,
                headers=headers,
                limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
            )
        return self._client

    async def aclose(self) -> None:
        """Close the shared HTTP client cleanly on application shutdown."""
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()
            self._client = None

    async def _validated_base_url(self) -> str:
        now = time.monotonic()
        if self._validated_base_cache is not None and now < self._validated_base_cache[0]:
            return self._validated_base_cache[1]
        validated = await asyncio.to_thread(
            validate_outbound_url,
            settings.tmdb_base_url,
            ALLOWED_TMDB_API_HOSTS,
            True,
        )
        self._validated_base_cache = (now + 60.0, validated)
        return validated

    def _is_circuit_open(self) -> bool:
        return time.monotonic() < self._circuit_open_until

    def _record_upstream_success(self) -> None:
        self._consecutive_failures = 0

    def _record_upstream_failure(self, status_code: int | None = None, retry_after: str | None = None) -> None:
        if status_code == 429:
            delay = 30.0
            if retry_after and retry_after.strip().isdigit():
                delay = min(60.0, max(5.0, float(retry_after.strip())))
            self._circuit_open_until = time.monotonic() + delay
            return
        self._consecutive_failures += 1
        if self._consecutive_failures >= 3:
            self._circuit_open_until = time.monotonic() + 30.0
            self._consecutive_failures = 0

    async def search_titles(
        self,
        query: str,
        media_type: MediaTypeFilter = "all",
        limit: int = 15,
        region: RegionCode = "MX",
        offset: int = 0,
    ) -> tuple[list[TitleItem], str]:
        """Search titles via TMDB API or local FTS5 catalog. Returns (results, mode)."""
        results, mode, total = await self.search_titles_paginated(
            query,
            media_type=media_type,
            limit=limit,
            region=region,
            offset=offset,
        )
        _LAST_SEARCH_TOTAL.set(total)
        return results, mode

    @staticmethod
    def get_last_search_total(fallback: int = 0) -> int:
        val = _LAST_SEARCH_TOTAL.get()
        return val if val is not None else fallback

    async def search_titles_paginated(
        self,
        query: str,
        media_type: MediaTypeFilter = "all",
        limit: int = 15,
        region: RegionCode = "MX",
        offset: int = 0,
    ) -> tuple[list[TitleItem], str, int]:
        """Search titles via TMDB API or local FTS5 catalog with pagination."""
        region_set = set(REGION_PLATFORMS.get(region, tuple(SUPPORTED_PLATFORMS.keys())))

        def _filter_region_platforms(items: list[TitleItem]) -> list[TitleItem]:
            return [
                it.model_copy(
                    update={"platforms_mx": [p for p in it.platforms_mx if p in region_set]}
                )
                for it in items
            ]

        if self.use_demo or self._is_circuit_open():
            results, total = search_demo_titles_with_total(
                query,
                media_type=media_type,
                limit=limit,
                offset=offset,
            )
            return _filter_region_platforms(results), "demo", total

        if not query.strip():
            results, total = search_demo_titles_with_total(
                "",
                media_type=media_type,
                limit=limit,
                offset=offset,
            )
            return _filter_region_platforms(results), "tmdb", total

        language = REGION_LANGUAGE_MAP.get(region, "es-MX")
        tmdb_page = (max(0, offset) // 20) + 1
        start_in_page = max(0, offset) % 20
        try:
            base_url = await self._validated_base_url()
            client = self._get_client()
            raw_candidates: list[tuple[str, int]] = []
            total_results = 0
            total_pages = 1
            cur_page = tmdb_page
            needed = start_in_page + max(1, limit)
            while len(raw_candidates) < needed and cur_page <= total_pages and cur_page <= tmdb_page + 1:
                resp = await client.get(
                    f"{base_url}/search/multi",
                    params=self._auth_params(
                        {
                            "query": query,
                            "language": language,
                            "include_adult": "false",
                            "page": cur_page,
                        }
                    ),
                )
                if getattr(resp, "status_code", None) == 429:
                    self._record_upstream_failure(429, resp.headers.get("Retry-After"))
                    raise httpx.HTTPStatusError(
                        "TMDB rate limit", request=resp.request, response=resp
                    )
                resp.raise_for_status()
                self._record_upstream_success()
                data = resp.json()
                total_results = max(total_results, int(data.get("total_results") or 0))
                total_pages = max(total_pages, int(data.get("total_pages") or 1))
                for raw in data.get("results", []):
                    mtype = raw.get("media_type")
                    raw_id = raw.get("id")
                    if mtype not in ("movie", "tv") or not _is_valid_tmdb_id(raw_id):
                        continue
                    if media_type != "all" and mtype != media_type:
                        continue
                    raw_candidates.append((mtype, int(raw_id)))
                cur_page += 1
            targets = raw_candidates[start_in_page : start_in_page + limit]
            items = await self._fetch_details_batch(
                targets,
                region=region,
                base_url=base_url,
                client=client,
            )
            return items, "tmdb", max(total_results, offset + len(items))
        except Exception as exc:
            status = exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else None
            retry_after = (
                exc.response.headers.get("Retry-After")
                if isinstance(exc, httpx.HTTPStatusError)
                else None
            )
            if status != 429:
                self._record_upstream_failure(status, retry_after)
            results, total = search_demo_titles_with_total(
                query,
                media_type=media_type,
                limit=limit,
                offset=offset,
            )
            return _filter_region_platforms(results), "demo", total

    async def get_titles_by_ids(
        self,
        title_ids: list[str],
        region: RegionCode = "MX",
    ) -> dict[str, TitleItem]:
        """Resolve title IDs (format 'movie:123' or 'tv:456') from local DB or TMDB."""
        resolved: dict[str, TitleItem] = get_demo_titles_by_ids(title_ids)
        missing_for_tmdb: list[tuple[str, str, int]] = []

        for tid in title_ids:
            if tid in resolved:
                continue
            if not self.use_demo and TITLE_ID_RE.fullmatch(tid):
                mtype, raw_id = tid.split(":", 1)
                missing_for_tmdb.append((tid, mtype, int(raw_id)))

        if missing_for_tmdb:
            try:
                base_url = await self._validated_base_url()
                client = self._get_client()
                fetched = await self._fetch_details_batch(
                    [(mtype, tmdb_id) for _, mtype, tmdb_id in missing_for_tmdb],
                    region=region,
                    base_url=base_url,
                    client=client,
                )
                for item in fetched:
                    resolved[item.id] = item
            except Exception:
                return resolved

        return resolved

    async def get_candidate_pool(
        self,
        selected_platforms: list[PlatformId],
        media_type: MediaTypeFilter = "all",
        region: RegionCode = "MX",
        seed_title_ids: list[str] | None = None,
        *,
        excluded_ids: set[str] | None = None,
        avoided_genres: set[str] | None = None,
        effective_max_runtime: int | None = None,
        favorite_genres: set[str] | None = None,
    ) -> tuple[list[TitleItem], str]:
        """Fetch candidate titles available in the selected region (TMDB discover/recs + local DB)."""
        if catalog_db_available():
            region_platforms = set(REGION_PLATFORMS.get(region, tuple(SUPPORTED_PLATFORMS.keys())))
            demo_items = get_candidate_pool_db(
                excluded_ids=excluded_ids or set(),
                avoided_genres=avoided_genres or set(),
                effective_max_runtime=effective_max_runtime,
                selected_platforms=set(selected_platforms),
                media_type_filter=media_type,
                allowed_region_platforms=region_platforms,
                favorite_genres=favorite_genres or set(),
                limit=240,
            )
        else:
            demo_items = get_all_demo_titles()

        if self.use_demo:
            return demo_items, "demo"

        region_platforms = set(REGION_PLATFORMS.get(region, tuple(SUPPORTED_PLATFORMS.keys())))
        effective_platforms = (set(selected_platforms) & region_platforms) or region_platforms
        tmdb_provider_ids: list[str] = []
        for plat in effective_platforms:
            tmdb_provider_ids.extend(str(pid) for pid in PLATFORM_TO_TMDB_IDS.get(plat, []))
        provider_pipe = "|".join(tmdb_provider_ids)
        language = REGION_LANGUAGE_MAP.get(region, "es-MX")

        if self._is_circuit_open():
            return demo_items, "demo"

        candidates: dict[str, TitleItem] = {item.id: item for item in demo_items}
        types_to_fetch = ["movie", "tv"] if media_type == "all" else [media_type]

        try:
            base_url = await self._validated_base_url()
            client = self._get_client()
            discover_targets: list[tuple[str, int]] = []
            for mtype in types_to_fetch:
                resp = await client.get(
                    f"{base_url}/discover/{mtype}",
                    params=self._auth_params(
                        {
                            "language": language,
                            "watch_region": region,
                            "with_watch_providers": provider_pipe,
                            "sort_by": "popularity.desc",
                            "vote_count.gte": 200,
                            "page": 1,
                        }
                    ),
                )
                if resp.status_code == 429:
                    self._record_upstream_failure(429, resp.headers.get("Retry-After"))
                    return demo_items, "demo"
                resp.raise_for_status()
                self._record_upstream_success()
                for raw in resp.json().get("results", [])[:15]:
                    raw_id = raw.get("id")
                    if not _is_valid_tmdb_id(raw_id):
                        continue
                    tid = f"{mtype}:{raw_id}"
                    if tid not in candidates:
                        discover_targets.append((mtype, int(raw_id)))

            for detail in await self._fetch_details_batch(
                discover_targets,
                region=region,
                base_url=base_url,
                client=client,
            ):
                candidates[detail.id] = detail

            # Expand candidate pool in parallel with TMDB recommendations from up to 4 verified favorites
            unverified_ids: set[str] = getattr(catalog_db, "get_unverified_tmdb_ids", lambda: set())()
            valid_seeds: list[tuple[str, str]] = []
            for seed_tid in seed_title_ids or []:
                if seed_tid in unverified_ids or not TITLE_ID_RE.fullmatch(seed_tid):
                    continue
                seed_mtype, raw_seed_id = seed_tid.split(":", 1)
                if media_type != "all" and seed_mtype != media_type:
                    continue
                valid_seeds.append((seed_mtype, raw_seed_id))
                if len(valid_seeds) >= 4:
                    break

            rec_targets: list[tuple[str, int]] = []
            if valid_seeds and not self._is_circuit_open():
                rec_responses = await asyncio.gather(
                    *(
                        client.get(
                            f"{base_url}/{seed_mtype}/{raw_seed_id}/recommendations",
                            params=self._auth_params({"language": language, "page": 1}),
                        )
                        for seed_mtype, raw_seed_id in valid_seeds
                    ),
                    return_exceptions=True,
                )
                for (seed_mtype, _), rec_resp in zip(valid_seeds, rec_responses, strict=True):
                    if isinstance(rec_resp, Exception):
                        continue
                    if rec_resp.status_code == 429:
                        self._record_upstream_failure(429, rec_resp.headers.get("Retry-After"))
                        break
                    if rec_resp.status_code != 200:
                        continue
                    for raw in rec_resp.json().get("results", [])[:6]:
                        raw_id = raw.get("id")
                        if not _is_valid_tmdb_id(raw_id):
                            continue
                        tid = f"{seed_mtype}:{raw_id}"
                        if tid not in candidates:
                            rec_targets.append((seed_mtype, int(raw_id)))
                    if len(rec_targets) >= 18:
                        break

            for detail in await self._fetch_details_batch(
                rec_targets[:18],
                region=region,
                base_url=base_url,
                client=client,
            ):
                candidates[detail.id] = detail

            return list(candidates.values()), "tmdb"
        except Exception:
            self._record_upstream_failure()
            return demo_items, "demo"

    async def get_trending_and_discover(
        self,
        *,
        selected_platforms: list[PlatformId],
        region: RegionCode = "MX",
        limit_per_type: int = 12,
    ) -> tuple[list[TitleItem], str]:
        """Fetch live TMDB trending + regional discover titles with safe demo fallback."""
        if self.use_demo:
            return [], "demo"

        region_set = set(REGION_PLATFORMS.get(region, tuple(SUPPORTED_PLATFORMS.keys())))
        effective_platforms = (set(selected_platforms) & region_set) or region_set
        cache_key = (region, frozenset(effective_platforms), limit_per_type)
        now = time.monotonic()
        cached_trending = self._trending_cache.get(cache_key)
        if cached_trending is not None and now < cached_trending[0]:
            self._trending_cache.move_to_end(cache_key)
            return list(cached_trending[1]), "tmdb"
        if self._is_circuit_open():
            return [], "demo"

        tmdb_provider_ids: list[str] = []
        for plat in effective_platforms:
            tmdb_provider_ids.extend(str(pid) for pid in PLATFORM_TO_TMDB_IDS.get(plat, []))
        provider_pipe = "|".join(tmdb_provider_ids)
        language = REGION_LANGUAGE_MAP.get(region, "es-MX")

        try:
            base_url = await self._validated_base_url()
            client = self._get_client()

            trending_resp, movie_resp, tv_resp = await asyncio.gather(
                client.get(
                    f"{base_url}/trending/all/week",
                    params=self._auth_params({"language": language, "page": 1}),
                ),
                client.get(
                    f"{base_url}/discover/movie",
                    params=self._auth_params(
                        {
                            "language": language,
                            "watch_region": region,
                            "with_watch_providers": provider_pipe,
                            "sort_by": "popularity.desc",
                            "vote_count.gte": 150,
                            "page": 1,
                        }
                    ),
                ),
                client.get(
                    f"{base_url}/discover/tv",
                    params=self._auth_params(
                        {
                            "language": language,
                            "watch_region": region,
                            "with_watch_providers": provider_pipe,
                            "sort_by": "popularity.desc",
                            "vote_count.gte": 100,
                            "page": 1,
                        }
                    ),
                ),
                return_exceptions=True,
            )

            targets: list[tuple[str, int]] = []
            for resp_obj, kind in (
                (trending_resp, "all"),
                (movie_resp, "movie"),
                (tv_resp, "tv"),
            ):
                if isinstance(resp_obj, Exception):
                    continue
                if resp_obj.status_code == 429:
                    self._record_upstream_failure(429, resp_obj.headers.get("Retry-After"))
                    continue
                if resp_obj.status_code != 200:
                    continue
                self._record_upstream_success()
                for raw in resp_obj.json().get("results", [])[:limit_per_type]:
                    mt = raw.get("media_type") if kind == "all" else kind
                    rid = raw.get("id")
                    if mt in ("movie", "tv") and _is_valid_tmdb_id(rid):
                        targets.append((mt, int(rid)))

            detailed = await self._fetch_details_batch(
                targets,
                region=region,
                base_url=base_url,
                client=client,
            )
            regional_items = [
                it
                for it in detailed
                if set(it.platforms_mx) & effective_platforms
            ]
            if regional_items:
                if cache_key not in self._trending_cache and len(self._trending_cache) >= self._trending_cache_max:
                    self._trending_cache.popitem(last=False)
                self._trending_cache[cache_key] = (
                    time.monotonic() + self._trending_cache_ttl,
                    regional_items,
                )
            return regional_items, "tmdb"
        except Exception:
            self._record_upstream_failure()
            return [], "demo"

    async def _fetch_details_batch(
        self,
        targets: list[tuple[str, int]],
        *,
        region: RegionCode,
        base_url: str,
        client: httpx.AsyncClient,
    ) -> list[TitleItem]:
        unique_targets = list(dict.fromkeys(targets))
        if not unique_targets:
            return []
        results = await asyncio.gather(
            *(
                self._fetch_title_details(
                    mtype,
                    tmdb_id,
                    region=region,
                    base_url=base_url,
                    client=client,
                )
                for mtype, tmdb_id in unique_targets
            )
        )
        return [item for item in results if item is not None]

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

        cache_key = (media_type, tmdb_id, region)
        now = time.monotonic()
        cached = self._detail_cache.get(cache_key)
        if cached is not None:
            expires_at, cached_item = cached
            if now < expires_at:
                self._detail_cache.move_to_end(cache_key)
                return cached_item
            self._detail_cache.pop(cache_key, None)

        if self._is_circuit_open():
            return None

        existing_future = self._inflight_details.get(cache_key)
        if existing_future is not None:
            return await asyncio.shield(existing_future)

        loop = asyncio.get_running_loop()
        future: asyncio.Future[TitleItem | None] = loop.create_future()
        self._inflight_details[cache_key] = future
        try:
            result = await self._fetch_title_details_uncached(
                media_type,
                tmdb_id,
                region=region,
                cache_key=cache_key,
                base_url=base_url,
                client=client,
            )
            if not future.done():
                future.set_result(result)
            return result
        except Exception:
            if not future.done():
                future.set_result(None)
            return None
        finally:
            if not future.done():
                future.set_result(None)
            self._inflight_details.pop(cache_key, None)

    async def _fetch_title_details_uncached(
        self,
        media_type: str,
        tmdb_id: int,
        *,
        region: RegionCode,
        cache_key: tuple[str, int, str],
        base_url: str | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> TitleItem | None:
        language = REGION_LANGUAGE_MAP.get(region, "es-MX")
        try:
            async with self._detail_semaphore:
                resolved_base_url = base_url or await self._validated_base_url()
                http_client = client or self._get_client()
                resp = await http_client.get(
                    f"{resolved_base_url}/{media_type}/{tmdb_id}",
                    params=self._auth_params(
                        {
                            "language": language,
                            "append_to_response": "watch/providers,keywords,credits",
                        }
                    ),
                )
                if getattr(resp, "status_code", None) == 429:
                    self._record_upstream_failure(429, resp.headers.get("Retry-After"))
                    return None
                resp.raise_for_status()
                self._record_upstream_success()
                data = resp.json()
        except Exception:
            self._record_upstream_failure()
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
            runtime = next(
                (int(x) for x in ep_runtimes if isinstance(x, (int, float)) and x > 0),
                45,
            )

        raw_genres = [g["name"] for g in data.get("genres", []) if isinstance(g, dict) and g.get("name")]
        genres = normalize_tmdb_genres(raw_genres)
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
            built_item = TitleItem(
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

        if cache_key not in self._detail_cache and len(self._detail_cache) >= self._detail_cache_max:
            self._detail_cache.popitem(last=False)
        elif cache_key in self._detail_cache:
            self._detail_cache.move_to_end(cache_key)
        self._detail_cache[cache_key] = (time.monotonic() + self._detail_cache_ttl, built_item)
        return built_item
