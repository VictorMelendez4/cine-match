import json
import socket
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError

from app import main as app_main
from app.config import Settings
from app.middleware.rate_limit import RateLimiterStore, extract_client_ip
from app.middleware.security import MaxBodySizeMiddleware
from app.services.embeddings import EmbeddingEngine
from app.services.tmdb_client import TMDBCatalogClient
from app.services.url_safety import (
    ALLOWED_POSTER_HOSTS,
    ALLOWED_TMDB_API_HOSTS,
    is_safe_poster_url,
    validate_outbound_url,
)
from tests.test_recommender import _deterministic_encoder

app_main.embedding_engine = EmbeddingEngine(encoder_fn=_deterministic_encoder)
client = TestClient(app_main.app, raise_server_exceptions=False)


def _valid_recommend_payload() -> dict[str, Any]:
    return {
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
                "avoided_genres": [],
                "max_runtime_minutes": 140,
            },
        ],
        "selected_platforms": ["netflix", "prime"],
        "media_type_filter": "all",
    }


def _assert_security_headers(headers: Any, *, expect_no_store: bool = False) -> None:
    assert headers.get("x-content-type-options") == "nosniff"
    assert headers.get("x-frame-options") == "DENY"
    assert headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert "camera=()" in headers.get("permissions-policy", "")
    assert headers.get("cross-origin-opener-policy") == "same-origin"
    assert headers.get("cross-origin-resource-policy") == "same-site"
    csp = headers.get("content-security-policy", "")
    assert "default-src 'none'" in csp
    assert "frame-ancestors 'none'" in csp
    if expect_no_store:
        assert headers.get("cache-control") == "no-store"


@pytest.fixture(autouse=True)
def _reset_rate_limiter() -> None:
    app_main.app.state.rate_limiter.reset()


def test_app_metadata_and_docs_disabled_by_default() -> None:
    assert app_main.app.title == "Tanda MX API"
    assert app_main.app.debug is False
    for doc_path in ("/docs", "/redoc", "/openapi.json"):
        resp = client.get(doc_path)
        assert resp.status_code == 404
        _assert_security_headers(resp.headers, expect_no_store=True)


def test_security_headers_and_cache_control_on_success_and_errors() -> None:
    health_resp = client.get("/health")
    assert health_resp.status_code == 200
    _assert_security_headers(health_resp.headers, expect_no_store=False)

    rec_resp = client.post("/api/recommend", json=_valid_recommend_payload())
    assert rec_resp.status_code == 200
    _assert_security_headers(rec_resp.headers, expect_no_store=True)

    not_found_resp = client.get("/no-existe")
    assert not_found_resp.status_code == 404
    _assert_security_headers(not_found_resp.headers, expect_no_store=True)


