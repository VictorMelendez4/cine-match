"""Cinematic home feed & instant solo-pick service backed by SQLite FTS5 + embeddings."""

from __future__ import annotations

import asyncio
import secrets

import numpy as np

from app.models.game_schemas import HomeFeedResponse, HomeRow, SoloPickResponse
from app.models.schemas import (
    REGION_PLATFORMS,
    SUPPORTED_PLATFORMS,
    SUPPORTED_REGIONS,
    MediaTypeFilter,
    MoodId,
    PlatformId,
    RegionCode,
    TitleItem,
)
from app.services.catalog_db import catalog_db_available, get_candidate_pool_db
from app.services.demo_catalog import get_all_demo_titles
from app.services.embeddings import EmbeddingEngine, normalize_vector
from app.services.recommender import (
    _compute_mood_boost,
    _compute_quality_boost,
    get_mood_anchor_vector,
)
from app.services.tmdb_client import TMDBCatalogClient

MOOD_ROW_TITLES: dict[MoodId, str] = {
    "any": "Para hoy",
    "light": "Ligera y divertida",
    "tense": "Tensa e intensa",
    "thoughtful": "Para pensar",
    "epic": "Épica y grandiosa",
    "nostalgic": "Clásicos y nostalgia",
}

MOOD_REASON_LABELS: dict[MoodId, str] = {
    "any": "para hoy",
    "light": "ligera",
    "tense": "tensa",
    "thoughtful": "para pensar",
    "epic": "épica",
    "nostalgic": "clásica",
}


def _order_platforms(
    item: TitleItem,
    selected: set[PlatformId],
    region_set: set[PlatformId],
) -> TitleItem:
    regional = [p for p in item.platforms_mx if p in region_set]
    ordered = [
        *[p for p in regional if p in selected],
        *[p for p in regional if p not in selected],
    ]
    return item.model_copy(update={"platforms_mx": ordered})


def _load_region_pool(
    *,
    region: RegionCode,
    selected_platforms: list[PlatformId],
    excluded_ids: set[str],
    favorite_genres: set[str],
    media_type_filter: MediaTypeFilter = "all",
    limit: int = 240,
) -> list[TitleItem]:
    region_set = set(REGION_PLATFORMS.get(region, tuple(SUPPORTED_PLATFORMS.keys())))
    selected_set = set(selected_platforms) & region_set
    if not selected_set:
        selected_set = region_set

    if catalog_db_available():
        raw = get_candidate_pool_db(
            excluded_ids=excluded_ids,
            avoided_genres=set(),
            effective_max_runtime=None,
            selected_platforms=selected_set,
            media_type_filter=media_type_filter,
            allowed_region_platforms=region_set,
            favorite_genres=favorite_genres,
            limit=limit,
        )
    else:
        raw = [
            it
            for it in get_all_demo_titles()
            if it.id not in excluded_ids
            and (set(it.platforms_mx) & selected_set)
            and (media_type_filter == "all" or it.media_type == media_type_filter)
        ]

    return [_order_platforms(it, selected_set, region_set) for it in raw]


async def _load_merged_region_pool(
    *,
    region: RegionCode,
    selected_platforms: list[PlatformId],
    excluded_ids: set[str],
    favorite_genres: set[str],
    media_type_filter: MediaTypeFilter = "all",
    limit: int = 240,
    catalog_client: TMDBCatalogClient | None = None,
    extra_pool: list[TitleItem] | None = None,
) -> list[TitleItem]:
    local_pool = await asyncio.to_thread(
        _load_region_pool,
        region=region,
        selected_platforms=selected_platforms,
        excluded_ids=excluded_ids,
        favorite_genres=favorite_genres,
        media_type_filter=media_type_filter,
        limit=limit,
    )
    region_set = set(REGION_PLATFORMS.get(region, tuple(SUPPORTED_PLATFORMS.keys())))
    selected_set = (set(selected_platforms) & region_set) or region_set

    live_items: list[TitleItem] = list(extra_pool or [])
    if catalog_client is not None and not catalog_client.use_demo:
        try:
            fetched, _ = await catalog_client.get_trending_and_discover(
                selected_platforms=selected_platforms,
                region=region,
            )
            live_items.extend(fetched)
        except Exception:
            pass

    if not live_items:
        return local_pool

    merged: dict[str, TitleItem] = {}
    for item in live_items:
        if item.id in excluded_ids:
            continue
        if media_type_filter != "all" and item.media_type != media_type_filter:
            continue
        if not (set(item.platforms_mx) & selected_set):
            continue
        merged[item.id] = _order_platforms(item, selected_set, region_set)
    for item in local_pool:
        if item.id not in merged:
            merged[item.id] = item
    return list(merged.values())


