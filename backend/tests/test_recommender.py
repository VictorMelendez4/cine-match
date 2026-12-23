import numpy as np

from app.models.schemas import ParticipantProfile, RecommendRequest, TitleItem
from app.services.embeddings import EmbeddingEngine, title_to_document
from app.services.recommender import compute_effective_max_runtime, recommend_top5


def _make_title(
    tid: str,
    title: str,
    genres: list[str],
    runtime: int,
    platforms: list[str],
    media_type: str = "movie",
    rating: float = 8.0,
    director: str = "",
    mood_tags: list[str] | None = None,
) -> TitleItem:
    return TitleItem(
        id=tid,
        tmdb_id=int(tid.split(":")[1]),
        title=title,
        original_title=title,
        media_type=media_type,  # type: ignore[arg-type]
        year=2022,
        runtime_minutes=runtime,
        genres=genres,
        overview=f"Sinopsis de {title}",
        keywords=[],
        director=director,
        cast=[],
        mood_tags=mood_tags or [],
        original_language="es",
        rating=rating,
        poster_url="",
        platforms_mx=platforms,  # type: ignore[arg-type]
    )


def _deterministic_encoder(texts: list[str]) -> np.ndarray:
    """Deterministic keyword-based embedding encoder for fast offline unit tests."""
    axes = [
        "ciencia ficción",
        "animación",
        "comedia",
        "terror",
        "drama",
        "acción",
        "nolan",
    ]
    rows: list[np.ndarray] = []
    for txt in texts:
        low = txt.lower()
        vec = np.array([1.0 if ax in low else 0.05 for ax in axes], dtype=np.float32)
        rows.append(vec)
    return np.stack(rows, axis=0)


def test_effective_max_runtime_uses_strictest_limit() -> None:
    req = RecommendRequest(
        participants=[
            ParticipantProfile(name="Ana", favorite_title_ids=["movie:1", "movie:2"], max_runtime_minutes=150),
            ParticipantProfile(name="Luis", favorite_title_ids=["movie:3", "movie:4"], max_runtime_minutes=105),
            ParticipantProfile(name="Sofía", favorite_title_ids=["movie:5", "movie:6"], max_runtime_minutes=None),
        ],
        selected_platforms=["netflix"],
    )
    assert compute_effective_max_runtime(req) == 105


def test_filters_avoided_genres_runtime_platforms_and_excluded_ids() -> None:
    fav1 = _make_title("movie:1", "SciFi Uno", ["Ciencia ficción"], 110, ["netflix"])
    fav2 = _make_title("movie:2", "SciFi Dos", ["Ciencia ficción", "Acción"], 115, ["prime"])
    fav3 = _make_title("movie:3", "Anim Uno", ["Animación", "Comedia"], 95, ["disney"])
    fav4 = _make_title("movie:4", "Anim Dos", ["Animación"], 100, ["disney"])

    bad_horror = _make_title("movie:10", "Susto", ["Terror", "Ciencia ficción"], 90, ["netflix"])
    too_long = _make_title("movie:11", "Larga", ["Ciencia ficción", "Animación"], 160, ["netflix"])
    wrong_platform = _make_title("movie:12", "Apple Only", ["Ciencia ficción"], 100, ["apple_tv"])
    dismissed = _make_title("movie:14", "Ya Vista", ["Ciencia ficción", "Animación"], 100, ["netflix"])
    good_match = _make_title(
        "movie:13",
        "Ideal Grupal",
        ["Ciencia ficción", "Animación"],
        105,
        ["crunchyroll"],
    )

    resolved = {t.id: t for t in [fav1, fav2, fav3, fav4]}
    candidates = [fav1, fav2, fav3, fav4, bad_horror, too_long, wrong_platform, dismissed, good_match]

    req = RecommendRequest(
        participants=[
            ParticipantProfile(
                name="Ana",
                favorite_title_ids=["movie:1", "movie:2"],
                avoided_genres=["Terror"],
                max_runtime_minutes=120,
            ),
            ParticipantProfile(
                name="Diego",
                favorite_title_ids=["movie:3", "movie:4"],
                avoided_genres=[],
                max_runtime_minutes=None,
            ),
        ],
        selected_platforms=["netflix", "prime", "disney", "crunchyroll"],
        excluded_title_ids=["movie:14"],
    )

    engine = EmbeddingEngine(encoder_fn=_deterministic_encoder)
    res = recommend_top5(req, resolved, candidates, engine, mode="demo")

    assert res.effective_max_runtime == 120
    assert res.total_candidates_evaluated == 1
    assert len(res.recommendations) == 1
    assert res.recommendations[0].item.id == "movie:13"


