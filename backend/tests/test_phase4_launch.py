"""Phase 4 tests: safe float16 precomputed embeddings and optional SPA CSP headers."""

from pathlib import Path

import numpy as np

from app.middleware.security import _DEFAULT_CSP, _SPA_CSP, build_security_headers
from app.models.schemas import TitleItem
from app.services.embeddings import EmbeddingEngine


def _sample_title(tid: str, title: str) -> TitleItem:
    return TitleItem(
        id=tid,
        tmdb_id=int(tid.split(":")[1]),
        title=title,
        original_title=title,
        media_type="movie",
        year=2020,
        runtime_minutes=110,
        genres=["Drama"],
        overview="Resumen de prueba.",
        keywords=[],
        director="Dir",
        cast=[],
        mood_tags=[],
        original_language="es",
        rating=7.5,
        poster_url="",
        platforms_mx=["netflix"],
    )


def test_embedding_engine_loads_precomputed_float16_and_skips_model_for_hits(tmp_path: Path) -> None:
    npz_path = tmp_path / "catalog_embeddings.npz"
    model_name = "test-model-v1"
    vec = np.asarray([[0.6, 0.8, 0.0]], dtype=np.float16)
    np.savez_compressed(
        npz_path,
        ids=np.asarray(["movie:1"], dtype=np.str_),
        vectors=vec,
        model_name=np.asarray(model_name),
    )

    engine = EmbeddingEngine(model_name=model_name, encoder_fn=None, precomputed_path=npz_path)
    assert engine.precomputed_count == 1

    # Hit served directly from float16 precomputed index without touching SentenceTransformer
    out = engine.embed_titles([_sample_title("movie:1", "Uno")])
    assert "movie:1" in out
    assert out["movie:1"].dtype == np.float32
    assert np.isclose(float(np.linalg.norm(out["movie:1"])), 1.0, atol=1e-3)


def test_embedding_engine_ignores_mismatched_model_name(tmp_path: Path) -> None:
    npz_path = tmp_path / "mismatch.npz"
    np.savez_compressed(
        npz_path,
        ids=np.asarray(["movie:1"], dtype=np.str_),
        vectors=np.asarray([[1.0, 0.0]], dtype=np.float16),
        model_name=np.asarray("other-model"),
    )

    engine = EmbeddingEngine(model_name="expected-model", encoder_fn=None, precomputed_path=npz_path)
    assert engine.precomputed_count == 0


def test_embedding_engine_falls_back_for_unseen_titles(tmp_path: Path) -> None:
    npz_path = tmp_path / "partial.npz"
    np.savez_compressed(
        npz_path,
        ids=np.asarray(["movie:1"], dtype=np.str_),
        vectors=np.asarray([[1.0, 0.0]], dtype=np.float16),
        model_name=np.asarray("test-model-v1"),
    )
    engine = EmbeddingEngine(model_name="test-model-v1", encoder_fn=None, precomputed_path=npz_path)
    calls: list[list[str]] = []

    def _fake_encoder(texts: list[str]) -> np.ndarray:
        calls.append(texts)
        return np.asarray([[0.0, 1.0] for _ in texts], dtype=np.float32)

    # Swap _get_encoder_locked behavior cleanly via _encoder_fn for the miss
    engine._encoder_fn = _fake_encoder  # type: ignore[attr-defined]
    out = engine.embed_titles(
        [_sample_title("movie:1", "Uno"), _sample_title("movie:2", "Dos")]
    )
    assert len(calls) == 1
    assert len(calls[0]) == 1
    assert "Dos" in calls[0][0]
    assert np.isclose(out["movie:1"][0], 1.0, atol=1e-3)
    assert np.isclose(out["movie:2"][1], 1.0, atol=1e-3)


def test_build_security_headers_spa_csp_only_for_non_api_paths() -> None:
    spa_root = build_security_headers("/", 200, serve_spa=True)
    assert spa_root["Content-Security-Policy"] == _SPA_CSP
    assert "manifest-src 'self'" in spa_root["Content-Security-Policy"]

    spa_api = build_security_headers("/api/game/home", 200, serve_spa=True)
    assert spa_api["Content-Security-Policy"] == _DEFAULT_CSP
    assert spa_api["Cache-Control"] == "no-store"

    api_only_root = build_security_headers("/", 200, serve_spa=False)
    assert api_only_root["Content-Security-Policy"] == _DEFAULT_CSP