def _pick_diverse_items(
    candidates: list[TitleItem],
    *,
    limit: int,
    min_rating: float | None = None,
) -> list[TitleItem]:
    """Select up to `limit` items preferring distinct primary genres for visual variety."""
    filtered = [
        it
        for it in candidates
        if it.poster_url and (min_rating is None or it.rating >= min_rating)
    ]
    if len(filtered) < limit and min_rating is not None:
        existing = {it.id for it in filtered}
        filtered.extend(
            it for it in candidates if it.poster_url and it.id not in existing
        )

    picked: list[TitleItem] = []
    seen_genres: set[str] = set()
    overflow: list[TitleItem] = []

    for it in filtered:
        primary_genre = (it.genres[0].strip().lower() if it.genres else "")
        if primary_genre and primary_genre not in seen_genres:
            picked.append(it)
            seen_genres.add(primary_genre)
            if len(picked) >= limit:
                return picked
        else:
            overflow.append(it)

    for it in overflow:
        picked.append(it)
        if len(picked) >= limit:
            break
    return picked


async def build_home_feed(
    *,
    region: RegionCode,
    selected_platforms: list[PlatformId],
    favorite_items: list[TitleItem],
    excluded_ids: set[str],
    engine: EmbeddingEngine,
    mood: MoodId = "any",
    media_type_filter: MediaTypeFilter = "all",
    catalog_client: TMDBCatalogClient | None = None,
    extra_pool: list[TitleItem] | None = None,
) -> HomeFeedResponse:
    """Build a minimalist Apple TV / MUBI style home feed with rotating Heroes + curated & personalized rows."""
    fav_ids = {f.id for f in favorite_items}
    fav_genres = {g for f in favorite_items for g in f.genres}
    pool = await _load_merged_region_pool(
        region=region,
        selected_platforms=selected_platforms,
        excluded_ids=excluded_ids,
        favorite_genres=fav_genres,
        media_type_filter=media_type_filter,
        limit=240,
        catalog_client=catalog_client,
        extra_pool=extra_pool,
    )
    if not pool:
        return HomeFeedResponse(
            hero=None,
            heroes=[],
            rows=[],
            dna_starter_picks=[],
            region=region,
        )

    # Precompute mood ranking when a specific mood is active
    mood_boosts: dict[str, float] = {}
    mood_ranked: list[TitleItem] = []
    embed_cache: dict[str, np.ndarray] = {}

    if mood != "any":
        mood_slice = pool[:140]
        embed_cache = await engine.aembed_titles([*favorite_items, *mood_slice])
        mood_vec = await asyncio.to_thread(get_mood_anchor_vector, engine, mood)
        scored_mood: list[tuple[float, float, TitleItem]] = []
        for it in mood_slice:
            boost = _compute_mood_boost(
                it,
                mood,
                item_vec=embed_cache.get(it.id),
                mood_vec=mood_vec,
            )
            mood_boosts[it.id] = boost
            total = boost + _compute_quality_boost(it)
            scored_mood.append((total, boost, it))
        scored_mood.sort(key=lambda entry: (-entry[0], -entry[2].rating))
        positive_only = [it for _, boost, it in scored_mood if boost > 0.0]
        mood_ranked = (
            positive_only if len(positive_only) >= 12 else [it for _, _, it in scored_mood]
        )

    # Pick up to 5 varied hero titles (preferring mood_ranked when active)
    hero_source = [
        it
        for it in (mood_ranked if mood_ranked else pool[:50])
        if it.poster_url and it.overview and it.id not in fav_ids
    ]
    if not hero_source:
        hero_source = [it for it in pool[:50] if it.poster_url and it.overview]
    heroes = _pick_diverse_items(hero_source, limit=5, min_rating=7.5)
    if not heroes:
        heroes = [pool[0]]
    hero = heroes[0]

    rows: list[HomeRow] = []
    region_name = SUPPORTED_REGIONS.get(region, region)

    # 1. Active semantic vibe row when user selected a mood
    if mood != "any" and mood_ranked:
        mood_items = [it for it in mood_ranked if it.poster_url][:14]
        if mood_items:
            rows.append(
                HomeRow(
                    id=f"mood_{mood}",
                    title=f"Vibra: {MOOD_ROW_TITLES[mood]}",
                    subtitle="Seleccionadas por tono, keywords y sinopsis con el motor de Sala",
                    items=mood_items,
                )
            )

    # 2. Personalized "Afinadas a tu ADN" row when user has >= 1 favorite
    if favorite_items:
        candidates_for_dna = [it for it in pool if it.id not in fav_ids and it.id != hero.id][:120]
        if candidates_for_dna:
            missing_items = [
                it for it in [*favorite_items, *candidates_for_dna] if it.id not in embed_cache
            ]
            if missing_items:
                embed_cache.update(await engine.aembed_titles(missing_items))
            centroid = normalize_vector(
                np.mean(np.stack([embed_cache[f.id] for f in favorite_items], axis=0), axis=0)
            )
            scored = [
                (
                    EmbeddingEngine.cosine_similarity(centroid, embed_cache[it.id])
                    + _compute_quality_boost(it)
                    + (0.5 * mood_boosts.get(it.id, 0.0) if mood != "any" else 0.0),
                    it,
                )
                for it in candidates_for_dna
            ]
            scored.sort(key=lambda pair: (-pair[0], -pair[1].rating))
            rows.append(
                HomeRow(
                    id="for_you",
                    title="Afinadas a tu ADN",
                    subtitle="Actualizadas en vivo con tus películas favoritas",
                    items=[it for _, it in scored[:12]],
                )
            )

    # 3. Trending in region
    trending = [it for it in pool if it.id != hero.id and it.poster_url][:14]
    if not trending:
        trending = [it for it in pool if it.poster_url][:14] or pool[:14]
    if trending:
        rows.append(
            HomeRow(
                id="trending",
                title=f"Tendencias en {region_name}",
                subtitle="Lo más destacado en tus plataformas hoy",
                items=trending,
            )
        )

    # 4. Series to binge (only when not filtering exclusively to movies)
    if media_type_filter != "movie":
        series = [it for it in pool if it.media_type == "tv" and it.id != hero.id and it.poster_url][:12]
        if series:
            rows.append(
                HomeRow(
                    id="series",
                    title="Series imperdibles",
                    subtitle="Para engancharse desde el primer episodio",
                    items=series,
                )
            )

    # 5. Short tonight (< 105 min movies; only when not filtering exclusively to series)
    if media_type_filter != "tv":
        short_movies = [
            it
            for it in pool
            if it.media_type == "movie"
            and it.runtime_minutes <= 105
            and it.id != hero.id
            and it.poster_url
        ][:12]
        if short_movies:
            rows.append(
                HomeRow(
                    id="short_tonight",
                    title="Cortas para hoy",
                    subtitle="Películas de menos de 1h 45m",
                    items=short_movies,
                )
            )

    # 6. Acclaimed classics (<= 2005, rating >= 8.0)
    classics = [
        it
        for it in pool
        if it.year <= 2005 and it.rating >= 8.0 and it.id != hero.id and it.poster_url
    ][:12]
    if classics:
        rows.append(
            HomeRow(
                id="classics",
                title="Clásicos que nunca fallan",
                subtitle="Joyas imprescindibles con calificación alta",
                items=classics,
            )
        )

    # Build DNA starter picks when user has no favorites yet
    dna_starter_picks: list[TitleItem] = []
    if not favorite_items:
        starter_pool = [it for it in pool[:80] if it.poster_url]
        dna_starter_picks = _pick_diverse_items(starter_pool, limit=8, min_rating=7.7)

    return HomeFeedResponse(
        hero=hero,
        heroes=heroes,
        rows=rows,
        dna_starter_picks=dna_starter_picks,
        region=region,
    )


