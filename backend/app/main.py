from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import (
    FastAPI,
    Header,
    HTTPException,
    Query,
    Request,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import AfterValidator

from app.config import settings
from app.middleware.rate_limit import RateLimiterStore, SlidingWindowRateLimiter
from app.middleware.security import (
    MaxBodySizeMiddleware,
    SecurityHeadersMiddleware,
    build_security_headers,
)
from app.models.schemas import (
    ROOM_CODE_RE,
    SUPPORTED_MOODS,
    SUPPORTED_PLATFORMS,
    SUPPORTED_REGIONS,
    CatalogMetaResponse,
    MediaTypeFilter,
    RecommendRequest,
    RecommendResponse,
    RegionCode,
    RoomCreateRequest,
    RoomDismissRequest,
    RoomJoinRequest,
    RoomProfileUpdateRequest,
    RoomPublicState,
    RoomSessionResponse,
    RoomSettingsUpdateRequest,
    RoomVoteRequest,
    SearchResponse,
    clean_no_control_chars,
)
from app.services.demo_catalog import get_all_demo_titles, get_all_genres
from app.services.embeddings import EmbeddingEngine
from app.services.recommender import recommend_top5
from app.services.rooms import RoomStore
from app.services.tmdb_client import TMDBCatalogClient

embedding_engine = EmbeddingEngine()
catalog_client = TMDBCatalogClient()
rate_limiter_store = RateLimiterStore()
room_store = RoomStore()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    yield
    await catalog_client.aclose()


app = FastAPI(
    title="Tanda MX API",
    description="Group movie & series recommender adapted to regional streaming platforms.",
    version="0.2.0",
    debug=settings.debug,
    docs_url="/docs" if settings.enable_docs else None,
    redoc_url="/redoc" if settings.enable_docs else None,
    openapi_url="/openapi.json" if settings.enable_docs else None,
    lifespan=lifespan,
)
app.state.rate_limiter = rate_limiter_store
app.state.room_store = room_store

# Registered innermost-to-outermost (Starlette executes add_middleware in LIFO order):
# Outermost -> Innermost: SecurityHeaders -> CORS -> MaxBodySize -> RateLimiter -> Router
app.add_middleware(SlidingWindowRateLimiter, store=rate_limiter_store)
app.add_middleware(MaxBodySizeMiddleware, max_bytes=settings.max_request_body_bytes)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "X-Room-Token"],
    max_age=600,
)
app.add_middleware(
    SecurityHeadersMiddleware,
    enable_docs=settings.enable_docs,
    serve_frontend=settings.serve_frontend,
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    _request: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    safe_errors = []
    for err in exc.errors():
        loc_parts = [str(part) for part in err.get("loc", ()) if part != "body"]
        field_name = ".".join(loc_parts) if loc_parts else "request"
        msg = str(err.get("msg", "Valor inválido."))
        if msg.startswith("Value error, "):
            msg = msg[len("Value error, ") :]
        safe_errors.append({"field": field_name, "message": msg})

    return JSONResponse(
        status_code=422,
        content={
            "detail": "Los datos enviados no son válidos.",
            "errors": safe_errors,
        },
    )


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    detail = exc.detail if isinstance(exc.detail, str) else "Solicitud inválida."
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": detail},
        headers=exc.headers,
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, _exc: Exception) -> JSONResponse:
    headers = build_security_headers(
        request.url.path,
        500,
        enable_docs=settings.enable_docs,
    )
    origin = request.headers.get("origin")
    if origin and origin in settings.cors_origin_list:
        headers["Access-Control-Allow-Origin"] = origin
        headers["Vary"] = "Origin"
    return JSONResponse(
        status_code=500,
        content={"detail": "Ocurrió un error interno al procesar la solicitud."},
        headers=headers,
    )


async def _run_recommendation(payload: RecommendRequest) -> RecommendResponse:
    all_loved_ids = list({tid for p in payload.participants for tid in p.favorite_title_ids})
    resolved_titles = await catalog_client.get_titles_by_ids(
        all_loved_ids,
        region=payload.region,
    )

    missing_ids = [tid for tid in all_loved_ids if tid not in resolved_titles]
    if missing_ids:
        bounded_missing = ", ".join(missing_ids[:10])
        raise HTTPException(
            status_code=400,
            detail=f"No se encontraron los títulos solicitados: {bounded_missing}",
        )

    candidates, mode = await catalog_client.get_candidate_pool(
        selected_platforms=payload.selected_platforms,
        media_type=payload.media_type_filter,
        region=payload.region,
        seed_title_ids=all_loved_ids,
    )

    return recommend_top5(
        request=payload,
        resolved_titles=resolved_titles,
        candidates=candidates,
        engine=embedding_engine,
        mode=mode,
    )