def test_strict_cors_allowed_and_disallowed_origins() -> None:
    allowed_origin = "http://localhost:5173"
    preflight_ok = client.options(
        "/api/recommend",
        headers={
            "Origin": allowed_origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
        },
    )
    assert preflight_ok.status_code == 200
    assert preflight_ok.headers.get("access-control-allow-origin") == allowed_origin
    assert preflight_ok.headers.get("access-control-allow-credentials") != "true"
    assert "DELETE" not in preflight_ok.headers.get("access-control-allow-methods", "")
    _assert_security_headers(preflight_ok.headers)

    preflight_bad = client.options(
        "/api/recommend",
        headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert preflight_bad.status_code == 400
    assert "access-control-allow-origin" not in preflight_bad.headers
    _assert_security_headers(preflight_bad.headers, expect_no_store=True)

    get_bad = client.get("/health", headers={"Origin": "https://evil.example"})
    assert get_bad.status_code == 200
    assert "access-control-allow-origin" not in get_bad.headers


@pytest.mark.parametrize(
    "bad_origins",
    [
        "*",
        "http://localhost:5173,*",
        "ftp://localhost:5173",
        "https://user:pass@localhost:5173",
        "https://localhost:5173/api",
        "https://localhost:5173?foo=bar",
        "https://localhost:5173#frag",
    ],
)
def test_config_rejects_unsafe_cors_origins(bad_origins: str) -> None:
    with pytest.raises(ValidationError):
        Settings(cors_origins=bad_origins)


def test_oversized_payload_returns_413_with_security_and_cors_headers() -> None:
    oversized = b'{"participants": [], "pad": "' + (b"x" * 70_000) + b'"}'
    resp = client.post(
        "/api/recommend",
        content=oversized,
        headers={
            "Content-Type": "application/json",
            "Origin": "http://localhost:5173",
        },
    )
    assert resp.status_code == 413
    assert resp.json()["detail"] == "La solicitud excede el tamaño máximo permitido."
    assert resp.headers.get("access-control-allow-origin") == "http://localhost:5173"
    _assert_security_headers(resp.headers, expect_no_store=True)


async def test_streaming_chunked_body_over_limit_returns_413_and_invalid_content_length_returns_400() -> None:
    async def dummy_app(scope: Any, receive: Any, send: Any) -> None:
        while True:
            msg = await receive()
            if not msg.get("more_body", False):
                break
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"{}", "more_body": False})

    middleware = MaxBodySizeMiddleware(dummy_app, max_bytes=1024)

    async def run_asgi(headers: list[tuple[bytes, bytes]], chunks: list[bytes]) -> tuple[int, dict[str, Any]]:
        sent: list[dict[str, Any]] = []
        idx = 0

        async def receive() -> dict[str, Any]:
            nonlocal idx
            if idx < len(chunks):
                chunk = chunks[idx]
                idx += 1
                return {"type": "http.request", "body": chunk, "more_body": idx < len(chunks)}
            return {"type": "http.request", "body": b"", "more_body": False}

        async def send(message: dict[str, Any]) -> None:
            sent.append(message)

        scope = {
            "type": "http",
            "method": "POST",
            "path": "/api/recommend",
            "headers": headers,
        }
        await middleware(scope, receive, send)
        status = sent[0]["status"]
        body = json.loads(sent[1]["body"].decode("utf-8"))
        return status, body

    for bad_cl in (b"-5", b"not-a-number", b"1_000", b"+10"):
        status, body = await run_asgi([(b"content-length", bad_cl)], [b"{}"])
        assert status == 400
        assert body["detail"] == "Encabezado Content-Length inválido."

    # Streaming chunks without Content-Length exceeding max_bytes (1024)
    status, body = await run_asgi([(b"transfer-encoding", b"chunked")], [b"a" * 600, b"b" * 600])
    assert status == 413
    assert body["detail"] == "La solicitud excede el tamaño máximo permitido."


