import numpy as np

from app.models.schemas import (
    MediaTypeFilter,
    PersonExplanation,
    PlatformId,
    RecommendedTitle,
    RecommendRequest,
    RecommendResponse,
    TitleItem,
)
from app.services.embeddings import EmbeddingEngine, normalize_vector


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
) -> list[TitleItem]:
    """Apply hard group constraints: already-picked, avoided genres, max runtime, and MX platforms."""
    avoided_lower = {g.strip().lower() for g in avoided_genres if g.strip()}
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
        if not (set(item.platforms_mx) & selected_platforms):
            continue
        filtered.append(item)

    return filtered


def _similarity_to_percent(sim: float) -> float:
    """Convert cosine similarity [-1, 1] to an intuitive 0-100 match percentage."""
    clamped = max(0.0, min(1.0, sim))
    return round(clamped * 100.0, 1)


def _build_explanation(
    participant_name: str,
    person_sim: float,
    favorite_items: list[TitleItem],
    candidate: TitleItem,
    vectors: dict[str, np.ndarray],
) -> PersonExplanation:
    """Explain why a recommended title fits a specific group member."""
    cand_vec = vectors[candidate.id]
    best_fav = favorite_items[0]
    best_fav_sim = -2.0

    for fav in favorite_items:
        fav_vec = vectors[fav.id]
        sim = EmbeddingEngine.cosine_similarity(fav_vec, cand_vec)
        if sim > best_fav_sim:
            best_fav_sim = sim
            best_fav = fav

    fav_genres = {g for fav in favorite_items for g in fav.genres}
    shared_genres = [g for g in candidate.genres if g in fav_genres]

    if shared_genres:
        genres_text = " y ".join(shared_genres[:2])
        reason = f"Afín a '{best_fav.title}' por {genres_text}."
    else:
        reason = f"Conecta en tono y temática con '{best_fav.title}'."

    return PersonExplanation(
        participant_name=participant_name,
        match_score=_similarity_to_percent(person_sim),
        closest_favorite_title=best_fav.title,
        shared_genres=shared_genres,
        reason=reason,
    )


def recommend_top5(
    request: RecommendRequest,
    resolved_titles: dict[str, TitleItem],
    candidates: list[TitleItem],
    engine: EmbeddingEngine,
    mode: str,
) -> RecommendResponse:
    """Rank candidates using fairness-aware group vector similarity and return Top 5."""
    all_loved_ids: set[str] = set()
    all_avoided_genres: set[str] = set()

    for p in request.participants:
        all_loved_ids.update(p.favorite_title_ids)
        all_avoided_genres.update(p.avoided_genres)

    effective_max_runtime = compute_effective_max_runtime(request)

    filtered = filter_candidates(
        candidates=candidates,
        excluded_ids=all_loved_ids,
        avoided_genres=all_avoided_genres,
        effective_max_runtime=effective_max_runtime,
        selected_platforms=set(request.selected_platforms),
        media_type_filter=request.media_type_filter,
    )

    # Embed all resolved favorite titles + filtered candidates in one batch
    items_to_embed = list({item.id: item for item in [*resolved_titles.values(), *filtered]}.values())
    vectors = engine.embed_titles(items_to_embed)

    # Build each participant's normalized centroid vector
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
            sim = EmbeddingEngine.cosine_similarity(p_centroid, cand_vec)
            person_sims.append(sim)
            explanations.append(
                _build_explanation(
                    participant_name=p_name,
                    person_sim=sim,
                    favorite_items=fav_items,
                    candidate=cand,
                    vectors=vectors,
                )
            )

        mean_sim = float(np.mean(person_sims))
        min_sim = float(np.min(person_sims))
        # Fairness-aware group score: 70% group average + 30% least-satisfied person
        fairness_score = 0.7 * mean_sim + 0.3 * min_sim

        scored.append(
            (
                fairness_score,
                RecommendedTitle(
                    item=cand,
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
    )