def test_fairness_and_mood_boost_and_director_document() -> None:
    fav1 = _make_title("movie:1", "SciFi A", ["Ciencia ficción"], 100, ["netflix"], director="Christopher Nolan")
    fav2 = _make_title("movie:2", "SciFi B", ["Ciencia ficción"], 100, ["netflix"])
    fav3 = _make_title("movie:3", "Drama A", ["Drama"], 100, ["netflix"])
    fav4 = _make_title("movie:4", "Drama B", ["Drama"], 100, ["netflix"])

    assert "Director: Christopher Nolan" in title_to_document(fav1)
    assert "Década: 2020s" in title_to_document(fav1)

    polarizing = _make_title("movie:20", "Pura SciFi", ["Ciencia ficción"], 100, ["netflix"], rating=9.0)
    balanced = _make_title(
        "movie:21",
        "SciFi y Drama",
        ["Ciencia ficción", "Drama"],
        100,
        ["netflix"],
        director="Christopher Nolan",
        mood_tags=["ligera", "divertida"],
        rating=8.0,
    )

    resolved = {t.id: t for t in [fav1, fav2, fav3, fav4]}
    candidates = [polarizing, balanced]

    req = RecommendRequest(
        participants=[
            ParticipantProfile(name="Ana", favorite_title_ids=["movie:1", "movie:2"]),
            ParticipantProfile(name="Diego", favorite_title_ids=["movie:3", "movie:4"]),
        ],
        selected_platforms=["netflix"],
        group_mood="light",
    )

    engine = EmbeddingEngine(encoder_fn=_deterministic_encoder)
    res = recommend_top5(req, resolved, candidates, engine, mode="demo")

    assert res.recommendations[0].item.id == "movie:21"
    assert "Christopher Nolan" in res.recommendations[0].explanations[0].reason


def test_embedding_engine_lru_cache_is_bounded() -> None:
    engine = EmbeddingEngine(encoder_fn=_deterministic_encoder, max_cache_size=2)
    items = [
        _make_title("movie:1", "Uno", ["Drama"], 100, ["netflix"]),
        _make_title("movie:2", "Dos", ["Comedia"], 100, ["netflix"]),
        _make_title("movie:3", "Tres", ["Acción"], 100, ["netflix"]),
    ]

    vectors = engine.embed_titles(items)
    assert set(vectors.keys()) == {"movie:1", "movie:2", "movie:3"}
    assert len(engine._cache) == 2
    assert list(engine._cache.keys()) == ["movie:2", "movie:3"]


