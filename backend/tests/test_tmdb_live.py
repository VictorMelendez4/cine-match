"""Tests for live TMDB client caching, concurrency, unverified-ID skipping, and home_feed integration."""

from __future__ import annotations

import asyncio
import os
import socket
from typing import Any

import httpx
import pytest

from app import main as app_main
from app.services import catalog_db
from app.services.embeddings import EmbeddingEngine
from app.services.home_feed import build_home_feed, pick_solo_title
from app.services.tmdb_client import TMDBCatalogClient
from tests.test_recommender import _deterministic_encoder


def _make_detail_payload(tmdb_id: int, title: str, *, media_type: str = "movie") -> dict[str, Any]:
    if media_type == "tv":
        return {
            "id": tmdb_id,
            "name": title,
            "original_name": title,
            "first_air_date": "2024-02-10",
            "episode_run_time": [48],
            "genres": [{"name": "Drama"}],
            "overview": f"Serie en vivo: {title}",
            "keywords": {"results": [{"name": "suspenso"}]},
            "created_by": [{"name": "Showrunner Uno"}],
            "credits": {"cast": [{"name": "Actor Uno"}], "crew": []},
            "original_language": "es",
            "vote_average": 8.4,
            "poster_path": f"/poster_{tmdb_id}.jpg",
            "watch/providers": {"results": {"MX": {"flatrate": [{"provider_id": 8}]}}},
        }
    return {
        "id": tmdb_id,
        "title": title,
        "original_title": title,
        "release_date": "2024-03-15",
        "runtime": 102,
        "genres": [{"name": "Comedia"}, {"name": "Drama"}],
        "overview": f"Película en vivo: {title}",
        "keywords": {"keywords": [{"name": "ligera"}]},
        "credits": {
            "cast": [{"name": "Actriz Principal"}],
            "crew": [{"job": "Director", "name": "Directora Ejemplo"}],
        },
        "original_language": "es",
        "vote_average": 8.5,
        "poster_path": f"/poster_{tmdb_id}.jpg",
        "watch/providers": {"results": {"MX": {"flatrate": [{"provider_id": 8}]}}},
    }


def _ok_json(url: str, payload: dict[str, Any], status_code: int = 200) -> httpx.Response:
    return httpx.Response(
        status_code,
        json=payload,
        request=httpx.Request("GET", url),
    )


def _mock_public_dns(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *_args, **_kwargs: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("13.224.0.1", 443))],
    )


