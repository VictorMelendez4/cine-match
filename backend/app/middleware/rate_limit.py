import asyncio
import ipaddress
import json
import math
import time
from collections import OrderedDict, deque

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.config import settings


class RateLimiterStore:
    """Thread/async-safe bounded LRU sliding-window store keyed by (client_ip, bucket)."""

    def __init__(self, max_clients: int = 10_000, window_seconds: int = 60) -> None:
        self.max_clients = max_clients
        self.window_seconds = window_seconds
        self._lock = asyncio.Lock()
        self._buckets: OrderedDict[tuple[str, str], deque[float]] = OrderedDict()

    async def check_and_record(
        self,
        client_ip: str,
        bucket: str,
        limit: int,
    ) -> tuple[bool, int, int]:
        """Return (allowed, remaining, retry_after_seconds)."""
        now = time.monotonic()
        cutoff = now - self.window_seconds
        key = (client_ip, bucket)

        async with self._lock:
            dq = self._buckets.get(key)
            if dq is None:
                if len(self._buckets) >= self.max_clients:
                    self._buckets.popitem(last=False)
                dq = deque()
                self._buckets[key] = dq
            else:
                self._buckets.move_to_end(key)

            while dq and dq[0] <= cutoff:
                dq.popleft()

            if len(dq) >= limit:
                retry_after = max(1, math.ceil(self.window_seconds - (now - dq[0])))
                return False, 0, retry_after

            dq.append(now)
            remaining = max(0, limit - len(dq))
            return True, remaining, 0

    def reset(self) -> None:
        """Clear all tracked rate-limit windows (for deterministic tests)."""
        self._buckets.clear()

    def tracked_entry_count(self) -> int:
        return len(self._buckets)


def _normalize_ip(raw: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    try:
        addr = ipaddress.ip_address(raw.strip())
    except ValueError:
        return None
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        return addr.ipv4_mapped
    return addr


def _is_trusted_proxy(
    addr: ipaddress.IPv4Address | ipaddress.IPv6Address | None,
    raw_host: str,
    trusted_proxies: frozenset[str] | tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...],
) -> bool:
    if not trusted_proxies:
        return False
    if isinstance(trusted_proxies, frozenset):
        if raw_host in trusted_proxies:
            return True
        if addr is not None:
            if str(addr) in trusted_proxies:
                return True
            for entry in trusted_proxies:
                try:
                    net = ipaddress.ip_network(entry, strict=False)
                except ValueError:
                    continue
                if addr in net:
                    return True
        return False
    if addr is None:
        return False
    return any(addr in net for net in trusted_proxies)


def extract_client_ip(
    scope: Scope,
    trusted_proxies: frozenset[str] | tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...],
) -> str:
    """Determine client IP safely, parsing X-Forwarded-For right-to-left only from trusted proxies."""
    client = scope.get("client")
    client_host = client[0] if client and len(client) >= 1 and client[0] else "unknown"
    client_addr = _normalize_ip(client_host)
    normalized_client = str(client_addr) if client_addr is not None else client_host

    if not _is_trusted_proxy(client_addr, client_host, trusted_proxies):
        return normalized_client

    xff_values: list[str] = []
    for key, value in scope.get("headers", []):
        if key.lower() == b"x-forwarded-for":
            xff_values.append(value.decode("latin-1"))

    if not xff_values:
        return normalized_client

    hops = [part.strip() for raw in xff_values for part in raw.split(",") if part.strip()]
    for hop in reversed(hops):
        hop_addr = _normalize_ip(hop)
        if hop_addr is None:
            return normalized_client
        if not _is_trusted_proxy(hop_addr, hop, trusted_proxies):
            return str(hop_addr)

    return normalized_client


def resolve_bucket(method: str, path: str) -> tuple[str, int]:
    """Map HTTP method & path to a rate-limit bucket and per-minute threshold."""
    if method == "POST" and path == "/api/game/telemetry":
        return "game_telemetry", 60
    if method == "GET" and path == "/api/game/telemetry/summary":
        return "game_telemetry_summary", 30
    if method == "POST" and path == "/api/game/home":
        return "game_home", settings.rate_limit_search_per_min
    if method == "POST" and path == "/api/game/solo-pick":
        return "game_solo_pick", settings.rate_limit_recommend_per_min
    if method == "POST" and path == "/api/game/deck":
        return "game_deck", settings.rate_limit_recommend_per_min
    if method == "POST" and path == "/api/game/rescue":
        return "game_rescue", settings.rate_limit_recommend_per_min
    if method == "POST" and path == "/api/game/finalize":
        return "game_finalize", settings.rate_limit_recommend_per_min
    if method == "POST" and path == "/api/game/rooms":
        return "game_room_create", 15
    if method == "POST" and path.startswith("/api/game/rooms/"):
        if path.endswith("/start"):
            return "game_room_start", settings.rate_limit_recommend_per_min
        if path.endswith("/join"):
            return "game_room_join", 15
        if path.endswith("/ws-ticket"):
            return "game_ws_ticket", 30
        return "game_room_write", 90
    if method == "GET" and path.startswith("/api/game/rooms/"):
        return "game_room_read", 180
    if method == "GET" and path == "/api/search":
        return "search", settings.rate_limit_search_per_min
    if method == "GET" and path in ("/api/meta", "/health"):
        return "read", settings.rate_limit_read_per_min
    return "fallback", settings.rate_limit_read_per_min


class SlidingWindowRateLimiter:
    """ASGI sliding-window rate-limiting middleware with bounded client memory."""

    def __init__(self, app: ASGIApp, store: RateLimiterStore | None = None) -> None:
        self.app = app
        self.store = store or RateLimiterStore()

    def reset(self) -> None:
        self.store.reset()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        scope_type = scope["type"]
        if scope_type == "websocket":
            if not settings.rate_limit_enabled:
                await self.app(scope, receive, send)
                return
            client_ip = extract_client_ip(scope, settings.trusted_proxy_ip_set)
            allowed, _, _ = await self.store.check_and_record(
                client_ip=client_ip,
                bucket="ws_connect",
                limit=30,
            )
            if not allowed:
                await send({"type": "websocket.close", "code": 1008})
                return
            await self.app(scope, receive, send)
            return

        if scope_type != "http" or scope.get("method") == "OPTIONS":
            await self.app(scope, receive, send)
            return

        if not settings.rate_limit_enabled:
            await self.app(scope, receive, send)
            return

        method = scope.get("method", "GET")
        path = scope.get("path", "")
        bucket, limit = resolve_bucket(method, path)
        client_ip = extract_client_ip(scope, settings.trusted_proxy_ip_set)

        allowed, remaining, retry_after = await self.store.check_and_record(
            client_ip=client_ip,
            bucket=bucket,
            limit=limit,
        )

        if not allowed:
            body = json.dumps(
                {"detail": "Demasiadas solicitudes. Intenta de nuevo en unos segundos."},
                ensure_ascii=False,
            ).encode("utf-8")
            headers = [
                (b"content-type", b"application/json; charset=utf-8"),
                (b"content-length", str(len(body)).encode("ascii")),
                (b"retry-after", str(retry_after).encode("ascii")),
                (b"x-ratelimit-limit", str(limit).encode("ascii")),
                (b"x-ratelimit-remaining", b"0"),
            ]
            await send({"type": "http.response.start", "status": 429, "headers": headers})
            await send({"type": "http.response.body", "body": body, "more_body": False})
            return

        async def send_with_rate_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["X-RateLimit-Limit"] = str(limit)
                headers["X-RateLimit-Remaining"] = str(remaining)
            await send(message)

        await self.app(scope, receive, send_with_rate_headers)
