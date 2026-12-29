import json
import re

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.config import settings
from app.middleware.rate_limit import _is_trusted_proxy, _normalize_ip

_DIGITS_RE = re.compile(r"^[0-9]+$")
_DEFAULT_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
_DOCS_CSP = (
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
    "script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'"
)
_SPA_CSP = (
    "default-src 'self'; script-src 'self'; "
    "style-src 'self' https://fonts.googleapis.com; "
    "style-src-elem 'self' https://fonts.googleapis.com; "
    "style-src-attr 'unsafe-inline'; "
    "font-src 'self' https://fonts.gstatic.com; "
    "img-src 'self' data: https://image.tmdb.org https://static.tvmaze.com https://m.media-amazon.com; "
    "connect-src 'self' ws: wss:; manifest-src 'self'; "
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
)


def _build_spa_csp() -> str:
    supabase_origin = settings.supabase_url.strip()
    if not supabase_origin:
        return _SPA_CSP
    return _SPA_CSP.replace(
        "connect-src 'self' ws: wss:;",
        f"connect-src 'self' ws: wss: {supabase_origin};",
        1,
    )


def _is_https_scope(scope: Scope) -> bool:
    if scope.get("scheme") == "https":
        return True
    client = scope.get("client")
    client_host = client[0] if client and len(client) >= 1 and client[0] else ""
    if not _is_trusted_proxy(_normalize_ip(client_host), client_host, settings.trusted_proxy_ip_set):
        return False
    for key, value in scope.get("headers", []):
        if key.lower() == b"x-forwarded-proto":
            proto = value.decode("latin-1").split(",", 1)[0].strip().lower()
            return proto == "https"
    return False


def build_security_headers(
    path: str,
    status_code: int,
    *,
    enable_docs: bool = False,
    is_https: bool = False,
    serve_spa: bool = False,
) -> dict[str, str]:
    """Return the standard API security headers for a given path and HTTP status."""
    if enable_docs and path in ("/docs", "/redoc", "/docs/oauth2-redirect"):
        csp = _DOCS_CSP
    elif serve_spa and not path.startswith("/api/") and path not in ("/health", "/docs", "/redoc", "/docs/oauth2-redirect"):
        csp = _build_spa_csp()
    else:
        csp = _DEFAULT_CSP
    headers: dict[str, str] = {
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Permissions-Policy": (
            "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()"
        ),
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Resource-Policy": "same-site",
        "Content-Security-Policy": csp,
    }
    if is_https:
        headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    if (
        path
        in (
            "/api/game/home",
            "/api/game/solo-pick",
            "/api/game/finalize",
            "/api/game/deck",
            "/api/game/rescue",
            "/api/game/telemetry",
            "/api/game/telemetry/summary",
        )
        or path.startswith("/api/game/rooms")
        or status_code >= 400
    ):
        headers["Cache-Control"] = "no-store"
    return headers


async def _send_json_response(send: Send, status_code: int, payload: dict[str, str]) -> None:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = [
        (b"content-type", b"application/json; charset=utf-8"),
        (b"content-length", str(len(body)).encode("ascii")),
    ]
    await send({"type": "http.response.start", "status": status_code, "headers": headers})
    await send({"type": "http.response.body", "body": body, "more_body": False})


class SecurityHeadersMiddleware:
    """Attach strict API security headers and Cache-Control directives to every HTTP response."""

    def __init__(
        self,
        app: ASGIApp,
        enable_docs: bool = False,
        serve_spa: bool = False,
    ) -> None:
        self.app = app
        self.enable_docs = enable_docs
        self.serve_spa = serve_spa

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        is_https = _is_https_scope(scope)

        async def send_with_security_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                status_code = int(message.get("status", 200))
                for header_name, header_value in build_security_headers(
                    path,
                    status_code,
                    enable_docs=self.enable_docs,
                    is_https=is_https,
                    serve_spa=self.serve_spa,
                ).items():
                    headers[header_name] = header_value

            await send(message)

        await self.app(scope, receive, send_with_security_headers)


class MaxBodySizeMiddleware:
    """Enforce a strict request body byte limit across Content-Length and chunked/streaming bodies."""

    def __init__(self, app: ASGIApp, max_bytes: int = 65_536) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("method") == "OPTIONS":
            await self.app(scope, receive, send)
            return

        raw_headers = scope.get("headers", [])
        content_lengths: list[int] = []
        has_transfer_encoding = False

        for key, value in raw_headers:
            header_name = key.lower()
            if header_name == b"content-length":
                decoded = value.decode("latin-1").strip()
                if not _DIGITS_RE.fullmatch(decoded):
                    await _send_json_response(
                        send,
                        400,
                        {"detail": "Encabezado Content-Length inválido."},
                    )
                    return
                content_lengths.append(int(decoded))
            elif header_name == b"transfer-encoding":
                has_transfer_encoding = True

        if len(set(content_lengths)) > 1:
            await _send_json_response(
                send,
                400,
                {"detail": "Encabezado Content-Length inválido."},
            )
            return

        if content_lengths and content_lengths[0] > self.max_bytes:
            await _send_json_response(
                send,
                413,
                {"detail": "La solicitud excede el tamaño máximo permitido."},
            )
            return

        method = scope.get("method", "GET")
        should_inspect_body = (
            bool(content_lengths)
            or has_transfer_encoding
            or method in ("POST", "PUT", "PATCH")
        )
        if not should_inspect_body:
            await self.app(scope, receive, send)
            return

        chunks: list[bytes] = []
        total_bytes = 0
        more_body = True

        while more_body:
            message = await receive()
            msg_type = message.get("type")
            if msg_type == "http.disconnect":
                return
            if msg_type != "http.request":
                continue
            chunk = message.get("body", b"")
            total_bytes += len(chunk)
            if total_bytes > self.max_bytes:
                await _send_json_response(
                    send,
                    413,
                    {"detail": "La solicitud excede el tamaño máximo permitido."},
                )
                return
            if chunk:
                chunks.append(chunk)
            more_body = bool(message.get("more_body", False))

        buffered_body = b"".join(chunks)
        body_sent = False

        async def replay_receive() -> Message:
            nonlocal body_sent
            if not body_sent:
                body_sent = True
                return {"type": "http.request", "body": buffered_body, "more_body": False}
            return await receive()

        await self.app(scope, replay_receive, send)