def test_rate_limit_enforced_with_retry_after_and_options_bypass(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(app_main.settings, "rate_limit_recommend_per_min", 2)
    monkeypatch.setattr(app_main.settings, "rate_limit_read_per_min", 3)

    payload = _valid_recommend_payload()
    headers = {"Origin": "http://localhost:5173"}

    assert client.post("/api/recommend", json=payload, headers=headers).status_code == 200
    assert client.post("/api/recommend", json=payload, headers=headers).status_code == 200

    blocked = client.post("/api/recommend", json=payload, headers=headers)
    assert blocked.status_code == 429
    assert int(blocked.headers["retry-after"]) >= 1
    assert blocked.headers["x-ratelimit-limit"] == "2"
    assert blocked.headers["x-ratelimit-remaining"] == "0"
    assert blocked.headers.get("access-control-allow-origin") == "http://localhost:5173"
    _assert_security_headers(blocked.headers, expect_no_store=True)

    # OPTIONS preflight is never rate-limited
    preflight = client.options(
        "/api/recommend",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert preflight.status_code == 200

    # Fallback bucket throttles random 404 probes
    for _ in range(3):
        assert client.get("/random-probe-url").status_code == 404
    probe_blocked = client.get("/random-probe-url")
    assert probe_blocked.status_code == 429


def test_trusted_proxy_xff_parsing_and_lru_eviction(monkeypatch: pytest.MonkeyPatch) -> None:
    # Untrusted peer cannot spoof X-Forwarded-For
    scope_untrusted: dict[str, Any] = {
        "client": ("198.51.100.10", 1234),
        "headers": [(b"x-forwarded-for", b"203.0.113.99")],
    }
    assert extract_client_ip(scope_untrusted, frozenset()) == "198.51.100.10"

    # Client None falls back to unknown
    assert extract_client_ip({"client": None, "headers": []}, frozenset()) == "unknown"

    # Trusted proxy parses XFF right-to-left skipping trusted hops
    trusted = frozenset({"127.0.0.1", "10.0.0.1"})
    scope_trusted: dict[str, Any] = {
        "client": ("127.0.0.1", 1234),
        "headers": [(b"x-forwarded-for", b"203.0.113.5, 198.51.100.42, 10.0.0.1")],
    }
    assert extract_client_ip(scope_trusted, trusted) == "198.51.100.42"

    # Rate limit via ASGI TestClient with trusted proxy separates distinct clients
    monkeypatch.setattr(app_main.settings, "trusted_proxy_ips", "testclient")
    monkeypatch.setattr(app_main.settings, "rate_limit_read_per_min", 1)
    assert client.get("/health", headers={"X-Forwarded-For": "203.0.113.1"}).status_code == 200
    assert client.get("/health", headers={"X-Forwarded-For": "203.0.113.1"}).status_code == 429
    assert client.get("/health", headers={"X-Forwarded-For": "203.0.113.2"}).status_code == 200


async def test_rate_limiter_store_bounds_memory_with_lru() -> None:
    store = RateLimiterStore(max_clients=3, window_seconds=60)
    for idx in range(10):
        allowed, _, _ = await store.check_and_record(f"198.51.100.{idx}", "read", 5)
        assert allowed is True
    assert store.tracked_entry_count() == 3


@pytest.mark.parametrize(
    "mutator",
    [
        lambda p: p.update({"unexpected": "extra"}),
        lambda p: p["participants"][0].update({"admin": True}),
        lambda p: p["participants"][0].update({"favorite_title_ids": ["movie:27205", "movie:27205"]}),
        lambda p: p["participants"][0].update({"favorite_title_ids": ["movie:0", "movie:27205"]}),
        lambda p: p["participants"][0].update({"favorite_title_ids": ["movie:01", "movie:27205"]}),
        lambda p: p["participants"][0].update({"favorite_title_ids": ["movie:123;DROP", "movie:27205"]}),
        lambda p: p["participants"][0].update({"favorite_title_ids": ["movie:\u0661\u0662", "movie:27205"]}),
        lambda p: p["participants"][0].update({"favorite_title_ids": ["movie:\u00b2", "movie:27205"]}),
        lambda p: p["participants"][0].update({"favorite_title_ids": ["movie:1\x00", "movie:27205"]}),
        lambda p: p["participants"][0].update({"favorite_title_ids": ["../etc/passwd", "movie:27205"]}),
        lambda p: p["participants"][0].update({"name": "   "}),
        lambda p: p["participants"][0].update({"name": "Ana\x00"}),
        lambda p: p["participants"][0].update({"name": "Ana\r\n"}),
        lambda p: p["participants"][0].update({"avoided_genres": ["   "]}),
        lambda p: p["participants"][0].update({"avoided_genres": ["Terror\x07"]}),
        lambda p: p["participants"][0].update({"avoided_genres": ["Terror\r\n"]}),
        lambda p: p["participants"][0].update({"max_runtime_minutes": 10}),
        lambda p: p["participants"][0].update({"max_runtime_minutes": 500}),
        lambda p: p.update({"selected_platforms": []}),
        lambda p: p.update({"selected_platforms": ["hulu"]}),
    ],
)
def test_strict_schema_validation_rejects_malformed_payloads(mutator: Any) -> None:
    payload = _valid_recommend_payload()
    mutator(payload)
    resp = client.post("/api/recommend", json=payload)
    assert resp.status_code == 422
    body = resp.json()
    assert body["detail"] == "Los datos enviados no son válidos."
    assert "errors" in body
    serialized = json.dumps(body)
    assert "input" not in body
    assert "Traceback" not in serialized
    assert "C:\\" not in serialized
    _assert_security_headers(resp.headers, expect_no_store=True)


def test_search_query_validation_allows_empty_and_rejects_control_chars() -> None:
    ok_empty = client.get("/api/search", params={"q": ""})
    assert ok_empty.status_code == 200

    for bad_q in ("test\x00", "test\n", "test\r", "a" * 101):
        resp = client.get("/api/search", params={"q": bad_q})
        assert resp.status_code == 422
        _assert_security_headers(resp.headers, expect_no_store=True)


def test_ssrf_and_url_safety_blocks_unsafe_targets(monkeypatch: pytest.MonkeyPatch) -> None:
    assert (
        validate_outbound_url("https://api.themoviedb.org/3", ALLOWED_TMDB_API_HOSTS)
        == "https://api.themoviedb.org/3"
    )

    bad_urls = [
        "http://api.themoviedb.org/3",
        "https://evil.example/3",
        "https://127.0.0.1/3",
        "https://169.254.169.254/latest/meta-data/",
        "https://10.0.0.1/3",
        "https://[::1]/3",
        "https://user:pass@api.themoviedb.org/3",
        "https://api.themoviedb.org:8443/3",
        "https://api.themoviedb.org/3/../secret",
        "javascript:alert(1)",
    ]
    for url in bad_urls:
        with pytest.raises(ValueError):
            validate_outbound_url(url, ALLOWED_TMDB_API_HOSTS)

    # DNS rebinding / private IP resolution blocked
    def fake_getaddrinfo(*_args: Any, **_kwargs: Any) -> list[Any]:
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("169.254.169.254", 443))]

    monkeypatch.setattr(socket, "getaddrinfo", fake_getaddrinfo)
    with pytest.raises(ValueError):
        validate_outbound_url("https://api.themoviedb.org/3", ALLOWED_TMDB_API_HOSTS, resolve_dns=True)

    # Poster URL checks
    assert is_safe_poster_url("") is True
    assert is_safe_poster_url("https://image.tmdb.org/t/p/w500/abc.jpg") is True
    assert is_safe_poster_url("https://static.tvmaze.com/uploads/images/medium_portrait/1/1.jpg") is True
    assert is_safe_poster_url("https://m.media-amazon.com/images/M/abc.jpg") is True
    for bad_poster in (
        "http://image.tmdb.org/t/p/w500/abc.jpg",
        "https://evil.example/a.jpg",
        "javascript:alert(1)",
        "https://image.tmdb.org/t/p/w500/abc.jpg?token=1",
        "https://image.tmdb.org/t/p/w500/abc.jpg#frag",
        "https://image.tmdb.org/",
    ):
        assert is_safe_poster_url(bad_poster) is False


