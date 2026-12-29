import json
import socket
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError
from starlette.websockets import WebSocketDisconnect

from app import main as app_main
from app.config import Settings
from app.middleware.rate_limit import RateLimiterStore, extract_client_ip, resolve_bucket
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


def _valid_deck_payload() -> dict[str, Any]:
    return {
        "mode": "couple",
        "region": "MX",
        "selected_platforms": ["netflix", "prime"],
        "media_type_filter": "all",
        "member_favorite_ids": [["movie:27205", "movie:329865"]],
        "max_runtime_minutes": 150,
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
    assert app_main.app.title == "Kinori API"
    assert app_main.app.debug is False
    for doc_path in ("/docs", "/redoc", "/openapi.json"):
        resp = client.get(doc_path)
        assert resp.status_code == 404
        _assert_security_headers(resp.headers, expect_no_store=True)


def test_security_headers_and_cache_control_on_success_and_errors() -> None:
    health_resp = client.get("/health")
    assert health_resp.status_code == 200
    _assert_security_headers(health_resp.headers, expect_no_store=False)

    rec_resp = client.post("/api/game/deck", json=_valid_deck_payload())
    assert rec_resp.status_code == 200
    _assert_security_headers(rec_resp.headers, expect_no_store=True)

    not_found_resp = client.get("/no-existe")
    assert not_found_resp.status_code == 404
    _assert_security_headers(not_found_resp.headers, expect_no_store=True)


def test_strict_cors_allowed_and_disallowed_origins() -> None:
    allowed_origin = "http://localhost:5173"
    preflight_ok = client.options(
        "/api/game/deck",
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
        "/api/game/deck",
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
    oversized = b'{"selected_platforms": [], "pad": "' + (b"x" * 70_000) + b'"}'
    resp = client.post(
        "/api/game/deck",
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
            "path": "/api/game/deck",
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

    payload = _valid_deck_payload()
    headers = {"Origin": "http://localhost:5173"}

    assert client.post("/api/game/deck", json=payload, headers=headers).status_code == 200
    assert client.post("/api/game/deck", json=payload, headers=headers).status_code == 200

    blocked = client.post("/api/game/deck", json=payload, headers=headers)
    assert blocked.status_code == 429
    assert int(blocked.headers["retry-after"]) >= 1
    assert blocked.headers["x-ratelimit-limit"] == "2"
    assert blocked.headers["x-ratelimit-remaining"] == "0"
    assert blocked.headers.get("access-control-allow-origin") == "http://localhost:5173"
    _assert_security_headers(blocked.headers, expect_no_store=True)

    # OPTIONS preflight is never rate-limited
    preflight = client.options(
        "/api/game/deck",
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
        lambda p: p.update({"admin": True}),
        lambda p: p.update({"member_favorite_ids": [["movie:27205", "movie:27205"]]}),
        lambda p: p.update({"member_favorite_ids": [["movie:0", "movie:27205"]]}),
        lambda p: p.update({"member_favorite_ids": [["movie:01", "movie:27205"]]}),
        lambda p: p.update({"member_favorite_ids": [["movie:123;DROP", "movie:27205"]]}),
        lambda p: p.update({"member_favorite_ids": [["movie:\u0661\u0662", "movie:27205"]]}),
        lambda p: p.update({"member_favorite_ids": [["movie:\u00b2", "movie:27205"]]}),
        lambda p: p.update({"member_favorite_ids": [["movie:1\x00", "movie:27205"]]}),
        lambda p: p.update({"member_favorite_ids": [["../etc/passwd", "movie:27205"]]}),
        lambda p: p.update({"max_runtime_minutes": 10}),
        lambda p: p.update({"max_runtime_minutes": 500}),
        lambda p: p.update({"selected_platforms": []}),
        lambda p: p.update({"selected_platforms": ["hulu"]}),
    ],
)
def test_strict_schema_validation_rejects_malformed_payloads(mutator: Any) -> None:
    payload = _valid_deck_payload()
    mutator(payload)
    resp = client.post("/api/game/deck", json=payload)
    assert resp.status_code == 422
    body = resp.json()
    assert body["detail"] == "Los datos enviados no son válidos."
    assert "errors" in body
    serialized = json.dumps(body)
    assert "input" not in body
    assert "Traceback" not in serialized
    assert "C:\\" not in serialized
    _assert_security_headers(resp.headers, expect_no_store=True)

    # Also verify control-char / blank host_name rejection on POST /api/game/rooms
    for bad_name in ("   ", "Ana\x00", "Ana\r\n"):
        room_resp = client.post(
            "/api/game/rooms",
            json={"host_name": bad_name, "selected_platforms": ["netflix"]},
        )
        assert room_resp.status_code == 422
        _assert_security_headers(room_resp.headers, expect_no_store=True)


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
            "/api/game/deck",
            content=oversized_stream(),
            headers={"Origin": "http://localhost:5173", "Content-Type": "application/json"},
        )
        assert stream_resp.status_code == 413
        assert stream_resp.headers.get("access-control-allow-origin") == "http://localhost:5173"
        _assert_security_headers(stream_resp.headers, expect_no_store=True)

        # 2. Concurrency burst of 25 simultaneous POST /api/game/deck requests -> exact 20 pass, 5 get 429
        app_main.app.state.rate_limiter.reset()
        payload = _valid_deck_payload()
        burst_resps = await asyncio.gather(
            *[
                async_client.post(
                    "/api/game/deck",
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
        "path": "/api/game/deck",
        "raw_path": b"/api/game/deck",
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


def test_game_rate_limit_buckets_and_no_store_headers() -> None:
    assert resolve_bucket("POST", "/api/game/home")[0] == "game_home"
    assert resolve_bucket("POST", "/api/game/solo-pick")[0] == "game_solo_pick"
    assert resolve_bucket("POST", "/api/game/deck")[0] == "game_deck"
    assert resolve_bucket("POST", "/api/game/rescue")[0] == "game_rescue"
    assert resolve_bucket("POST", "/api/game/finalize")[0] == "game_finalize"
    assert resolve_bucket("POST", "/api/game/rooms") == ("game_room_create", 15)
    assert resolve_bucket("POST", "/api/game/rooms/ABCDEF/swipe") == ("game_room_write", 90)
    assert resolve_bucket("GET", "/api/game/rooms/ABCDEF") == ("game_room_read", 180)
    assert resolve_bucket("GET", "/api/game/rooms/ABCDEF/me") == ("game_room_read", 180)

    deck_resp = client.post(
        "/api/game/deck",
        json={
            "mode": "couple",
            "selected_platforms": ["netflix"],
            "member_favorite_ids": [["movie:27205"]],
        },
    )
    assert deck_resp.status_code == 200
    _assert_security_headers(deck_resp.headers, expect_no_store=True)

    rescue_resp = client.post(
        "/api/game/rescue",
        json={
            "mode": "couple",
            "selected_platforms": ["netflix"],
            "members": [{"name": "Ana", "swipes": {}}, {"name": "Luis", "swipes": {}}],
        },
    )
    assert rescue_resp.status_code == 200
    _assert_security_headers(rescue_resp.headers, expect_no_store=True)

    fin_resp = client.post(
        "/api/game/finalize",
        json={
            "mode": "couple",
            "selected_platforms": ["netflix"],
            "members": [{"name": "Ana", "swipes": {}}, {"name": "Luis", "swipes": {}}],
            "deck_title_ids": ["movie:27205"],
        },
    )
    assert fin_resp.status_code == 200
    _assert_security_headers(fin_resp.headers, expect_no_store=True)

    room_resp = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "selected_platforms": ["netflix"]},
    )
    assert room_resp.status_code == 200
    _assert_security_headers(room_resp.headers, expect_no_store=True)
    code = room_resp.json()["room"]["code"]
    token = room_resp.json()["member_token"]

    me_resp = client.get(f"/api/game/rooms/{code}/me", headers={"X-Room-Token": token})
    assert me_resp.status_code == 200
    _assert_security_headers(me_resp.headers, expect_no_store=True)


def _get_game_ws_ticket(code: str, token: str) -> str:
    resp = client.post(
        f"/api/game/rooms/{code}/ws-ticket",
        headers={"X-Room-Token": token},
    )
    assert resp.status_code == 200
    return str(resp.json()["ticket"])


def test_game_room_ws_enforces_origin_and_512_frame_limit() -> None:
    create_resp = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "selected_platforms": ["netflix"]},
    )
    assert create_resp.status_code == 200
    code = create_resp.json()["room"]["code"]
    token = create_resp.json()["member_token"]

    # Missing ticket rejected with 1008
    with pytest.raises(WebSocketDisconnect) as no_ticket_exc, client.websocket_connect(
        f"/api/game/rooms/{code}/ws",
        headers={"Origin": "http://localhost:5173"},
    ):
        pass
    assert no_ticket_exc.value.code == 1008

    ticket = _get_game_ws_ticket(code, token)
    with pytest.raises(WebSocketDisconnect), client.websocket_connect(
        f"/api/game/rooms/{code}/ws?ticket={ticket}",
        headers={"Origin": "https://evil.example"},
    ):
        pass

    with client.websocket_connect(
        f"/api/game/rooms/{code}/ws?ticket={ticket}",
        headers={"Origin": "http://localhost:5173"},
    ) as ws:
        initial = ws.receive_json()
        assert initial["code"] == code
        ws.send_text("ping")
        ws.send_text("x" * 513)
        with pytest.raises(WebSocketDisconnect) as exc_info:
            ws.receive_text()
        assert exc_info.value.code == 1009

    # Ticket is single-use: reusing it fails with 1008
    with pytest.raises(WebSocketDisconnect) as reuse_exc, client.websocket_connect(
        f"/api/game/rooms/{code}/ws?ticket={ticket}",
        headers={"Origin": "http://localhost:5173"},
    ):
        pass
    assert reuse_exc.value.code == 1008

    # Binary frame closes cleanly with 1003 (no crash)
    bin_ticket = _get_game_ws_ticket(code, token)
    with client.websocket_connect(
        f"/api/game/rooms/{code}/ws?ticket={bin_ticket}",
        headers={"Origin": "http://localhost:5173"},
    ) as ws:
        ws.receive_json()
        ws.send_bytes(b"\x00\x01\x02")
        with pytest.raises(WebSocketDisconnect) as bin_exc:
            ws.receive_text()
        assert bin_exc.value.code == 1003


