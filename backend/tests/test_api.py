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
    assert data["total_demo_titles"] >= 100


def test_search_endpoint_finds_demo_titles() -> None:
    resp = client.get("/api/search", params={"q": "Inception", "region": "CO"})
    assert resp.status_code == 200
    data = resp.json()
    assert any(item["id"] == "movie:27205" for item in data["results"])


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


def test_removed_v1_endpoints_return_404() -> None:
    assert client.post("/api/recommend", json={}).status_code == 404
    assert client.post("/api/rooms", json={}).status_code == 404


def test_large_fts5_catalog_accent_insensitive_search_and_pagination() -> None:
    meta = client.get("/api/meta").json()
    assert meta["total_demo_titles"] >= 1500

    # Accent-insensitive FTS5 search ("cuaron" without accent still finds Cuarón)
    accent_resp = client.get("/api/search", params={"q": "cuaron", "limit": 10})
    assert accent_resp.status_code == 200
    accent_data = accent_resp.json()
    accent_ids = {item["id"] for item in accent_data["results"]}
    assert "movie:426426" in accent_ids

    # Paginated browse returns non-overlapping pages and accurate totals
    page1 = client.get("/api/search", params={"q": "", "limit": 20, "offset": 0}).json()
    page2 = client.get("/api/search", params={"q": "", "limit": 20, "offset": 20}).json()
    assert page1["total"] >= 1500
    assert page1["has_more"] is True
    assert len(page1["results"]) == 20
    assert len(page2["results"]) == 20
    ids1 = {item["id"] for item in page1["results"]}
    ids2 = {item["id"] for item in page2["results"]}
    assert ids1.isdisjoint(ids2)


def test_search_handles_reserved_prefix_punctuation_and_region_platforms() -> None:
    meta = client.get("/api/meta").json()
    full_total = meta["total_demo_titles"]

    # Prefix "or" must match titles like Origen instead of falling back to full catalog
    or_resp = client.get("/api/search", params={"q": "or", "limit": 20})
    assert or_resp.status_code == 200
    or_data = or_resp.json()
    assert 0 < or_data["total"] < full_total

    # Punctuation-only query must return empty results, not full catalog
    punct_resp = client.get("/api/search", params={"q": "???", "limit": 20})
    assert punct_resp.status_code == 200
    punct_data = punct_resp.json()
    assert punct_data["results"] == []
    assert punct_data["total"] == 0

    # Spain ("ES") search results must never expose "vix"
    es_resp = client.get("/api/search", params={"q": "roma", "region": "ES", "limit": 20})
    assert es_resp.status_code == 200
    for item in es_resp.json()["results"]:
        assert "vix" not in item["platforms_mx"]