async def test_tmdb_detail_cache_ttl_lru_and_semaphore_concurrency(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(app_main.settings, "demo_mode", False)
    _mock_public_dns(monkeypatch)
    tmdb = TMDBCatalogClient(api_key="test-live-key")
    tmdb._detail_cache_max = 3
    tmdb._detail_cache_ttl = 60.0
    http_client = tmdb._get_client()

    calls: list[str] = []
    in_flight = 0
    max_in_flight = 0

    async def fake_get(url: str, **_kwargs: Any) -> httpx.Response:
        nonlocal in_flight, max_in_flight
        in_flight += 1
        max_in_flight = max(max_in_flight, in_flight)
        try:
            await asyncio.sleep(0.01)
            calls.append(url)
            tid = int(url.rstrip("/").split("/")[-1])
            return _ok_json(url, _make_detail_payload(tid, f"Title {tid}"))
        finally:
            in_flight -= 1

    monkeypatch.setattr(http_client, "get", fake_get)

    # First batch of 10 distinct IDs: runs concurrently but bounded by Semaphore(6)
    targets = [("movie", 5000 + i) for i in range(10)]
    base = await tmdb._validated_base_url()
    items = await tmdb._fetch_details_batch(targets, region="MX", base_url=base, client=http_client)
    assert len(items) == 10
    assert 2 <= max_in_flight <= 6
    assert len(calls) == 10
    # LRU bound honored (max=3)
    assert len(tmdb._detail_cache) == 3

    # Repeated fetch for one of the cached 3 IDs makes ZERO extra HTTP calls
    cached_id = 5009
    cached_item = await tmdb._fetch_title_details("movie", cached_id, region="MX", base_url=base, client=http_client)
    assert cached_item is not None
    assert len(calls) == 10

    # Expired entry triggers fresh fetch
    key = ("movie", cached_id, "MX")
    _, item_obj = tmdb._detail_cache[key]
    tmdb._detail_cache[key] = (0.0, item_obj)
    refreshed = await tmdb._fetch_title_details("movie", cached_id, region="MX", base_url=base, client=http_client)
    assert refreshed is not None
    assert len(calls) == 11

    await tmdb.aclose()


async def test_tmdb_skips_unverified_synthetic_ids_for_recommendations(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(app_main.settings, "demo_mode", False)
    _mock_public_dns(monkeypatch)
    monkeypatch.setattr(catalog_db, "get_unverified_tmdb_ids", lambda: {"movie:7463560", "tv:2001124"}, raising=False)

    tmdb = TMDBCatalogClient(api_key="test-live-key")
    http_client = tmdb._get_client()
    requested_urls: list[str] = []

    async def fake_get(url: str, **_kwargs: Any) -> httpx.Response:
        requested_urls.append(url)
        if url.endswith("/discover/movie"):
            return _ok_json(url, {"results": [{"id": 9101}]})
        if url.endswith("/movie/27205/recommendations"):
            return _ok_json(url, {"results": [{"id": 9102}]})
        if "/movie/" in url:
            tid = int(url.rstrip("/").split("/")[-1])
            return _ok_json(url, _make_detail_payload(tid, f"Live {tid}"))
        return _ok_json(url, {}, status_code=404)

    monkeypatch.setattr(http_client, "get", fake_get)

    pool, mode = await tmdb.get_candidate_pool(
        selected_platforms=["netflix"],
        media_type="movie",
        region="MX",
        seed_title_ids=["movie:7463560", "movie:27205"],
    )
    assert mode == "tmdb"
    assert not any("7463560" in u for u in requested_urls)
    assert any("/movie/27205/recommendations" in u for u in requested_urls)
    assert any(it.id == "movie:9102" for it in pool)

    await tmdb.aclose()


async def test_home_feed_and_solo_pick_live_tmdb_and_safe_fallback(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    engine = EmbeddingEngine(encoder_fn=_deterministic_encoder)

    # 1. With DEMO_MODE=True (or no key), degrades cleanly to catalog.db
    monkeypatch.setattr(app_main.settings, "demo_mode", True)
    demo_client = TMDBCatalogClient(api_key="")
    demo_home = await build_home_feed(
        region="MX",
        selected_platforms=["netflix", "max"],
        favorite_items=[],
        excluded_ids=set(),
        engine=engine,
        catalog_client=demo_client,
    )
    assert demo_home.hero is not None
    assert len(demo_home.rows) >= 1

    # 2. With live TMDB active, trending/discover titles surface in HomeFeed & SoloPick
    monkeypatch.setattr(app_main.settings, "demo_mode", False)
    _mock_public_dns(monkeypatch)
    live_client = TMDBCatalogClient(api_key="test-live-key")
    http_client = live_client._get_client()

    async def fake_live_get(url: str, **_kwargs: Any) -> httpx.Response:
        if url.endswith("/trending/all/week"):
            return _ok_json(
                url,
                {"results": [{"id": 99001, "media_type": "movie"}, {"id": 99002, "media_type": "tv"}]},
            )
        if url.endswith("/discover/movie"):
            return _ok_json(url, {"results": [{"id": 99003}]})
        if url.endswith("/discover/tv"):
            return _ok_json(url, {"results": [{"id": 99004}]})
        if "/movie/" in url:
            tid = int(url.rstrip("/").split("/")[-1])
            return _ok_json(url, _make_detail_payload(tid, f"Live Movie {tid}", media_type="movie"))
        if "/tv/" in url:
            tid = int(url.rstrip("/").split("/")[-1])
            return _ok_json(url, _make_detail_payload(tid, f"Live TV {tid}", media_type="tv"))
        return _ok_json(url, {}, status_code=404)

    monkeypatch.setattr(http_client, "get", fake_live_get)

    live_home = await build_home_feed(
        region="MX",
        selected_platforms=["netflix"],
        favorite_items=[],
        excluded_ids=set(),
        engine=engine,
        catalog_client=live_client,
    )
    all_home_ids = {live_home.hero.id if live_home.hero else ""} | {
        it.id for row in live_home.rows for it in row.items
    }
    assert any(tid.startswith(("movie:9900", "tv:9900")) for tid in all_home_ids)

    live_solo = await pick_solo_title(
        region="MX",
        selected_platforms=["netflix"],
        favorite_items=[],
        excluded_ids=set(),
        engine=engine,
        catalog_client=live_client,
    )
    assert live_solo.item is not None

    # 3. On TMDB network failure/timeout, degrades cleanly to local catalog without raising
    async def failing_get(*_args: Any, **_kwargs: Any) -> httpx.Response:
        raise httpx.ReadTimeout("timeout")

    monkeypatch.setattr(http_client, "get", failing_get)
    fallback_home = await build_home_feed(
        region="MX",
        selected_platforms=["netflix"],
        favorite_items=[],
        excluded_ids=set(),
        engine=engine,
        catalog_client=live_client,
    )
    assert fallback_home.hero is not None
    assert len(fallback_home.rows) >= 1

    await live_client.aclose()


@pytest.mark.skipif(not os.getenv("TMDB_API_KEY"), reason="TMDB_API_KEY not configured")
async def test_tmdb_live_smoke_when_api_key_present(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(app_main.settings, "demo_mode", False)
    live = TMDBCatalogClient(api_key=os.environ["TMDB_API_KEY"])
    try:
        items, mode = await live.search_titles("Inception", region="MX", limit=5)
        assert mode == "tmdb"
        assert len(items) >= 1
    finally:
        await live.aclose()