def test_explanation_attributes_genres_strictly_to_best_fav() -> None:
    # Participant 1 loves an Animation movie (NO Sci-Fi) AND a pure Sci-Fi movie.
    # Candidate is closest to the Animation movie, yet shares Sci-Fi ONLY with the 2nd fav.
    anim_fav = _make_title("movie:101", "Coco", ["Animación", "Familia"], 105, ["disney"])
    scifi_fav = _make_title("movie:102", "Duna", ["Ciencia ficción"], 155, ["max"])
    p2_fav1 = _make_title("movie:103", "Soul", ["Animación", "Música"], 100, ["disney"])
    p2_fav2 = _make_title("movie:104", "Spider-Verse", ["Animación", "Acción"], 117, ["netflix"])

    # Candidate is primarily Animation+Familia+Ciencia ficción (shares Animación & Familia with Coco)
    cand = _make_title(
        "movie:105",
        "Wall-E",
        ["Animación", "Familia", "Ciencia ficción"],
        98,
        ["disney"],
    )

    def _custom_encoder(docs: list[str]) -> np.ndarray:
        vecs = []
        for d in docs:
            if "Coco" in d or "Wall-E" in d:
                v = np.array([1.0, 0.0, 0.0, 0.0], dtype=np.float32)
            elif "Soul" in d or "Spider-Verse" in d:
                v = np.array([0.85, 0.5, 0.0, 0.0], dtype=np.float32)
            else:
                v = np.array([0.0, 0.0, 1.0, 0.0], dtype=np.float32)
            vecs.append(v / np.linalg.norm(v))
        return np.stack(vecs, axis=0)

    resolved = {t.id: t for t in [anim_fav, scifi_fav, p2_fav1, p2_fav2]}
    req = RecommendRequest(
        participants=[
            ParticipantProfile(name="Diego", favorite_title_ids=["movie:101", "movie:102"]),
            ParticipantProfile(name="Ana", favorite_title_ids=["movie:103", "movie:104"]),
        ],
        selected_platforms=["disney"],
    )
    engine = EmbeddingEngine(encoder_fn=_custom_encoder)
    res = recommend_top5(req, resolved, [cand], engine, mode="demo")

    assert len(res.recommendations) == 1
    diego_exp = res.recommendations[0].explanations[0]
    assert diego_exp.closest_favorite_title == "Coco"
    # 'Ciencia ficción' is NOT on Coco so it must NOT leak into Coco's explanation
    assert "Ciencia ficción" not in diego_exp.shared_genres
    assert "Ciencia ficción" not in diego_exp.reason
    assert diego_exp.shared_genres == ["Animación", "Familia"]


def test_region_es_excludes_vix_candidates_and_labels() -> None:
    f1 = _make_title("movie:201", "A", ["Drama"], 100, ["netflix"])
    f2 = _make_title("movie:202", "B", ["Drama"], 105, ["netflix"])
    f3 = _make_title("movie:203", "C", ["Drama"], 110, ["netflix"])
    f4 = _make_title("movie:204", "D", ["Drama"], 115, ["netflix"])

    vix_only = _make_title("movie:205", "Solo ViX", ["Drama"], 100, ["vix"])
    shared = _make_title("movie:206", "En Varias", ["Drama"], 100, ["vix", "netflix"])

    resolved = {t.id: t for t in [f1, f2, f3, f4]}
    req = RecommendRequest(
        participants=[
            ParticipantProfile(name="P1", favorite_title_ids=["movie:201", "movie:202"]),
            ParticipantProfile(name="P2", favorite_title_ids=["movie:203", "movie:204"]),
        ],
        selected_platforms=["vix", "netflix"],
        region="ES",
    )
    engine = EmbeddingEngine(encoder_fn=_deterministic_encoder)
    res = recommend_top5(req, resolved, [vix_only, shared], engine, mode="demo")

    returned_ids = [r.item.id for r in res.recommendations]
    assert "movie:205" not in returned_ids
    assert returned_ids == ["movie:206"]
    assert "vix" not in res.recommendations[0].item.platforms_mx
    assert res.recommendations[0].item.platforms_mx == ["netflix"]