def test_config_secrets_and_validators() -> None:
    cfg = Settings(tmdb_api_key=SecretStr("super-secret-tmdb-key-12345"))
    assert "super-secret-tmdb-key-12345" not in repr(cfg)
    assert "super-secret-tmdb-key-12345" not in str(cfg)

    with pytest.raises(ValidationError):
        Settings(tmdb_base_url="http://api.themoviedb.org/3")

    with pytest.raises(ValidationError):
        Settings(tmdb_base_url="https://169.254.169.254/latest/meta-data")

    with pytest.raises(ValidationError):
        Settings(embedding_model="../../evil-model")


async def test_tmdb_client_uses_safe_defaults_rejects_bad_poster_and_falls_back_safely(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(app_main.settings, "demo_mode", False)
    tmdb_client = TMDBCatalogClient(api_key="fake-secret-key-999")
    http_client = tmdb_client._get_client()
    assert http_client.follow_redirects is False

    # DNS check returns public IP, transport fails safely -> falls back to demo without leaking secret
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *_args, **_kwargs: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("13.224.0.1", 443))],
    )

    async def failing_get(*_args: Any, **_kwargs: Any) -> Any:
        raise httpx.ConnectError("connect failed with fake-secret-key-999")

    monkeypatch.setattr(http_client, "get", failing_get)
    results, mode = await tmdb_client.search_titles("Inception")
    assert mode == "demo"
    assert len(results) >= 1

    # Valid JSON with malicious poster_path drops unsafe poster_url
    class MockResponse:
        def __init__(self, payload: dict[str, Any]) -> None:
            self._payload = payload

        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict[str, Any]:
            return self._payload

    async def ok_get(*_args: Any, **_kwargs: Any) -> MockResponse:
        return MockResponse(
            {
                "id": 999,
                "title": "Prueba Segura",
                "original_title": "Safe Test",
                "release_date": "2024-01-01",
                "runtime": 100,
                "genres": [{"name": "Drama"}],
                "overview": "Resumen",
                "keywords": {"keywords": []},
                "vote_average": 8.1,
                "poster_path": "//evil.example/phish.jpg",
                "watch/providers": {"results": {"MX": {"flatrate": [{"provider_id": 8}]}}},
            }
        )

    monkeypatch.setattr(http_client, "get", ok_get)
    item = await tmdb_client._fetch_title_details("movie", 999)
    assert item is not None
    assert item.poster_url == ""
    assert is_safe_poster_url(item.poster_url)
    assert ALLOWED_POSTER_HOSTS  # exported constant accessible

    await tmdb_client.aclose()


