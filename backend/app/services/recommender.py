from dataclasses import dataclass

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


@dataclass(frozen=True)
class _MoodProfile:
    target_genres: frozenset[str]
    clash_genres: frozenset[str]
    target_keywords: frozenset[str]
    clash_keywords: frozenset[str]
    soft_runtime: int | None
    max_year: int | None
    anchor_text: str


_MOOD_PROFILES: dict[MoodId, _MoodProfile] = {
    "any": _MoodProfile(
        target_genres=frozenset(),
        clash_genres=frozenset(),
        target_keywords=frozenset(),
        clash_keywords=frozenset(),
        soft_runtime=None,
        max_year=None,
        anchor_text="",
    ),
    "light": _MoodProfile(
        target_genres=frozenset({"comedia", "animación", "familia", "música", "romance"}),
        clash_genres=frozenset({"terror", "crimen", "thriller", "guerra", "bélica"}),
        target_keywords=frozenset(
            {
                "ligera",
                "divertida",
                "corta duración",
                "feel-good",
                "feel good",
                "familiar",
                "humor",
                "heartwarming",
                "uplifting",
                "romantic comedy",
                "buddy comedy",
                "friendship",
                "wholesome",
                "slice of life",
                "coming of age",
                "funny",
                "cheerful",
            }
        ),
        clash_keywords=frozenset(
            {
                "serial killer",
                "gore",
                "torture",
                "murder",
                "massacre",
                "bleak",
                "disturbing",
                "suicidio",
                "asesino",
                "brutal",
            }
        ),
        soft_runtime=125,
        max_year=None,
        anchor_text=(
            "Vibra ligera, divertida, cálida y fácil de ver. Comedia amena, romance, "
            "animación o historia feel-good heartwarming para relajarse y reír sin estrés."
        ),
    ),
    "tense": _MoodProfile(
        target_genres=frozenset({"thriller", "misterio", "terror", "crimen", "acción", "suspense"}),
        clash_genres=frozenset({"familia", "animación", "música"}),
        target_keywords=frozenset(
            {
                "tensa",
                "suspenso",
                "suspense",
                "misterio",
                "intriga",
                "adrenalina",
                "oscura",
                "psychological thriller",
                "twist ending",
                "plot twist",
                "cat and mouse",
                "investigation",
                "conspiracy",
                "survival",
                "hostage",
                "heist",
                "murder mystery",
                "noir",
                "dark",
                "intense",
            }
        ),
        clash_keywords=frozenset({"feel-good", "feel good", "wholesome", "slapstick", "infantil"}),
        soft_runtime=None,
        max_year=None,
        anchor_text=(
            "Vibra tensa, oscura y atrapante. Thriller psicológico, suspenso, intriga, "
            "giros inesperados, crimen, misterio y alta tensión de principio a fin."
        ),
    ),
    "thoughtful": _MoodProfile(
        target_genres=frozenset({"drama", "ciencia ficción", "historia", "misterio", "documental"}),
        clash_genres=frozenset({"familia"}),
        target_keywords=frozenset(
            {
                "para pensar",
                "filosófica",
                "psicológica",
                "cine de autor",
                "compleja",
                "mind-bending",
                "mind bending",
                "philosophical",
                "existential",
                "time travel",
                "memory",
                "identity",
                "dystopia",
                "social commentary",
                "artificial intelligence",
                "alternate reality",
                "psychological",
                "thought-provoking",
                "slow burn",
            }
        ),
        clash_keywords=frozenset({"slapstick", "parody", "spoof"}),
        soft_runtime=None,
        max_year=None,
        anchor_text=(
            "Vibra para pensar y debatir después. Cine de autor, ciencia ficción filosófica, "
            "drama psicológico complejo, paradojas, identidad, sociedad y dilemas morales."
        ),
    ),
    "epic": _MoodProfile(
        target_genres=frozenset({"aventura", "ciencia ficción", "fantasía", "acción", "historia", "bélica"}),
        clash_genres=frozenset(),
        target_keywords=frozenset(
            {
                "épica",
                "visual",
                "mundo",
                "aventura",
                "espacio",
                "espectacular",
                "space opera",
                "epic",
                "quest",
                "battle",
                "empire",
                "war",
                "hero's journey",
                "mythology",
                "odyssey",
                "expedition",
                "blockbuster",
                "world building",
            }
        ),
        clash_keywords=frozenset({"slice of life", "mumblecore", "sitcom"}),
        soft_runtime=None,
        max_year=None,
        anchor_text=(
            "Vibra épica, grandiosa y espectacular. Gran aventura, ciencia ficción espacial, "
            "fantasía inmersiva, batallas memorables y escala cinematográfica."
        ),
    ),
    "nostalgic": _MoodProfile(
        target_genres=frozenset({"drama", "romance", "historia", "familia", "música", "aventura"}),
        clash_genres=frozenset(),
        target_keywords=frozenset(
            {
                "clásico",
                "nostalgia",
                "retro",
                "época",
                "culto",
                "cult film",
                "cult classic",
                "1980s",
                "1990s",
                "1970s",
                "coming of age",
                "childhood",
                "period piece",
                "vintage",
                "classic",
                "memory",
                "reunion",
            }
        ),
        clash_keywords=frozenset(),
        soft_runtime=None,
        max_year=2005,
        anchor_text=(
            "Vibra clásica y nostálgica. Cine de culto, clásicos inolvidables de los 80s y 90s, "
            "historias de época, recuerdos de juventud y encanto atemporal."
        ),
    ),
}


def get_mood_anchor_vector(engine: EmbeddingEngine, group_mood: MoodId) -> np.ndarray | None:
    """Return the cached semantic embedding vector for the selected mood, or None for 'any'."""
    profile = _MOOD_PROFILES.get(group_mood)
    if profile is None or not profile.anchor_text:
        return None
    return engine.embed_text(profile.anchor_text)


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