def test_mmr_diversity_prevents_homogeneous_top_5_slate() -> None:
    fav1 = _make_title("movie:301", "Fav SciFi", ["Ciencia ficción"], 120, ["netflix"])
    fav2 = _make_title("movie:302", "Fav Drama", ["Drama"], 115, ["netflix"])
    fav3 = _make_title("movie:303", "Fav SciFi 2", ["Ciencia ficción"], 110, ["netflix"])
    fav4 = _make_title("movie:304", "Fav Comedia", ["Comedia"], 100, ["netflix"])

    # Four near-identical Sci-Fi clones plus two diverse high-relevance candidates
    clones = [
        _make_title(f"movie:31{i}", f"Clone SciFi {i}", ["Ciencia ficción"], 110, ["netflix"], rating=8.2)
        for i in range(4)
    ]
    diverse_1 = _make_title("movie:320", "Diverse Drama", ["Drama"], 112, ["netflix"], rating=8.2)
    diverse_2 = _make_title("tv:321", "Diverse Comedy", ["Comedia"], 45, ["netflix"], media_type="tv", rating=8.2)

    def _mmr_encoder(docs: list[str]) -> np.ndarray:
        vecs = []
        for d in docs:
            if "Clone SciFi" in d or "Fav SciFi" in d:
                v = np.array([1.0, 0.0, 0.0], dtype=np.float32)
            elif "Diverse Drama" in d or "Fav Drama" in d:
                v = np.array([0.75, 0.66, 0.0], dtype=np.float32)
            else:
                v = np.array([0.72, 0.0, 0.69], dtype=np.float32)
            vecs.append(v / np.linalg.norm(v))
        return np.stack(vecs, axis=0)

    resolved = {t.id: t for t in [fav1, fav2, fav3, fav4]}
    req = RecommendRequest(
        participants=[
            ParticipantProfile(name="P1", favorite_title_ids=["movie:301", "movie:302"]),
            ParticipantProfile(name="P2", favorite_title_ids=["movie:303", "movie:304"]),
        ],
        selected_platforms=["netflix"],
    )
    engine = EmbeddingEngine(encoder_fn=_mmr_encoder)
    res = recommend_top5(req, resolved, [*clones, diverse_1, diverse_2], engine, mode="demo")

    top_ids = [r.item.id for r in res.recommendations]
    assert len(top_ids) == 5
    # Both diverse candidates must be promoted into the Top 5 instead of 4 identical clones dominating slots 1..4
    assert "movie:320" in top_ids[:3]
    assert "tv:321" in top_ids[:4]


def test_bilingual_tmdb_mood_keywords_clash_penalty_and_semantic_anchor() -> None:
    from app.services.recommender import _compute_mood_boost, get_mood_anchor_vector

    light_comedy = _make_title("movie:401", "Sunny Day", ["Comedia", "Romance"], 98, ["netflix"])
    light_comedy = light_comedy.model_copy(update={"keywords": ["feel-good", "heartwarming"]})

    dark_horror = _make_title("movie:402", "Midnight Killer", ["Terror", "Thriller"], 115, ["netflix"])
    dark_horror = dark_horror.model_copy(update={"keywords": ["serial killer", "gore"]})

    mind_scifi = _make_title("movie:403", "Paradox", ["Ciencia ficción"], 130, ["netflix"])
    mind_scifi = mind_scifi.model_copy(update={"keywords": ["mind-bending", "philosophical"]})

    # 1. Bilingual English keywords boost matching moods & clash penalty strongly demotes horror on "light"
    assert _compute_mood_boost(light_comedy, "light") > 0.10
    assert _compute_mood_boost(dark_horror, "light") <= -0.12
    assert _compute_mood_boost(mind_scifi, "thoughtful") >= 0.08
    assert _compute_mood_boost(dark_horror, "tense") >= 0.06

    # 2. Semantic mood anchor differentiates two pure "Drama" movies by synopsis tone
    warm_drama = _make_title("movie:404", "Warm Drama", ["Drama"], 105, ["netflix"])
    cold_drama = _make_title("movie:405", "Cold Drama", ["Drama"], 105, ["netflix"])

    def _tone_encoder(docs: list[str]) -> np.ndarray:
        vecs = []
        for d in docs:
            if "Vibra ligera" in d or "Warm Drama" in d:
                v = np.array([1.0, 0.0, 0.0], dtype=np.float32)
            else:
                v = np.array([0.0, 1.0, 0.0], dtype=np.float32)
            vecs.append(v / np.linalg.norm(v))
        return np.stack(vecs, axis=0)

    engine = EmbeddingEngine(encoder_fn=_tone_encoder)
    mood_vec = get_mood_anchor_vector(engine, "light")
    assert mood_vec is not None
    item_vecs = engine.embed_titles([warm_drama, cold_drama])

    warm_score = _compute_mood_boost(warm_drama, "light", item_vec=item_vecs[warm_drama.id], mood_vec=mood_vec)
    cold_score = _compute_mood_boost(cold_drama, "light", item_vec=item_vecs[cold_drama.id], mood_vec=mood_vec)
    assert warm_score > cold_score + 0.08