def test_default_cors_origins_allow_vite_preview_ws_and_reject_untrusted_origin() -> None:
    default_origins = Settings().cors_origin_list
    assert "http://localhost:5173" in default_origins
    assert "http://127.0.0.1:5173" in default_origins
    assert "http://localhost:4173" in default_origins
    assert "http://127.0.0.1:4173" in default_origins
    assert "https://evil.example" not in default_origins

    game_room = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "selected_platforms": ["netflix"]},
    )
    assert game_room.status_code == 200
    game_code = game_room.json()["room"]["code"]
    game_token = game_room.json()["member_token"]

    for preview_origin in ("http://localhost:4173", "http://127.0.0.1:4173"):
        tkt = _get_game_ws_ticket(game_code, game_token)
        with client.websocket_connect(
            f"/api/game/rooms/{game_code}/ws?ticket={tkt}",
            headers={"Origin": preview_origin},
        ) as ws:
            assert ws.receive_json()["code"] == game_code

    with pytest.raises(WebSocketDisconnect) as exc_info, client.websocket_connect(
        f"/api/game/rooms/{game_code}/ws",
        headers={"Origin": "https://evil.example"},
    ):
        pass
    assert exc_info.value.code == 1008


async def test_game_room_ws_enforces_512_utf8_byte_limit_on_multibyte_frames() -> None:
    import asyncio

    create_resp = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "selected_platforms": ["netflix"]},
    )
    assert create_resp.status_code == 200
    code = create_resp.json()["room"]["code"]
    token = create_resp.json()["member_token"]
    ticket = _get_game_ws_ticket(code, token)

    sent: list[dict[str, Any]] = []
    recv_queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
    await recv_queue.put({"type": "websocket.connect"})
    # 200 x 4-byte emoji = 200 chars, 800 UTF-8 bytes (> 512 byte limit)
    await recv_queue.put({"type": "websocket.receive", "text": "🔥" * 200})

    async def receive() -> dict[str, Any]:
        try:
            return await asyncio.wait_for(recv_queue.get(), timeout=0.15)
        except TimeoutError:
            return {"type": "websocket.disconnect", "code": 1000}

    async def send(msg: dict[str, Any]) -> None:
        sent.append(msg)

    scope: dict[str, Any] = {
        "type": "websocket",
        "asgi": {"version": "3.0"},
        "path": f"/api/game/rooms/{code}/ws",
        "raw_path": f"/api/game/rooms/{code}/ws".encode(),
        "query_string": f"ticket={ticket}".encode(),
        "headers": [(b"origin", b"http://localhost:5173")],
        "client": ("127.0.0.1", 12345),
        "server": ("testserver", 80),
    }
    await app_main.app(scope, receive, send)
    closes = [m for m in sent if m["type"] == "websocket.close"]
    assert closes and closes[0].get("code") == 1009