def _compute_mood_boost(
    item: TitleItem,
    group_mood: MoodId,
    *,
    item_vec: np.ndarray | None = None,
    mood_vec: np.ndarray | None = None,
) -> float:
    """Compute signed mood alignment in [-0.16, +0.18] using bilingual signals + semantic tone."""
    if group_mood == "any":
        return 0.0

    profile = _MOOD_PROFILES.get(group_mood)
    if profile is None:
        return 0.0

    item_genres = {g.strip().lower() for g in item.genres if g.strip()}
    item_tags_text = " ".join(t.strip().lower() for t in [*item.mood_tags, *item.keywords] if t.strip())
    item_tags_set = {t.strip().lower() for t in [*item.mood_tags, *item.keywords] if t.strip()}

    genre_hits = len(item_genres & profile.target_genres)
    keyword_hits = sum(
        1
        for kw in profile.target_keywords
        if kw in item_tags_set or (len(kw) >= 5 and kw in item_tags_text)
    )
    clash_genre_hits = len(item_genres & profile.clash_genres)
    clash_kw_hits = sum(
        1
        for kw in profile.clash_keywords
        if kw in item_tags_set or (len(kw) >= 5 and kw in item_tags_text)
    )

    adjustment = 0.0
    if genre_hits >= 2:
        adjustment += 0.06
    elif genre_hits == 1:
        adjustment += 0.035

    if keyword_hits >= 2:
        adjustment += 0.05
    elif keyword_hits == 1:
        adjustment += 0.03

    if profile.soft_runtime is not None and item.runtime_minutes <= profile.soft_runtime:
        adjustment += 0.02
    if profile.max_year is not None and item.year <= profile.max_year:
        adjustment += 0.045

    # Semantic tone similarity against the mood anchor embedding
    if item_vec is not None and mood_vec is not None:
        sem_sim = EmbeddingEngine.cosine_similarity(item_vec, mood_vec)
        # Center around typical cross-document baseline (~0.25), contributing [-0.06, +0.08]
        sem_delta = max(-0.06, min(0.08, (sem_sim - 0.25) * 0.20))
        adjustment += sem_delta

    # Contradiction penalty when a title clearly clashes with the requested vibe
    if clash_genre_hits > 0 and genre_hits == 0:
        adjustment -= min(0.14, 0.09 + 0.03 * (clash_genre_hits - 1))
    elif clash_genre_hits > 0 and clash_genre_hits > genre_hits:
        adjustment -= 0.06

    if clash_kw_hits > 0:
        adjustment -= min(0.08, 0.045 * clash_kw_hits)

    return max(-0.16, min(0.18, adjustment))


def _compute_quality_boost(item: TitleItem) -> float:
    """Apply a gentle 0..0.05 quality prior based on critical/audience rating."""
    return max(0.0, min(0.05, ((item.rating - 6.0) / 4.0) * 0.05))


def _select_diverse_top_k(
    scored: list[tuple[float, RecommendedTitle]],
    vectors: dict[str, np.ndarray],
    *,
    k: int = 5,
    pool_size: int = 25,
) -> list[RecommendedTitle]:
    """Select Top-K using Maximal Marginal Relevance (MMR) to prevent near-duplicate slates."""
    if len(scored) <= 1 or k <= 1:
        return [rec for _, rec in scored[:k]]

    pool = list(scored[: max(k, pool_size)])
    selected: list[RecommendedTitle] = [pool.pop(0)[1]]

    while len(selected) < k and pool:
        best_idx = 0
        best_key: tuple[float, float, float] | None = None

        for idx, (rel, rec) in enumerate(pool):
            cand_vec = vectors.get(rec.item.id)
            if cand_vec is not None:
                max_sim = max(
                    max(
                        0.0,
                        EmbeddingEngine.cosine_similarity(cand_vec, vectors[sel.item.id]),
                    )
                    for sel in selected
                    if sel.item.id in vectors
                )
            else:
                max_sim = 0.0

            primary_genre = rec.item.genres[0].strip().lower() if rec.item.genres else ""
            same_bucket = sum(
                1
                for sel in selected
                if sel.item.media_type == rec.item.media_type
                and (sel.item.genres[0].strip().lower() if sel.item.genres else "") == primary_genre
            )
            repeat_penalty = 0.05 * same_bucket if same_bucket >= 1 else 0.0
            mmr_score = 0.70 * rel - 0.30 * max_sim - repeat_penalty
            key = (mmr_score, rel, rec.item.rating)
            if best_key is None or key > best_key:
                best_key = key
                best_idx = idx

        selected.append(pool.pop(best_idx)[1])

    return selected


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

    mood_vec = get_mood_anchor_vector(engine, request.group_mood)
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
        mood_boost = _compute_mood_boost(
            cand,
            request.group_mood,
            item_vec=cand_vec,
            mood_vec=mood_vec,
        )
        quality_boost = _compute_quality_boost(cand)
        # Fairness-aware group score: 70% group average + 30% least-satisfied + mood & quality priors
        fairness_score = max(0.0, min(1.0, 0.7 * mean_sim + 0.3 * min_sim + mood_boost + quality_boost))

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
    top_5 = _select_diverse_top_k(scored, vectors, k=5)

    return RecommendResponse(
        recommendations=top_5,
        mode="demo" if mode == "demo" else "tmdb",
        effective_max_runtime=effective_max_runtime,
        total_candidates_evaluated=len(filtered),
        region=request.region,
        group_mood=request.group_mood,
        has_more_candidates=len(scored) > 5,
    )