@app.get("/health")
async def health() -> dict[str, str]:
    """Health check endpoint."""
    return {
        "status": "ok",
        "mode": "demo" if catalog_client.use_demo else "tmdb",
    }


@app.get("/api/meta", response_model=CatalogMetaResponse)
async def get_meta() -> CatalogMetaResponse:
    """Return available genres, streaming platforms, regions, moods, and catalog mode."""
    return CatalogMetaResponse(
        genres=get_all_genres(),
        platforms=SUPPORTED_PLATFORMS,
        regions=SUPPORTED_REGIONS,
        moods=SUPPORTED_MOODS,
        default_region="MX",
        mode="demo" if catalog_client.use_demo else "tmdb",
        total_demo_titles=len(get_all_demo_titles()),
    )


@app.get("/api/search", response_model=SearchResponse)
async def search_titles(
    q: Annotated[str, Query(max_length=100), AfterValidator(clean_no_control_chars)] = "",
    media_type: Annotated[MediaTypeFilter, Query()] = "all",
    limit: Annotated[int, Query(ge=1, le=50)] = 15,
    region: Annotated[RegionCode, Query()] = "MX",
) -> SearchResponse:
    """Search movies and series in TMDB or offline curated catalog."""
    results, mode = await catalog_client.search_titles(
        q,
        media_type=media_type,
        limit=limit,
        region=region,
    )
    return SearchResponse(results=results, mode="demo" if mode == "demo" else "tmdb")


@app.post("/api/recommend", response_model=RecommendResponse)
async def recommend(payload: RecommendRequest) -> RecommendResponse:
    """Compute Top 5 group recommendations with per-person explanations."""
    return await _run_recommendation(payload)


@app.post("/api/rooms", response_model=RoomSessionResponse)
async def create_room(payload: RoomCreateRequest) -> RoomSessionResponse:
    """Create a new ephemeral multi-device room."""
    return await room_store.create_room(
        host_name=payload.host_name,
        region=payload.region,
        selected_platforms=payload.selected_platforms,
        media_type_filter=payload.media_type_filter,
        group_mood=payload.group_mood,
    )


@app.get("/api/rooms/{code}", response_model=RoomPublicState)
async def get_room(code: str) -> RoomPublicState:
    """Fetch public state of an ephemeral room."""
    return await room_store.get_room_public(code)


@app.post("/api/rooms/{code}/join", response_model=RoomSessionResponse)
async def join_room(code: str, payload: RoomJoinRequest) -> RoomSessionResponse:
    """Join an existing ephemeral room from another device."""
    session = await room_store.join_room(code, payload.name)
    await room_store.broadcast_state(session.room)
    return session


@app.post("/api/rooms/{code}/profile", response_model=RoomPublicState)
async def update_room_profile(
    code: str,
    payload: RoomProfileUpdateRequest,
    x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
) -> RoomPublicState:
    """Update the authenticated caller's choices inside the room."""
    state = await room_store.get_room_public(code)
    resolved = await catalog_client.get_titles_by_ids(
        payload.favorite_title_ids,
        region=state.region,
    )
    missing = [tid for tid in payload.favorite_title_ids if tid not in resolved]
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"No se encontraron los títulos solicitados: {', '.join(missing[:5])}",
        )
    ordered_titles = [resolved[tid] for tid in payload.favorite_title_ids]
    updated = await room_store.update_profile(
        code,
        x_room_token,
        name=payload.name,
        favorite_titles=ordered_titles,
        avoided_genres=payload.avoided_genres,
        max_runtime_minutes=payload.max_runtime_minutes,
        ready=payload.ready,
    )
    await room_store.broadcast_state(updated)
    return updated


@app.post("/api/rooms/{code}/settings", response_model=RoomPublicState)
async def update_room_settings(
    code: str,
    payload: RoomSettingsUpdateRequest,
    x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
) -> RoomPublicState:
    """Update shared room filters (region, platforms, media type, group mood)."""
    updated = await room_store.update_settings(
        code,
        x_room_token,
        region=payload.region,
        selected_platforms=payload.selected_platforms,
        media_type_filter=payload.media_type_filter,
        group_mood=payload.group_mood,
    )
    await room_store.broadcast_state(updated)
    return updated