def test_bfla_host_guards_and_auth_before_work_on_game_rooms(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    host_res = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "mode": "couple", "selected_platforms": ["netflix", "max"]},
    ).json()
    code = host_res["room"]["code"]
    t_host = host_res["member_token"]
    guest_res = client.post(f"/api/game/rooms/{code}/join", json={"name": "Luis"}).json()
    t_guest = guest_res["member_token"]

    # Auth-before-work: invalid/missing tokens must fail before calling TMDB lookup
    calls: list[list[str]] = []

    async def fake_lookup(ids: list[str], region: str = "MX") -> dict[str, Any]:
        calls.append(ids)
        return {}

    monkeypatch.setattr(app_main.catalog_client, "get_titles_by_ids", fake_lookup)
    assert client.post(
        f"/api/game/rooms/{code}/favorites",
        json={"favorite_title_ids": ["movie:27205"]},
    ).status_code == 401
    assert client.post(
        f"/api/game/rooms/{code}/propose",
        headers={"X-Room-Token": "bad-token"},
        json={"title_id": "movie:27205"},
    ).status_code == 403
    assert calls == []

    # BFLA: non-host guest rejected on settings, start, and mid-game restart
    assert client.post(
        f"/api/game/rooms/{code}/settings",
        headers={"X-Room-Token": t_guest},
        json={
            "mode": "friends",
            "region": "MX",
            "selected_platforms": ["netflix"],
            "media_type_filter": "all",
            "group_mood": "any",
        },
    ).status_code == 403
    assert client.post(
        f"/api/game/rooms/{code}/start",
        headers={"X-Room-Token": t_guest},
    ).status_code == 403

    start_resp = client.post(
        f"/api/game/rooms/{code}/start",
        headers={"X-Room-Token": t_host},
    )
    assert start_resp.status_code == 200
    assert client.post(
        f"/api/game/rooms/{code}/restart",
        headers={"X-Room-Token": t_guest},
    ).status_code == 403


