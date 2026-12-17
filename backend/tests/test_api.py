import pytest
from fastapi.testclient import TestClient

from app import main as app_main
from app.services.embeddings import EmbeddingEngine
from tests.test_recommender import _deterministic_encoder

# Use fast deterministic encoder in API tests so CI doesn't download model weights
app_main.embedding_engine = EmbeddingEngine(encoder_fn=_deterministic_encoder)
client = TestClient(app_main.app)


@pytest.fixture(autouse=True)
def _reset_stores() -> None:
    app_main.app.state.rate_limiter.reset()
    app_main.app.state.room_store.reset()


def test_health_endpoint() -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["mode"] in ("demo", "tmdb")


def test_meta_endpoint_returns_expanded_platforms_regions_and_moods() -> None:
    resp = client.get("/api/meta")
    assert resp.status_code == 200
    data = resp.json()
    assert set(data["platforms"].keys()) == {
        "netflix",
        "prime",
        "max",
        "disney",
        "apple_tv",
        "vix",
        "paramount",
        "crunchyroll",
        "mubi",
    }
    assert set(data["regions"].keys()) == {"MX", "CO", "AR", "CL", "PE", "ES", "US"}
    assert set(data["moods"].keys()) == {"any", "light", "tense", "thoughtful", "epic", "nostalgic"}
    assert len(data["genres"]) > 5
    assert data["total_demo_titles"] >= 60


def test_search_endpoint_finds_demo_titles() -> None:
    resp = client.get("/api/search", params={"q": "Inception", "region": "CO"})
    assert resp.status_code == 200
    data = resp.json()
    assert any(item["id"] == "movie:27205" for item in data["results"])


def test_recommend_endpoint_returns_top_5_with_mood_and_exclusions() -> None:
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
        "selected_platforms": ["netflix", "prime", "max", "disney", "apple_tv", "crunchyroll"],
        "media_type_filter": "all",
        "region": "CO",
        "group_mood": "light",
        "excluded_title_ids": ["tv:202555"],
    }
    resp = client.post("/api/recommend", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert data["region"] == "CO"
    assert data["group_mood"] == "light"
    assert len(data["recommendations"]) == 5
    for rec in data["recommendations"]:
        assert rec["item"]["id"] != "tv:202555"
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


def test_search_matches_director_and_cast() -> None:
    director_resp = client.get("/api/search", params={"q": "Cuarón"})
    assert director_resp.status_code == 200
    ids_dir = {item["id"] for item in director_resp.json()["results"]}
    assert "movie:426426" in ids_dir  # Roma
    assert "movie:1391" in ids_dir  # Y Tu Mamá También

    cast_resp = client.get("/api/search", params={"q": "Gael García"})
    assert cast_resp.status_code == 200
    ids_cast = {item["id"] for item in cast_resp.json()["results"]}
    assert "movie:55" in ids_cast  # Amores Perros


def test_recommend_es_region_filters_out_vix() -> None:
    payload = {
        "participants": [
            {"name": "Ana", "favorite_title_ids": ["movie:27205", "movie:329865"]},
            {"name": "Luis", "favorite_title_ids": ["movie:354912", "movie:546554"]},
        ],
        "selected_platforms": ["vix", "netflix"],
        "region": "ES",
    }
    resp = client.post("/api/recommend", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["recommendations"]) > 0
    for rec in data["recommendations"]:
        assert "vix" not in rec["item"]["platforms_mx"]
        assert "netflix" in rec["item"]["platforms_mx"]