def test_unhandled_exception_returns_safe_500_without_traceback_or_paths(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def boom(*_args: Any, **_kwargs: Any) -> Any:
        raise RuntimeError("secret_key=TOPSECRET path=/srv/tanda-mx/backend/app/main.py")

    monkeypatch.setattr(app_main.catalog_client, "search_titles", boom)
    resp = client.get("/api/search", params={"q": "Inception"})
    assert resp.status_code == 500
    body = resp.json()
    assert body == {"detail": "Ocurrió un error interno al procesar la solicitud."}
    raw_text = resp.text
    assert "TOPSECRET" not in raw_text
    assert "/srv/tanda-mx" not in raw_text
    assert "RuntimeError" not in raw_text
    assert "Traceback" not in raw_text
    _assert_security_headers(resp.headers, expect_no_store=True)


async def test_full_app_streaming_413_duplicate_cl_400_and_concurrency_burst_429() -> None:
    import asyncio

    # 1. Full ASGI stack streaming chunked body > 65_536 bytes without Content-Length
    async def oversized_stream() -> Any:
        for _ in range(70):
            yield b"x" * 1024

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app_main.app),
        base_url="http://testserver",
    ) as async_client:
        stream_resp = await async_client.post(
            "/api/recommend",
            content=oversized_stream(),
            headers={"Origin": "http://localhost:5173", "Content-Type": "application/json"},
        )
        assert stream_resp.status_code == 413
        assert stream_resp.headers.get("access-control-allow-origin") == "http://localhost:5173"
        _assert_security_headers(stream_resp.headers, expect_no_store=True)

        # 2. Concurrency burst of 25 simultaneous POST /api/recommend requests -> exact 20 pass, 5 get 429
        app_main.app.state.rate_limiter.reset()
        payload = _valid_recommend_payload()
        burst_resps = await asyncio.gather(
            *[
                async_client.post(
                    "/api/recommend",
                    json=payload,
                    headers={"Origin": "http://localhost:5173"},
                )
                for _ in range(25)
            ]
        )
        statuses = [r.status_code for r in burst_resps]
        assert statuses.count(200) == 20
        limited = [r for r in burst_resps if r.status_code == 429]
        assert len(limited) == 5
        for r in limited:
            assert int(r.headers["retry-after"]) >= 1
            assert r.headers.get("access-control-allow-origin") == "http://localhost:5173"
            _assert_security_headers(r.headers, expect_no_store=True)

    # 3. Duplicate mismatched Content-Length headers through full ASGI app -> 400 + CORS + security headers
    app_main.app.state.rate_limiter.reset()
    sent: list[dict[str, Any]] = []

    async def recv_once() -> dict[str, Any]:
        return {"type": "http.request", "body": b"{}", "more_body": False}

    async def cap_send(message: dict[str, Any]) -> None:
        sent.append(message)

    scope: dict[str, Any] = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": "/api/recommend",
        "raw_path": b"/api/recommend",
        "query_string": b"",
        "headers": [
            (b"origin", b"http://localhost:5173"),
            (b"content-length", b"10"),
            (b"content-length", b"20"),
        ],
        "client": ("198.51.100.1", 12345),
        "server": ("testserver", 80),
    }
    await app_main.app(scope, recv_once, cap_send)
    assert sent[0]["status"] == 400
    hdrs = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in sent[0]["headers"]}
    assert hdrs.get("access-control-allow-origin") == "http://localhost:5173"
    _assert_security_headers(hdrs, expect_no_store=True)


