import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

from fastapi import (
    FastAPI,
    HTTPException,
    Query,
    Request,
)
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import AfterValidator

from app.config import settings
from app.middleware.rate_limit import RateLimiterStore, SlidingWindowRateLimiter
from app.middleware.security import (
    MaxBodySizeMiddleware,
    SecurityHeadersMiddleware,
    build_security_headers,
)
from app.models.schemas import (
    SUPPORTED_MOODS,
    SUPPORTED_PLATFORMS,
    SUPPORTED_REGIONS,
    CatalogMetaResponse,
    MediaTypeFilter,
    RegionCode,
    SearchResponse,
    clean_no_control_chars,
)
from app.routers.game import create_game_router
from app.services.catalog_db import catalog_db_available
from app.services.demo_catalog import get_all_genres, get_demo_catalog_count
from app.services.embeddings import EmbeddingEngine
from app.services.game_rooms import GameRoomStore
from app.services.telemetry import TelemetryStore
from app.services.tmdb_client import TMDBCatalogClient

logger = logging.getLogger("sala.api")

embedding_engine = EmbeddingEngine()
catalog_client = TMDBCatalogClient()
rate_limiter_store = RateLimiterStore()
game_store = GameRoomStore()
telemetry_store = TelemetryStore()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    yield
    await catalog_client.aclose()


def _resolve_static_root() -> Path | None:
    raw = settings.static_dir.strip()
    if not raw:
        return None
    candidate = Path(raw).resolve()
    if candidate.is_dir() and (candidate / "index.html").is_file():
        return candidate
    return None


_static_root = _resolve_static_root()

app = FastAPI(
    title="Kinori API",
    description="Group movie & series recommender adapted to regional streaming platforms.",
    version="0.2.0",
    debug=settings.debug,
    docs_url="/docs" if settings.enable_docs else None,
    redoc_url="/redoc" if settings.enable_docs else None,
    openapi_url="/openapi.json" if settings.enable_docs else None,
    lifespan=lifespan,
)
app.state.rate_limiter = rate_limiter_store
app.state.game_store = game_store
app.state.telemetry_store = telemetry_store
app.include_router(
    create_game_router(
        catalog_client=catalog_client,
        embedding_engine=embedding_engine,
        game_store=game_store,
        telemetry_store=telemetry_store,
    )
)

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
    serve_spa=bool(_static_root),
)


def _humanize_validation_error(err: dict, loc_parts: list[str]) -> str:
    """Map Pydantic v2 validation errors to honest Spanish user-facing messages."""
    err_type = str(err.get("type", ""))
    ctx = err.get("ctx") if isinstance(err.get("ctx"), dict) else {}
    raw_msg = str(err.get("msg", "")).strip()

    if err_type == "value_error" and raw_msg:
        if raw_msg.startswith("Value error, "):
            return raw_msg[len("Value error, ") :]
        return raw_msg

    if err_type == "too_long":
        max_len = ctx.get("max_length")
        if any("favorite" in part for part in loc_parts) and max_len is not None:
            return f"Puedes elegir como máximo {max_len} títulos favoritos por participante."
        if max_len is not None:
            return f"Demasiados elementos seleccionados (máximo {max_len})."
        return "Demasiados elementos en la solicitud."

    if err_type == "too_short":
        min_len = ctx.get("min_length")
        if any("platform" in part for part in loc_parts):
            return "Activa al menos una plataforma para continuar."
        if min_len is not None:
            return f"Faltan elementos requeridos (mínimo {min_len})."
        return "Faltan elementos requeridos en la solicitud."

    if err_type == "string_too_long":
        max_len = ctx.get("max_length")
        return (
            f"El texto es demasiado largo (máximo {max_len} caracteres)."
            if max_len is not None
            else "El texto es demasiado largo."
        )

    if err_type == "string_too_short":
        min_len = ctx.get("min_length")
        return (
            f"El texto es demasiado corto (mínimo {min_len} caracteres)."
            if min_len is not None
            else "El texto es demasiado corto."
        )

    if err_type == "missing":
        return "Falta información requerida para completar la solicitud."

    if err_type == "extra_forbidden":
        return "La solicitud incluye campos no permitidos."

    if err_type == "json_invalid":
        return "El formato de la solicitud no es válido."

    if err_type in {"literal_error", "enum"}:
        return "Uno de los filtros u opciones seleccionados no es válido."

    if err_type in {
        "greater_than_equal",
        "less_than_equal",
        "greater_than",
        "less_than",
        "int_parsing",
        "int_type",
        "float_parsing",
        "float_type",
    }:
        return "Un valor numérico de la solicitud está fuera del rango permitido."

    return "Algunos datos enviados no son válidos. Revisa tu selección e intenta de nuevo."


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    _request: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    safe_errors = []
    for err in exc.errors():
        loc_parts = [str(part) for part in err.get("loc", ()) if part != "body"]
        field_name = ".".join(loc_parts) if loc_parts else "request"
        msg = _humanize_validation_error(err, loc_parts)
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
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, type(exc).__name__)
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


@app.get("/health")
async def health() -> dict[str, str]:
    """Health check endpoint."""
    return {
        "status": "ok",
        "mode": "demo" if catalog_client.use_demo else "tmdb",
        "catalog_db": "ok" if catalog_db_available() else "missing",
        "precomputed_embeddings": str(embedding_engine.precomputed_count),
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
        total_demo_titles=get_demo_catalog_count(),
    )


@app.get("/api/search", response_model=SearchResponse)
async def search_titles(
    q: Annotated[str, Query(max_length=100), AfterValidator(clean_no_control_chars)] = "",
    media_type: Annotated[MediaTypeFilter, Query()] = "all",
    limit: Annotated[int, Query(ge=1, le=100)] = 15,
    offset: Annotated[int, Query(ge=0, le=5000)] = 0,
    region: Annotated[RegionCode, Query()] = "MX",
) -> SearchResponse:
    """Search movies and series in TMDB or local FTS5 catalog with pagination."""
    results, mode = await catalog_client.search_titles(
        q,
        media_type=media_type,
        limit=limit,
        region=region,
        offset=offset,
    )
    total = catalog_client.get_last_search_total(fallback=offset + len(results))
    return SearchResponse(
        results=results,
        mode="demo" if mode == "demo" else "tmdb",
        total=total,
        has_more=(offset + len(results)) < total,
    )


if _static_root is not None:
    _assets_dir = _static_root / "assets"
    if _assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str) -> FileResponse:
        """Serve built SPA assets safely with index.html fallback."""
        normalized = full_path.lstrip("/")
        if normalized == "api" or normalized.startswith("api/"):
            raise HTTPException(status_code=404, detail="No encontrado.")
        if normalized:
            candidate = (_static_root / normalized).resolve()
            if candidate.is_relative_to(_static_root) and candidate.is_file():
                return FileResponse(candidate)
        return FileResponse(_static_root / "index.html")
