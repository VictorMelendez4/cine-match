from typing import Annotated

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.models.schemas import (
    MX_PLATFORMS,
    CatalogMetaResponse,
    MediaTypeFilter,
    RecommendRequest,
    RecommendResponse,
    SearchResponse,
)
from app.services.demo_catalog import get_all_demo_titles, get_all_genres
from app.services.embeddings import EmbeddingEngine
from app.services.recommender import recommend_top5
from app.services.tmdb_client import TMDBCatalogClient

app = FastAPI(
    title="CineMatch API",
    description="Group movie & series recommender adapted to Mexico streaming platforms.",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

embedding_engine = EmbeddingEngine()
catalog_client = TMDBCatalogClient()


@app.get("/health")
async def health() -> dict[str, str]:
    """Health check endpoint."""
    return {
        "status": "ok",
        "mode": "demo" if catalog_client.use_demo else "tmdb",
    }


@app.get("/api/meta", response_model=CatalogMetaResponse)
async def get_meta() -> CatalogMetaResponse:
    """Return available genres, Mexico streaming platforms, and catalog mode."""
    return CatalogMetaResponse(
        genres=get_all_genres(),
        platforms=MX_PLATFORMS,
        mode="demo" if catalog_client.use_demo else "tmdb",
        total_demo_titles=len(get_all_demo_titles()),
    )


@app.get("/api/search", response_model=SearchResponse)
async def search_titles(
    q: Annotated[str, Query(max_length=100)] = "",
    media_type: Annotated[MediaTypeFilter, Query()] = "all",
    limit: Annotated[int, Query(ge=1, le=30)] = 15,
) -> SearchResponse:
    """Search movies and series in TMDB or offline Mexico demo catalog."""
    results, mode = await catalog_client.search_titles(q, media_type=media_type, limit=limit)
    return SearchResponse(results=results, mode="demo" if mode == "demo" else "tmdb")


@app.post("/api/recommend", response_model=RecommendResponse)
async def recommend(payload: RecommendRequest) -> RecommendResponse:
    """Compute Top 5 group recommendations with per-person explanations."""
    all_loved_ids = list({tid for p in payload.participants for tid in p.favorite_title_ids})
    resolved_titles = await catalog_client.get_titles_by_ids(all_loved_ids)

    missing_ids = [tid for tid in all_loved_ids if tid not in resolved_titles]
    if missing_ids:
        raise HTTPException(
            status_code=400,
            detail=f"No se encontraron los títulos solicitados: {', '.join(missing_ids)}",
        )

    candidates, mode = await catalog_client.get_candidate_pool(
        selected_platforms=payload.selected_platforms,
        media_type=payload.media_type_filter,
    )

    return recommend_top5(
        request=payload,
        resolved_titles=resolved_titles,
        candidates=candidates,
        engine=embedding_engine,
        mode=mode,
    )