def test_normalize_tmdb_genres_blocks_english_horror_crime_in_family_mode() -> None:
    from app.models.game_schemas import FAMILY_EXCLUDED_GENRES
    from app.services.tmdb_client import normalize_tmdb_genres

    normalized = normalize_tmdb_genres(["Horror", "Crime", "Sci-Fi & Fantasy", "Suspense"])
    assert "Terror" in normalized
    assert "Crimen" in normalized
    assert "Ciencia ficción" in normalized
    assert "Fantasía" in normalized
    assert "Thriller" in normalized
    assert not {g.lower() for g in normalized}.isdisjoint(FAMILY_EXCLUDED_GENRES)


def test_supabase_url_validator_and_spa_csp(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.middleware.security import build_security_headers

    assert Settings(supabase_url="").supabase_url == ""
    valid_cfg = Settings(supabase_url="https://demo123.supabase.co/")
    assert valid_cfg.supabase_url == "https://demo123.supabase.co"

    for bad_url in (
        "http://demo123.supabase.co",
        "https://*.supabase.co",
        "https://user:pass@demo123.supabase.co",
        "https://demo123.supabase.co/rest/v1",
    ):
        with pytest.raises(ValidationError):
            Settings(supabase_url=bad_url)

    monkeypatch.setattr(app_main.settings, "supabase_url", "https://demo123.supabase.co")
    headers = build_security_headers("/", 200, serve_spa=True)
    assert "connect-src 'self' ws: wss: https://demo123.supabase.co;" in headers["Content-Security-Policy"]

    monkeypatch.setattr(app_main.settings, "supabase_url", "")
    headers_default = build_security_headers("/", 200, serve_spa=True)
    assert "connect-src 'self' ws: wss:;" in headers_default["Content-Security-Policy"]
