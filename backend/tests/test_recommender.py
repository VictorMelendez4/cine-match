import numpy as np

from app.models.schemas import ParticipantProfile, RecommendRequest, TitleItem
from app.services.embeddings import EmbeddingEngine
from app.services.recommender import compute_effective_max_runtime, recommend_top5


def _make_title(
    tid: str,
    title: str,
    genres: list[str],
    runtime: int,
    platforms: list[str],
    media_type: str = "movie",
    rating: float = 8.0,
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


def test_filters_avoided_genres_runtime_and_mx_platforms() -> None:
    fav1 = _make_title("movie:1", "SciFi Uno", ["Ciencia ficción"], 110, ["netflix"])
    fav2 = _make_title("movie:2", "SciFi Dos", ["Ciencia ficción", "Acción"], 115, ["prime"])
    fav3 = _make_title("movie:3", "Anim Uno", ["Animación", "Comedia"], 95, ["disney"])
    fav4 = _make_title("movie:4", "Anim Dos", ["Animación"], 100, ["disney"])

    # Should be excluded by avoided genre ("Terror")
    bad_horror = _make_title("movie:10", "Susto", ["Terror", "Ciencia ficción"], 90, ["netflix"])
    # Should be excluded by runtime (> 120)
    too_long = _make_title("movie:11", "Larga", ["Ciencia ficción", "Animación"], 160, ["netflix"])
    # Should be excluded by platform (only on apple_tv, not selected)
    wrong_platform = _make_title("movie:12", "Apple Only", ["Ciencia ficción"], 100, ["apple_tv"])
    # Valid match
    good_match = _make_title("movie:13", "Ideal Grupal", ["Ciencia ficción", "Animación"], 105, ["netflix"])

    resolved = {t.id: t for t in [fav1, fav2, fav3, fav4]}
    candidates = [fav1, fav2, fav3, fav4, bad_horror, too_long, wrong_platform, good_match]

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
        selected_platforms=["netflix", "prime", "disney"],
    )

    engine = EmbeddingEngine(encoder_fn=_deterministic_encoder)
    res = recommend_top5(req, resolved, candidates, engine, mode="demo")

    assert res.effective_max_runtime == 120
    assert res.total_candidates_evaluated == 1
    assert len(res.recommendations) == 1
    assert res.recommendations[0].item.id == "movie:13"
    assert len(res.recommendations[0].explanations) == 2
    assert res.recommendations[0].explanations[0].participant_name == "Ana"
    assert res.recommendations[0].explanations[1].participant_name == "Diego"


def test_fairness_scoring_prefers_balanced_candidate() -> None:
    fav1 = _make_title("movie:1", "SciFi A", ["Ciencia ficción"], 100, ["netflix"])
    fav2 = _make_title("movie:2", "SciFi B", ["Ciencia ficción"], 100, ["netflix"])
    fav3 = _make_title("movie:3", "Drama A", ["Drama"], 100, ["netflix"])
    fav4 = _make_title("movie:4", "Drama B", ["Drama"], 100, ["netflix"])

    # Polarizing: great for Ana, poor for Diego
    polarizing = _make_title("movie:20", "Pura SciFi", ["Ciencia ficción"], 100, ["netflix"], rating=9.0)
    # Balanced: satisfies both Ana and Diego
    balanced = _make_title("movie:21", "SciFi y Drama", ["Ciencia ficción", "Drama"], 100, ["netflix"], rating=8.0)

    resolved = {t.id: t for t in [fav1, fav2, fav3, fav4]}
    candidates = [polarizing, balanced]

    req = RecommendRequest(
        participants=[
            ParticipantProfile(name="Ana", favorite_title_ids=["movie:1", "movie:2"]),
            ParticipantProfile(name="Diego", favorite_title_ids=["movie:3", "movie:4"]),
        ],
        selected_platforms=["netflix"],
    )

    engine = EmbeddingEngine(encoder_fn=_deterministic_encoder)
    res = recommend_top5(req, resolved, candidates, engine, mode="demo")

    assert res.recommendations[0].item.id == "movie:21"
    assert res.recommendations[0].min_person_score > res.recommendations[1].min_person_score