@app.post("/api/rooms/{code}/recommend", response_model=RoomPublicState)
async def recommend_room(
    code: str,
    x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
) -> RoomPublicState:
    """Compute Top 5 consensus results for the room and broadcast to all connected devices."""
    req, _ = await room_store.build_recommend_request(code, x_room_token)
    results = await _run_recommendation(req)
    updated = await room_store.set_results(code, results)
    await room_store.broadcast_state(updated)
    return updated


@app.post("/api/rooms/{code}/dismiss", response_model=RoomPublicState)
async def dismiss_room_title(
    code: str,
    payload: RoomDismissRequest,
    x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
) -> RoomPublicState:
    """Mark a Top 5 pick as already seen and recalculate replacement shortlist."""
    req, _ = await room_store.add_dismissed_title(code, x_room_token, payload.title_id)
    results = await _run_recommendation(req)
    updated = await room_store.set_results(code, results)
    await room_store.broadcast_state(updated)
    return updated


@app.post("/api/rooms/{code}/vote", response_model=RoomPublicState)
async def vote_room_title(
    code: str,
    payload: RoomVoteRequest,
    x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
) -> RoomPublicState:
    """Cast or clear an upvote/downvote on a Top 5 recommendation inside a room."""
    updated = await room_store.cast_vote(
        code,
        x_room_token,
        title_id=payload.title_id,
        vote=payload.vote,
    )
    await room_store.broadcast_state(updated)
    return updated


@app.post("/api/rooms/{code}/roulette", response_model=RoomPublicState)
async def spin_room_roulette(
    code: str,
    x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
) -> RoomPublicState:
    """Select a tie-breaker winner among top-voted candidates in the room."""
    updated = await room_store.spin_roulette(code, x_room_token)
    await room_store.broadcast_state(updated)
    return updated


@app.post("/api/rooms/{code}/leave")
async def leave_room(
    code: str,
    x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
) -> dict[str, str]:
    """Leave an ephemeral room cleanly."""
    updated = await room_store.leave_room(code, x_room_token)
    if updated is not None:
        await room_store.broadcast_state(updated)
    return {"status": "left"}


def _is_allowed_ws_origin(origin: str | None, host_header: str | None) -> bool:
    if origin is None:
        return True
    if origin in settings.cors_origin_list:
        return True
    if host_header:
        parsed = urlsplit(origin)
        if parsed.scheme.lower() in ("http", "https") and parsed.netloc == host_header:
            return True
    return False


@app.websocket("/api/rooms/{code}/ws")
async def room_websocket(websocket: WebSocket, code: str) -> None:
    """Push live room state updates over WebSocket with strict Origin validation."""
    origin = websocket.headers.get("origin")
    host_header = websocket.headers.get("host")
    if not _is_allowed_ws_origin(origin, host_header):
        await websocket.close(code=1008)
        return

    if not ROOM_CODE_RE.fullmatch(code.strip().upper()):
        await websocket.close(code=1008)
        return

    initial_state = await room_store.connect_ws(code, websocket)
    if initial_state is None:
        await websocket.close(code=1008)
        return

    await websocket.accept()
    try:
        await websocket.send_json(
            {"type": "room_state", "room": initial_state.model_dump(mode="json")}
        )
        while True:
            msg = await websocket.receive_text()
            if len(msg) > 512:
                await websocket.close(code=1009)
                break
    except WebSocketDisconnect:
        pass
    finally:
        await room_store.disconnect_ws(code, websocket)


def _resolve_frontend_dist() -> Path:
    raw = Path(settings.frontend_dist_dir)
    if raw.is_absolute():
        return raw.resolve()
    backend_root = Path(__file__).resolve().parents[1]
    return (backend_root / raw).resolve()


def register_frontend_routes(target_app: FastAPI, dist_dir: Path) -> bool:
    """Mount static SPA routes when a compiled frontend build exists."""
    resolved_dist = dist_dir.resolve()
    index_file = resolved_dist / "index.html"
    if not index_file.is_file():
        return False

    @target_app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str) -> FileResponse:
        cleaned = full_path.lstrip("/")
        if cleaned == "api" or cleaned.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        if cleaned:
            candidate = (resolved_dist / cleaned).resolve()
            if candidate.is_relative_to(resolved_dist) and candidate.is_file():
                return FileResponse(candidate)
        return FileResponse(index_file)

    return True


if settings.serve_frontend:
    register_frontend_routes(app, _resolve_frontend_dist())
