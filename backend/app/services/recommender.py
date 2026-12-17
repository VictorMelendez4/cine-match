import numpy as np

from app.models.schemas import (
    REGION_PLATFORMS,
    SUPPORTED_PLATFORMS,
    MediaTypeFilter,
    MoodId,
    PersonExplanation,
    PlatformId,
    RecommendedTitle,
    RecommendRequest,
    RecommendResponse,
    TitleItem,
)
from app.services.embeddings import EmbeddingEngine, normalize_vector

_MOOD_SIGNALS: dict[MoodId, tuple[set[str], set[str], int | None]] = {
    "any": (set(), set(), None),
    "light": (
        {"comedia", "animación", "familia", "música", "romance"},
        {"ligera", "divertida", "corta duración", "feel-good", "familiar", "humor"},
        125,
    ),
    "tense": (
        {"thriller", "misterio", "terror", "crimen", "acción"},
        {"tensa", "suspenso", "misterio", "intriga", "adrenalina", "oscura"},
        None,
    ),
    "thoughtful": (
        {"drama", "ciencia ficción", "historia", "misterio"},
        {"para pensar", "filosófica", "psicológica", "cine de autor", "compleja"},
        None,
    ),
    "epic": (
        {"aventura", "ciencia ficción", "fantasía", "acción", "historia"},
        {"épica", "visual", "mundo", "aventura", "espacio", "espectacular"},
        None,
    ),
    "nostalgic": (
        {"drama", "romance", "historia", "familia", "música"},
        {"clásico", "nostalgia", "retro", "época", "culto"},
        None,
    ),
}


def compute_effective_max_runtime(request: RecommendRequest) -> int | None:
    """Return the strictest (minimum) max runtime requested across all participants."""
    limits = [p.max_runtime_minutes for p in request.participants if p.max_runtime_minutes is not None]
    return min(limits) if limits else None


def filter_candidates(
    candidates: list[TitleItem],
    excluded_ids: set[str],
    avoided_genres: set[str],
    effective_max_runtime: int | None,
    selected_platforms: set[PlatformId],
    media_type_filter: MediaTypeFilter,
    allowed_region_platforms: set[PlatformId] | None = None,
) -> list[TitleItem]:
    """Apply hard group constraints: already-picked, avoided genres, max runtime, and platforms."""
    avoided_lower = {g.strip().lower() for g in avoided_genres if g.strip()}
    effective_platforms = (
        selected_platforms & allowed_region_platforms
        if allowed_region_platforms is not None
        else selected_platforms
    )
    filtered: list[TitleItem] = []

    for item in candidates:
        if item.id in excluded_ids:
            continue
        if media_type_filter != "all" and item.media_type != media_type_filter:
            continue
        if effective_max_runtime is not None and item.runtime_minutes > effective_max_runtime:
            continue
        item_genres_lower = {g.strip().lower() for g in item.genres}
        if avoided_lower and (item_genres_lower & avoided_lower):
            continue
        if not (set(item.platforms_mx) & effective_platforms):
            continue
        filtered.append(item)

    return filtered


def _similarity_to_percent(sim: float) -> float:
    """Convert cosine similarity [-1, 1] to an intuitive 0-100 match percentage."""
    clamped = max(0.0, min(1.0, sim))
    return round(clamped * 100.0, 1)


def _compute_mood_boost(item: TitleItem, group_mood: MoodId) -> float:
    """Return a gentle ranking boost when a candidate aligns with the chosen evening vibe."""
    if group_mood == "any":
        return 0.0

    target_genres, target_tags, soft_runtime = _MOOD_SIGNALS.get(group_mood, (set(), set(), None))
    item_genres = {g.strip().lower() for g in item.genres}
    item_tags = {t.strip().lower() for t in [*item.mood_tags, *item.keywords]}

    hits = 0
    if item_genres & target_genres:
        hits += 1
    if item_tags & target_tags:
        hits += 1
    if group_mood == "nostalgic" and item.year <= 2005:
        hits += 1
    if soft_runtime is not None and item.runtime_minutes <= soft_runtime:
        hits += 1

    if hits >= 2:
        return 0.07
    if hits == 1:
        return 0.03
    return 0.0