async def test_ssrf_ipv4_mapped_ipv6_userinfo_and_tmdb_302_redirect_blocked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for bad_url in (
        "https://[::ffff:127.0.0.1]/3",
        "https://[::ffff:169.254.169.254]/3",
        "https://api.themoviedb.org@evil.com/3",
    ):
        with pytest.raises(ValueError):
            validate_outbound_url(bad_url, ALLOWED_TMDB_API_HOSTS)

    monkeypatch.setattr(app_main.settings, "demo_mode", False)
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *_args, **_kwargs: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("13.224.0.1", 443))],
    )
    secret = "tmdb-secret-redirect-probe-999"
    tmdb_client = TMDBCatalogClient(api_key=secret)
    http_client = tmdb_client._get_client()

    async def redirect_get(*_args: Any, **_kwargs: Any) -> httpx.Response:
        return httpx.Response(
            302,
            headers={"Location": "http://169.254.169.254/latest/meta-data/"},
            content=b"",
        )

    monkeypatch.setattr(http_client, "get", redirect_get)
    results, mode = await tmdb_client.search_titles("Inception")
    assert mode == "demo"
    assert len(results) >= 1
    assert await tmdb_client._fetch_title_details("movie", 999) is None
    assert secret not in repr(tmdb_client)
    await tmdb_client.aclose()


def test_spa_security_headers_and_same_origin_ws() -> None:
    from app.middleware.security import build_security_headers

    spa_headers = build_security_headers("/", 200, serve_frontend=True)
    assert "script-src 'self'" in spa_headers["Content-Security-Policy"]
    assert "connect-src 'self' ws: wss:" in spa_headers["Content-Security-Policy"]

    api_headers = build_security_headers("/api/meta", 200, serve_frontend=True)
    assert "default-src 'none'" in api_headers["Content-Security-Policy"]

    assert app_main._is_allowed_ws_origin("https://tanda-mx.onrender.com", "tanda-mx.onrender.com")
    assert not app_main._is_allowed_ws_origin("https://evil.example", "tanda-mx.onrender.com")


def test_register_frontend_routes_serves_spa_and_blocks_api_fallback(tmp_path: Any) -> None:
    from fastapi import FastAPI

    dist_dir = tmp_path / "dist"
    assets_dir = dist_dir / "assets"
    assets_dir.mkdir(parents=True)
    (dist_dir / "index.html").write_text("<html><body>Tanda SPA</body></html>", encoding="utf-8")
    (assets_dir / "app.js").write_text("console.log('ok');", encoding="utf-8")

    spa_app = FastAPI()
    assert app_main.register_frontend_routes(spa_app, dist_dir) is True

    spa_client = TestClient(spa_app, raise_server_exceptions=False)
    assert "Tanda SPA" in spa_client.get("/").text
    assert "Tanda SPA" in spa_client.get("/sala/ABC123").text
    assert "console.log('ok');" in spa_client.get("/assets/app.js").text
    assert spa_client.get("/api/missing").status_code == 404
    assert "Tanda SPA" in spa_client.get("/../secret.txt").text