async def pick_solo_title(
    *,
    region: RegionCode,
    selected_platforms: list[PlatformId],
    favorite_items: list[TitleItem],
    excluded_ids: set[str],
    engine: EmbeddingEngine,
    mood: MoodId = "any",
    media_type_filter: MediaTypeFilter = "all",
    catalog_client: TMDBCatalogClient | None = None,
    extra_pool: list[TitleItem] | None = None,
) -> SoloPickResponse:
    """Pick 1 instant recommendation for a solo viewer ('Elige por mí')."""
    fav_ids = {f.id for f in favorite_items}
    fav_genres = {g for f in favorite_items for g in f.genres}
    pool = await _load_merged_region_pool(
        region=region,
        selected_platforms=selected_platforms,
        excluded_ids=excluded_ids | fav_ids,
        favorite_genres=fav_genres,
        media_type_filter=media_type_filter,
        limit=120,
        catalog_client=catalog_client,
        extra_pool=extra_pool,
    )
    if not pool:
        return SoloPickResponse(item=None, reason="No encontramos títulos con tus filtros actuales.")

    candidates = pool[:80]
    mood_vec = await asyncio.to_thread(get_mood_anchor_vector, engine, mood) if mood != "any" else None
    need_embeddings = bool(favorite_items) or mood != "any"
    vectors = await engine.aembed_titles([*favorite_items, *candidates]) if need_embeddings else {}

    centroid = (
        normalize_vector(
            np.mean(np.stack([vectors[f.id] for f in favorite_items], axis=0), axis=0)
        )
        if favorite_items
        else None
    )

    if need_embeddings:
        scored: list[tuple[float, TitleItem]] = []
        for it in candidates:
            dna_sim = (
                EmbeddingEngine.cosine_similarity(centroid, vectors[it.id])
                if centroid is not None
                else 0.0
            )
            mood_boost = (
                _compute_mood_boost(
                    it,
                    mood,
                    item_vec=vectors.get(it.id),
                    mood_vec=mood_vec,
                )
                if mood != "any"
                else 0.0
            )
            score = dna_sim + mood_boost + _compute_quality_boost(it)
            scored.append((score, it))
        scored.sort(key=lambda pair: (-pair[0], -pair[1].rating))
        top_slice = [it for _, it in scored[:5]]
        chosen = secrets.choice(top_slice)

        mood_label = MOOD_REASON_LABELS.get(mood, "")
        if favorite_items:
            best_fav = max(
                favorite_items,
                key=lambda f: EmbeddingEngine.cosine_similarity(vectors[f.id], vectors[chosen.id]),
            )
            if mood != "any":
                return SoloPickResponse(
                    item=chosen,
                    reason=f"Vibra {mood_label} para tu ADN, afín a '{best_fav.title}'.",
                )
            return SoloPickResponse(
                item=chosen,
                reason=f"Elegida para tu ADN por su afinidad con '{best_fav.title}'.",
            )
        return SoloPickResponse(
            item=chosen,
            reason=f"Vibra {mood_label} · {chosen.rating:.1f}★ disponible en tus plataformas.",
        )

    top_slice = candidates[:10]
    chosen = secrets.choice(top_slice)
    return SoloPickResponse(
        item=chosen,
        reason=f"Una apuesta segura de {chosen.rating:.1f}★ disponible en tus plataformas.",
    )