def _build_explanation(
    participant_name: str,
    person_sim: float,
    favorite_items: list[TitleItem],
    candidate: TitleItem,
    vectors: dict[str, np.ndarray],
) -> tuple[PersonExplanation, float]:
    """Explain why a recommended title fits a specific group member and return best fav sim."""
    cand_vec = vectors[candidate.id]
    best_fav = favorite_items[0]
    best_fav_sim = -2.0

    for fav in favorite_items:
        fav_vec = vectors[fav.id]
        sim = EmbeddingEngine.cosine_similarity(fav_vec, cand_vec)
        if sim > best_fav_sim:
            best_fav_sim = sim
            best_fav = fav

    # Attribute genres strictly against best_fav so traits from other favorites never bleed over.
    best_fav_genres = set(best_fav.genres)
    shared_genres = [g for g in candidate.genres if g in best_fav_genres]
    best_fav_cast = set(best_fav.cast)
    shared_cast = [c for c in candidate.cast if c in best_fav_cast]
    dir_fav = (
        best_fav
        if candidate.director and best_fav.director == candidate.director
        else next((fav for fav in favorite_items if candidate.director and fav.director == candidate.director), None)
    )

    if dir_fav is not None:
        reason = f"Comparte dirección ({candidate.director}) con '{dir_fav.title}'."
    elif shared_genres:
        genres_text = " y ".join(shared_genres[:2])
        reason = f"Afín a '{best_fav.title}' por {genres_text}."
    elif shared_cast:
        reason = f"Comparte reparto ({shared_cast[0]}) con '{best_fav.title}'."
    else:
        reason = f"Conecta en tono y temática con '{best_fav.title}'."

    return (
        PersonExplanation(
            participant_name=participant_name,
            match_score=_similarity_to_percent(person_sim),
            closest_favorite_title=best_fav.title,
            shared_genres=shared_genres,
            reason=reason,
        ),
        best_fav_sim,
    )


def recommend_top5(
    request: RecommendRequest,
    resolved_titles: dict[str, TitleItem],
    candidates: list[TitleItem],
    engine: EmbeddingEngine,
    mode: str,
) -> RecommendResponse:
    """Rank candidates using hybrid fairness-aware vector similarity and return Top 5."""
    all_excluded_ids: set[str] = set(request.excluded_title_ids)
    all_avoided_genres: set[str] = set()

    for p in request.participants:
        all_excluded_ids.update(p.favorite_title_ids)
        all_avoided_genres.update(p.avoided_genres)

    effective_max_runtime = compute_effective_max_runtime(request)
    region_set = set(REGION_PLATFORMS.get(request.region, tuple(SUPPORTED_PLATFORMS.keys())))
    selected_set = set(request.selected_platforms)

    filtered = filter_candidates(
        candidates=candidates,
        excluded_ids=all_excluded_ids,
        avoided_genres=all_avoided_genres,
        effective_max_runtime=effective_max_runtime,
        selected_platforms=selected_set,
        media_type_filter=request.media_type_filter,
        allowed_region_platforms=region_set,
    )

    items_to_embed = list({item.id: item for item in [*resolved_titles.values(), *filtered]}.values())
    vectors = engine.embed_titles(items_to_embed)

    participant_profiles: list[tuple[str, list[TitleItem], np.ndarray]] = []
    for p in request.participants:
        fav_items = [resolved_titles[tid] for tid in p.favorite_title_ids if tid in resolved_titles]
        if not fav_items:
            raise ValueError(f"No se encontraron títulos válidos para {p.name}.")
        fav_matrix = np.stack([vectors[item.id] for item in fav_items], axis=0)
        centroid = normalize_vector(np.mean(fav_matrix, axis=0))
        participant_profiles.append((p.name, fav_items, centroid))

    scored: list[tuple[float, RecommendedTitle]] = []
    for cand in filtered:
        cand_vec = vectors[cand.id]
        person_sims: list[float] = []
        explanations: list[PersonExplanation] = []

        for p_name, fav_items, p_centroid in participant_profiles:
            centroid_sim = EmbeddingEngine.cosine_similarity(p_centroid, cand_vec)
            best_fav_sim = max(
                EmbeddingEngine.cosine_similarity(vectors[fav.id], cand_vec) for fav in fav_items
            )
            hybrid_sim = max(-1.0, min(1.0, 0.55 * centroid_sim + 0.45 * best_fav_sim))
            person_sims.append(hybrid_sim)
            explanation, _ = _build_explanation(
                participant_name=p_name,
                person_sim=hybrid_sim,
                favorite_items=fav_items,
                candidate=cand,
                vectors=vectors,
            )
            explanations.append(explanation)

        mean_sim = float(np.mean(person_sims))
        min_sim = float(np.min(person_sims))
        mood_boost = _compute_mood_boost(cand, request.group_mood)
        # Fairness-aware group score: 70% group average + 30% least-satisfied person + gentle mood boost
        fairness_score = min(1.0, 0.7 * mean_sim + 0.3 * min_sim + mood_boost)

        regional_platforms = [p for p in cand.platforms_mx if p in region_set]
        ordered_platforms = [
            *[p for p in regional_platforms if p in selected_set],
            *[p for p in regional_platforms if p not in selected_set],
        ]
        cand_for_region = cand.model_copy(update={"platforms_mx": ordered_platforms})

        scored.append(
            (
                fairness_score,
                RecommendedTitle(
                    item=cand_for_region,
                    group_score=_similarity_to_percent(fairness_score),
                    min_person_score=_similarity_to_percent(min_sim),
                    explanations=explanations,
                ),
            )
        )

    scored.sort(key=lambda pair: (-pair[0], -pair[1].item.rating))
    top_5 = [rec for _, rec in scored[:5]]

    return RecommendResponse(
        recommendations=top_5,
        mode="demo" if mode == "demo" else "tmdb",
        effective_max_runtime=effective_max_runtime,
        total_candidates_evaluated=len(filtered),
        region=request.region,
        group_mood=request.group_mood,
        has_more_candidates=len(scored) > 5,
    )
