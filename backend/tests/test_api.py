from fastapi.testclient import TestClient

from app import main as app_main
from app.services.embeddings import EmbeddingEngine
from tests.test_recommender import _deterministic_encoder

# Use fast deterministic encoder in API tests so CI doesn't download model weights
app_main.embedding_engine = EmbeddingEngine(encoder_fn=_deterministic_encoder)
client = TestClient(app_main.app)


def test_health_endpoint() -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["mode"] in ("demo", "tmdb")


def test_meta_endpoint_returns_mx_platforms() -> None:
    resp = client.get("/api/meta")
    assert resp.status_code == 200
    data = resp.json()
    assert set(data["platforms"].keys()) == {"netflix", "prime", "max", "disney", "apple_tv"}
    assert len(data["genres"]) > 5
    assert data["total_demo_titles"] >= 30


def test_search_endpoint_finds_demo_titles() -> None:
    resp = client.get("/api/search", params={"q": "Inception"})
    assert resp.status_code == 200
    data = resp.json()
    assert any(item["id"] == "movie:27205" for item in data["results"])


def test_recommend_endpoint_returns_top_5() -> None:
    payload = {
        "participants": [
            {
                "name": "Ana",
                "favorite_title_ids": ["movie:27205", "movie:329865"],
                "avoided_genres": ["Terror"],
                "max_runtime_minutes": 150,
            },
            {
                "name": "Diego",
                "favorite_title_ids": ["movie:324857", "movie:354912"],
                "avoided_genres": ["Terror"],
                "max_runtime_minutes": 150,
            },
        ],
        "selected_platforms": ["netflix", "prime", "max", "disney", "apple_tv"],
        "media_type_filter": "all",
    }
    resp = client.post("/api/recommend", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["recommendations"]) == 5
    for rec in data["recommendations"]:
        assert rec["item"]["runtime_minutes"] <= 150
        assert "Terror" not in rec["item"]["genres"]
        assert len(rec["explanations"]) == 2


def test_recommend_validates_minimum_participants() -> None:
    payload = {
        "participants": [
            {"name": "Solo", "favorite_title_ids": ["movie:27205", "movie:329865"]},
        ],
        "selected_platforms": ["netflix"],
    }
    resp = client.post("/api/recommend", json=payload)
    assert resp.status_code == 422
