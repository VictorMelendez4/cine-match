"""Bounded, ephemeral multi-device GameRoomStore with strict vote/swipe/proposal secrecy."""

from __future__ import annotations

import asyncio
import hmac
import secrets
import time
from collections import Counter, OrderedDict
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from fastapi import HTTPException, WebSocket

from app.config import settings
from app.models.game_schemas import (
    FAMILY_EXCLUDED_GENRES,
    GameMemberPublic,
    GameMode,
    GamePhase,
    GameRevealPayload,
    GameRoomMeResponse,
    GameRoomPublicState,
    GameRoomSessionResponse,
    GameWsTicketResponse,
    SwipeAction,
)
from app.models.schemas import (
    ROOM_CODE_RE,
    MediaTypeFilter,
    MoodId,
    PlatformId,
    RegionCode,
    TitleItem,
)
from app.services.game_engine import (
    DeckBuildResult,
    build_deck_reasons,
    compute_compatibility_score,
    compute_social_insights,
    find_unanimous_matches,
    select_finalists,
)

_ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


@dataclass
class _GameMember:
    id: str
    token: str
    name: str
    is_host: bool
    favorite_titles: list[TitleItem] = field(default_factory=list)
    proposal: TitleItem | None = None
    swipes: dict[str, SwipeAction] = field(default_factory=dict)
    used_super_yes: bool = False
    veto_submitted: bool = False
    veto_target: str | None = None
    final_vote: str | None = None

    def to_public(self, current_deck_ids: set[str]) -> GameMemberPublic:
        swiped_in_deck = sum(1 for tid in current_deck_ids if tid in self.swipes)
        return GameMemberPublic(
            id=self.id,
            name=self.name,
            is_host=self.is_host,
            has_favorites=len(self.favorite_titles) > 0,
            has_proposed=self.proposal is not None,
            swiped_count=swiped_in_deck,
            used_super_yes=self.used_super_yes,
            has_vetoed=self.veto_submitted,
            has_voted=self.final_vote is not None,
        )


@dataclass
class _GameRoom:
    code: str
    mode: GameMode
    region: RegionCode
    selected_platforms: list[PlatformId]
    media_type_filter: MediaTypeFilter
    group_mood: MoodId
    members: list[_GameMember]
    created_at: float
    updated_at: float
    updated_at_epoch: float = field(default_factory=time.time)
    version: int = 1
    max_runtime_minutes: int | None = None
    seed_title: TitleItem | None = None
    pinned_titles: list[TitleItem] = field(default_factory=list)
    phase: GamePhase = "lobby"
    excluded_title_ids: list[str] = field(default_factory=list)
    deck: list[TitleItem] = field(default_factory=list)
    deck_reasons: dict[str, str] = field(default_factory=dict)
    all_shown_items: dict[str, TitleItem] = field(default_factory=dict)
    rescue_used: bool = False
    ignore_match_shortcut: bool = False
    match_title_ids: list[str] = field(default_factory=list)
    finalists: list[TitleItem] = field(default_factory=list)
    vetoed_title: TitleItem | None = None
    tied_title_ids: list[str] = field(default_factory=list)
    reveal: GameRevealPayload | None = None

    def to_public(self) -> GameRoomPublicState:
        current_deck_ids = {item.id for item in self.deck}
        return GameRoomPublicState(
            code=self.code,
            mode=self.mode,
            phase=self.phase,
            region=self.region,
            selected_platforms=list(self.selected_platforms),
            media_type_filter=self.media_type_filter,
            group_mood=self.group_mood,
            max_runtime_minutes=self.max_runtime_minutes,
            members=[m.to_public(current_deck_ids) for m in self.members],
            deck=list(self.deck),
            deck_reasons=dict(self.deck_reasons),
            rescue_used=self.rescue_used,
            match_title_ids=list(self.match_title_ids),
            finalists=list(self.finalists),
            tied_title_ids=list(self.tied_title_ids),
            # Strict secrecy: reveal payload is ONLY present when phase == "reveal"
            reveal=self.reveal if self.phase == "reveal" else None,
            version=self.version,
            updated_at=self.updated_at_epoch,
        )


class GameRoomStore:
    """Thread-safe ephemeral store for multi-device Tanda game rooms."""

    def __init__(
        self,
        max_rooms: int = 500,
        ttl_seconds: int = 7_200,
        max_members: int = 5,
        max_ws_per_room: int = 12,
        max_total_ws: int = 2_000,
    ) -> None:
        self.max_rooms = max_rooms
        self.ttl_seconds = ttl_seconds
        self.max_members = max_members
        self.max_ws_per_room = max_ws_per_room
        self.max_total_ws = max_total_ws
        self._lock = asyncio.Lock()
        self._rooms: OrderedDict[str, _GameRoom] = OrderedDict()
        self._ws_connections: dict[str, set[WebSocket]] = {}
        self._ws_tickets: OrderedDict[str, tuple[str, str, float]] = OrderedDict()
        self._close_tasks: set[asyncio.Task[None]] = set()
        self._room_op_locks: dict[str, asyncio.Lock] = {}
        self._room_op_lock_refs: dict[str, int] = {}

    @staticmethod
    def _touch_room_locked(room: _GameRoom, now: float) -> None:
        room.updated_at = now
        room.updated_at_epoch = time.time()
        room.version += 1

    @staticmethod
    async def _close_sockets(sockets: list[WebSocket], code: int = 1001) -> None:
        for ws in sockets:
            with suppress(Exception):
                await ws.close(code=code)

    def _schedule_close_sockets(self, sockets: list[WebSocket], code: int = 1008) -> None:
        if not sockets:
            return
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        task = loop.create_task(self._close_sockets(sockets, code=code))
        self._close_tasks.add(task)
        task.add_done_callback(self._close_tasks.discard)

    def _purge_expired_tickets_locked(self, now: float) -> None:
        expired = [t for t, (_, _, exp) in self._ws_tickets.items() if now >= exp]
        for t in expired:
            self._ws_tickets.pop(t, None)

    def _prune_orphan_op_locks_locked(self) -> None:
        for code in list(self._room_op_locks):
            if code not in self._rooms and self._room_op_lock_refs.get(code, 0) <= 0:
                self._room_op_locks.pop(code, None)
                self._room_op_lock_refs.pop(code, None)

    @asynccontextmanager
    async def room_op_lock(self, code: str) -> AsyncIterator[None]:
        """Acquire a per-room async lock and clean up unreferenced orphan locks on exit."""
        normalized = self.normalize_code(code)
        async with self._lock:
            lock = self._room_op_locks.get(normalized)
            if lock is None:
                lock = asyncio.Lock()
                self._room_op_locks[normalized] = lock
            self._room_op_lock_refs[normalized] = self._room_op_lock_refs.get(normalized, 0) + 1
        try:
            async with lock:
                await self._sync_from_supabase(normalized)
                yield
                async with self._lock:
                    persisted_room = self._rooms.get(normalized)
                if persisted_room is not None:
                    await self._persist_to_supabase(persisted_room)
                else:
                    await self._delete_from_supabase(normalized)
        finally:
            async with self._lock:
                refs = self._room_op_lock_refs.get(normalized, 0) - 1
                if refs <= 0:
                    self._room_op_lock_refs.pop(normalized, None)
                    if normalized not in self._rooms:
                        self._room_op_locks.pop(normalized, None)
                else:
                    self._room_op_lock_refs[normalized] = refs

    @staticmethod
    def _supabase_headers() -> dict[str, str]:
        key = settings.supabase_service_role_key.get_secret_value().strip()
        return {
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }

    @staticmethod
    def _room_to_json(room: _GameRoom) -> dict[str, Any]:
        return {
            "code": room.code,
            "mode": room.mode,
            "region": room.region,
            "selected_platforms": list(room.selected_platforms),
            "media_type_filter": room.media_type_filter,
            "group_mood": room.group_mood,
            "updated_at_epoch": room.updated_at_epoch,
            "version": room.version,
            "max_runtime_minutes": room.max_runtime_minutes,
            "seed_title": room.seed_title.model_dump(mode="json") if room.seed_title else None,
            "pinned_titles": [t.model_dump(mode="json") for t in room.pinned_titles],
            "phase": room.phase,
            "excluded_title_ids": list(room.excluded_title_ids),
            "deck": [t.model_dump(mode="json") for t in room.deck],
            "deck_reasons": dict(room.deck_reasons),
            "all_shown_items": {
                k: v.model_dump(mode="json") for k, v in room.all_shown_items.items()
            },
            "rescue_used": room.rescue_used,
            "ignore_match_shortcut": room.ignore_match_shortcut,
            "match_title_ids": list(room.match_title_ids),
            "finalists": [t.model_dump(mode="json") for t in room.finalists],
            "vetoed_title": (
                room.vetoed_title.model_dump(mode="json") if room.vetoed_title else None
            ),
            "tied_title_ids": list(room.tied_title_ids),
            "reveal": room.reveal.model_dump(mode="json") if room.reveal else None,
            "members": [
                {
                    "id": m.id,
                    "token": m.token,
                    "name": m.name,
                    "is_host": m.is_host,
                    "favorite_titles": [t.model_dump(mode="json") for t in m.favorite_titles],
                    "proposal": m.proposal.model_dump(mode="json") if m.proposal else None,
                    "swipes": dict(m.swipes),
                    "used_super_yes": m.used_super_yes,
                    "veto_submitted": m.veto_submitted,
                    "veto_target": m.veto_target,
                    "final_vote": m.final_vote,
                }
                for m in room.members
            ],
        }

    @staticmethod
    def _room_from_json(raw: dict[str, Any]) -> _GameRoom:
        now = time.monotonic()
        members = [
            _GameMember(
                id=str(m["id"]),
                token=str(m["token"]),
                name=str(m["name"]),
                is_host=bool(m["is_host"]),
                favorite_titles=[TitleItem.model_validate(t) for t in m.get("favorite_titles", [])],
                proposal=(
                    TitleItem.model_validate(m["proposal"]) if m.get("proposal") else None
                ),
                swipes=dict(m.get("swipes", {})),
                used_super_yes=bool(m.get("used_super_yes", False)),
                veto_submitted=bool(m.get("veto_submitted", False)),
                veto_target=m.get("veto_target"),
                final_vote=m.get("final_vote"),
            )
            for m in raw.get("members", [])
        ]
        return _GameRoom(
            code=str(raw["code"]),
            mode=raw["mode"],
            region=raw["region"],
            selected_platforms=list(raw.get("selected_platforms", [])),
            media_type_filter=raw.get("media_type_filter", "all"),
            group_mood=raw.get("group_mood", "any"),
            members=members,
            created_at=now,
            updated_at=now,
            updated_at_epoch=float(raw.get("updated_at_epoch", time.time())),
            version=int(raw.get("version", 1)),
            max_runtime_minutes=raw.get("max_runtime_minutes"),
            seed_title=(
                TitleItem.model_validate(raw["seed_title"]) if raw.get("seed_title") else None
            ),
            pinned_titles=[TitleItem.model_validate(t) for t in raw.get("pinned_titles", [])],
            phase=raw.get("phase", "lobby"),
            excluded_title_ids=list(raw.get("excluded_title_ids", [])),
            deck=[TitleItem.model_validate(t) for t in raw.get("deck", [])],
            deck_reasons=dict(raw.get("deck_reasons", {})),
            all_shown_items={
                str(k): TitleItem.model_validate(v)
                for k, v in raw.get("all_shown_items", {}).items()
            },
            rescue_used=bool(raw.get("rescue_used", False)),
            ignore_match_shortcut=bool(raw.get("ignore_match_shortcut", False)),
            match_title_ids=list(raw.get("match_title_ids", [])),
            finalists=[TitleItem.model_validate(t) for t in raw.get("finalists", [])],
            vetoed_title=(
                TitleItem.model_validate(raw["vetoed_title"]) if raw.get("vetoed_title") else None
            ),
            tied_title_ids=list(raw.get("tied_title_ids", [])),
            reveal=(
                GameRevealPayload.model_validate(raw["reveal"]) if raw.get("reveal") else None
            ),
        )

    async def _sync_from_supabase(self, code: str) -> None:
        if not settings.has_supabase_service:
            return
        normalized = self.normalize_code(code)
        now_iso = datetime.now(UTC).isoformat()
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                resp = await client.get(
                    f"{settings.supabase_url.strip()}/rest/v1/game_rooms",
                    headers=self._supabase_headers(),
                    params={
                        "select": "state,version",
                        "code": f"eq.{normalized}",
                        "expires_at": f"gt.{now_iso}",
                        "limit": "1",
                    },
                )
            if not resp.is_success:
                return
            rows = resp.json()
            if not isinstance(rows, list) or not rows:
                return
            row = rows[0]
            remote_state = row.get("state")
            if not isinstance(remote_state, dict):
                return
            room = self._room_from_json(remote_state)
            async with self._lock:
                local = self._rooms.get(normalized)
                if local is None or room.version >= local.version:
                    self._rooms[normalized] = room
                    self._rooms.move_to_end(normalized)
        except Exception:
            return

    async def _persist_to_supabase(self, room: _GameRoom) -> None:
        if not settings.has_supabase_service:
            return
        expires_iso = (datetime.now(UTC) + timedelta(seconds=self.ttl_seconds)).isoformat()
        headers = {
            **self._supabase_headers(),
            "Prefer": "resolution=merge-duplicates",
        }
        payload = {
            "code": room.code,
            "state": self._room_to_json(room),
            "version": room.version,
            "expires_at": expires_iso,
            "updated_at": datetime.now(UTC).isoformat(),
        }
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                await client.post(
                    f"{settings.supabase_url.strip()}/rest/v1/game_rooms",
                    headers=headers,
                    params={"on_conflict": "code"},
                    json=payload,
                )
        except Exception:
            return

    async def _delete_from_supabase(self, code: str) -> None:
        if not settings.has_supabase_service:
            return
        normalized = self.normalize_code(code)
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                await client.delete(
                    f"{settings.supabase_url.strip()}/rest/v1/game_rooms",
                    headers=self._supabase_headers(),
                    params={"code": f"eq.{normalized}"},
                )
        except Exception:
            return

    def _purge_expired_locked(self, now: float) -> list[WebSocket]:
        expired = [
            code for code, rec in self._rooms.items() if (now - rec.updated_at) > self.ttl_seconds
        ]
        to_close: list[WebSocket] = []
        for code in expired:
            self._rooms.pop(code, None)
            to_close.extend(self._ws_connections.pop(code, ()))
        self._purge_expired_tickets_locked(now)
        self._prune_orphan_op_locks_locked()
        return to_close

    @staticmethod
    def normalize_code(code: str) -> str:
        normalized = code.strip().upper()
        if not ROOM_CODE_RE.fullmatch(normalized):
            raise HTTPException(status_code=400, detail="Código de sala inválido.")
        return normalized

    def _get_room_locked(self, code: str) -> _GameRoom:
        normalized = self.normalize_code(code)
        now = time.monotonic()
        expired_sockets = self._purge_expired_locked(now)
        if expired_sockets:
            self._schedule_close_sockets(expired_sockets, code=1008)
        room = self._rooms.get(normalized)
        if room is None:
            raise HTTPException(status_code=404, detail="La sala no existe o ya expiró.")
        self._rooms.move_to_end(normalized)
        return room

    @staticmethod
    def _auth_member_locked(room: _GameRoom, token: str | None) -> _GameMember:
        if not token or not token.strip():
            raise HTTPException(status_code=401, detail="Falta el token de participante.")
        cleaned = token.strip()
        for member in room.members:
            if hmac.compare_digest(member.token, cleaned):
                return member
        raise HTTPException(status_code=403, detail="Token inválido para esta sala.")

    @classmethod
    def _resolve_member_locked(
        cls,
        room: _GameRoom,
        token: str | None = None,
        member_id: str | None = None,
    ) -> _GameMember:
        member = cls._auth_member_locked(room, token)
        if member_id is not None and member.id != member_id:
            raise HTTPException(status_code=403, detail="Participante no coincide con el token.")
        return member

    @staticmethod
    def _append_excluded_locked(room: _GameRoom, title_id: str) -> None:
        if title_id not in room.excluded_title_ids:
            room.excluded_title_ids.append(title_id)
            if len(room.excluded_title_ids) > 100:
                room.excluded_title_ids = room.excluded_title_ids[-100:]

    @staticmethod
    def _all_excluded_ids_locked(room: _GameRoom) -> set[str]:
        excluded = set(room.excluded_title_ids)
        for m in room.members:
            for tid, act in m.swipes.items():
                if act == "seen":
                    excluded.add(tid)
        return excluded

    def _reset_room_to_lobby_locked(
        self,
        room: _GameRoom,
        now: float,
        *,
        clear_proposals: bool = True,
    ) -> None:
        if room.reveal:
            self._append_excluded_locked(room, room.reveal.winner.id)
        for m in room.members:
            for tid, act in m.swipes.items():
                if act == "seen":
                    self._append_excluded_locked(room, tid)
        room.phase = "lobby"
        room.deck = []
        room.deck_reasons = {}
        room.all_shown_items = {}
        room.rescue_used = False
        room.ignore_match_shortcut = False
        room.match_title_ids = []
        room.finalists = []
        room.vetoed_title = None
        room.tied_title_ids = []
        room.reveal = None
        for m in room.members:
            if clear_proposals:
                m.proposal = None
            m.swipes = {}
            m.used_super_yes = False
            m.veto_submitted = False
            m.veto_target = None
            m.final_vote = None
        self._touch_room_locked(room, now)

    @staticmethod
    def _resolve_veto_locked(room: _GameRoom) -> None:
        targets = [m.veto_target for m in room.members if m.veto_target is not None]
        if targets and len(room.finalists) >= 3:
            counts = Counter(targets)
            max_vetoes = max(counts.values())
            top_tied = [tid for tid, c in counts.items() if c == max_vetoes]
            top_vetoed_id = secrets.choice(top_tied)
            vetoed_item = next(
                (f for f in room.finalists if f.id == top_vetoed_id),
                None,
            )
            room.vetoed_title = vetoed_item
            room.finalists = [f for f in room.finalists if f.id != top_vetoed_id]
        room.phase = "final_vote"

    def _resolve_final_vote_locked(self, room: _GameRoom) -> None:
        counts = Counter(m.final_vote for m in room.members if m.final_vote)
        if not counts:
            return
        max_votes = max(counts.values())
        tied = [tid for tid, c in counts.items() if c == max_votes]
        if len(tied) == 1:
            winner = next(f for f in room.finalists if f.id == tied[0])
            room.phase = "reveal"
            room.reveal = self._build_reveal_locked(room, winner, won_by="vote")
        else:
            room.tied_title_ids = tied
            room.phase = "roulette"

    def _generate_code_locked(self) -> str:
        for _ in range(30):
            candidate = "".join(secrets.choice(_ROOM_ALPHABET) for _ in range(6))
            if candidate not in self._rooms:
                return candidate
        raise HTTPException(status_code=503, detail="No se pudo generar un código de sala.")

    @staticmethod
    def _build_reveal_locked(
        room: _GameRoom,
        winner: TitleItem,
        won_by: str,
    ) -> GameRevealPayload:
        vote_tallies: dict[str, list[str]] = {}
        for m in room.members:
            if m.final_vote:
                vote_tallies.setdefault(m.final_vote, []).append(m.name)

        revealed_proposals = {
            m.proposal.id: m.name for m in room.members if m.proposal is not None
        }
        swipes_by_member = [m.swipes for m in room.members]
        shown_ids = list(room.all_shown_items.keys())
        insights = compute_social_insights(
            mode=room.mode,
            member_names=[m.name for m in room.members],
            swipes_by_member=swipes_by_member,
            deck_ids=shown_ids,
            winner=winner,
            won_by=won_by,
            revealed_proposals=revealed_proposals,
            vetoed_title=room.vetoed_title,
        )
        compat_pct, compat_agreed, compat_compared = compute_compatibility_score(
            swipes_by_member=swipes_by_member,
            deck_ids=shown_ids,
        )
        return GameRevealPayload(
            winner=winner,
            won_by=won_by,  # type: ignore[arg-type]
            final_vote_tallies=vote_tallies,
            vetoed_title=room.vetoed_title,
            revealed_proposals=revealed_proposals,
            insights=insights,
            compatibility_pct=compat_pct,
            compatibility_agreed=compat_agreed,
            compatibility_compared=compat_compared,
        )

    async def create_room(
        self,
        *,
        host_name: str,
        mode: GameMode,
        region: RegionCode,
        selected_platforms: list[PlatformId],
        media_type_filter: MediaTypeFilter,
        group_mood: MoodId,
        favorite_titles: list[TitleItem],
        excluded_title_ids: list[str],
        max_runtime_minutes: int | None = None,
        seed_title: TitleItem | None = None,
        pinned_titles: list[TitleItem] | None = None,
    ) -> GameRoomSessionResponse:
        now = time.monotonic()
        to_close: list[WebSocket] = []
        async with self._lock:
            to_close = self._purge_expired_locked(now)
            if len(self._rooms) >= self.max_rooms:
                raise HTTPException(
                    status_code=503,
                    detail="El servidor está lleno en este momento. Intenta en unos minutos.",
                )

            code = self._generate_code_locked()
            host = _GameMember(
                id=f"g-{secrets.token_hex(6)}",
                token=secrets.token_urlsafe(24),
                name=host_name,
                is_host=True,
                favorite_titles=list(favorite_titles),
            )
            room = _GameRoom(
                code=code,
                mode=mode,
                region=region,
                selected_platforms=list(selected_platforms),
                media_type_filter=media_type_filter,
                group_mood=group_mood,
                max_runtime_minutes=max_runtime_minutes,
                seed_title=seed_title,
                pinned_titles=list(pinned_titles or [])[:12],
                members=[host],
                created_at=now,
                updated_at=now,
                updated_at_epoch=time.time(),
                version=1,
                excluded_title_ids=list(dict.fromkeys(excluded_title_ids))[:100],
            )
            self._rooms[code] = room
            session = GameRoomSessionResponse(
                room=room.to_public(),
                member_id=host.id,
                member_token=host.token,
            )
        if to_close:
            await self._close_sockets(to_close, code=1001)
        await self._persist_to_supabase(room)
        return session

    async def authorize_member_and_get_region(self, code: str, token: str | None) -> RegionCode:
        """Verify room existence and caller token before any external TMDB lookups."""
        await self._sync_from_supabase(code)
        async with self._lock:
            room = self._get_room_locked(code)
            self._auth_member_locked(room, token)
            return room.region

    async def issue_ws_ticket(self, code: str, token: str | None) -> GameWsTicketResponse:
        """Issue a single-use 30s ticket authenticating one WebSocket upgrade."""
        await self._sync_from_supabase(code)
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            member = self._auth_member_locked(room, token)
            self._purge_expired_tickets_locked(now)
            if len(self._ws_tickets) >= 2_000:
                self._ws_tickets.popitem(last=False)
            ticket = secrets.token_urlsafe(24)
            self._ws_tickets[ticket] = (room.code, member.id, now + 30.0)
            return GameWsTicketResponse(ticket=ticket, expires_in_seconds=30)

    async def get_room_public(self, code: str) -> GameRoomPublicState:
        await self._sync_from_supabase(code)
        async with self._lock:
            return self._get_room_locked(code).to_public()

    async def join_room(
        self,
        code: str,
        name: str,
        favorite_titles: list[TitleItem],
    ) -> GameRoomSessionResponse:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            if room.phase != "lobby":
                raise HTTPException(
                    status_code=409,
                    detail="La partida ya comenzó. Espera a la siguiente ronda.",
                )
            if len(room.members) >= self.max_members:
                raise HTTPException(
                    status_code=409,
                    detail="La sala ya alcanzó el máximo de 5 participantes.",
                )
            member = _GameMember(
                id=f"g-{secrets.token_hex(6)}",
                token=secrets.token_urlsafe(24),
                name=name,
                is_host=False,
                favorite_titles=list(favorite_titles),
            )
            room.members.append(member)
            # Auto-adapt mode if a 3rd player joins a couple room in lobby
            if len(room.members) >= 3 and room.mode == "couple":
                room.mode = "friends"
            self._touch_room_locked(room, now)
            return GameRoomSessionResponse(
                room=room.to_public(),
                member_id=member.id,
                member_token=member.token,
            )

    async def update_settings(
        self,
        code: str,
        token: str | None,
        *,
        mode: GameMode,
        region: RegionCode,
        selected_platforms: list[PlatformId],
        media_type_filter: MediaTypeFilter,
        group_mood: MoodId,
        max_runtime_minutes: int | None = None,
    ) -> GameRoomPublicState:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            caller = self._auth_member_locked(room, token)
            if not caller.is_host:
                raise HTTPException(
                    status_code=403,
                    detail="Solo quien creó la sala puede cambiar los ajustes.",
                )
            if room.phase != "lobby":
                raise HTTPException(
                    status_code=409,
                    detail="Solo se pueden cambiar ajustes antes de empezar la partida.",
                )
            if mode == "couple" and len(room.members) > 2:
                raise HTTPException(
                    status_code=400,
                    detail="El modo Pareja solo admite hasta 2 personas.",
                )
            room.mode = mode
            room.region = region
            room.selected_platforms = list(selected_platforms)
            room.media_type_filter = media_type_filter
            room.group_mood = group_mood
            room.max_runtime_minutes = max_runtime_minutes
            self._touch_room_locked(room, now)
            return room.to_public()

    async def update_favorites(
        self,
        code: str,
        token: str | None,
        favorite_titles: list[TitleItem],
    ) -> GameRoomPublicState:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            member = self._auth_member_locked(room, token)
            member.favorite_titles = list(favorite_titles)
            self._touch_room_locked(room, now)
            return room.to_public()

    async def submit_proposal(
        self,
        code: str,
        token: str | None,
        title: TitleItem,
    ) -> GameRoomPublicState:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            member = self._auth_member_locked(room, token)
            if room.phase != "lobby":
                raise HTTPException(
                    status_code=409,
                    detail="Solo puedes proponer un título antes de empezar la partida.",
                )
            member.proposal = title
            self._touch_room_locked(room, now)
            return room.to_public()

    async def get_start_inputs(
        self,
        code: str,
        token: str | None,
    ) -> tuple[
        GameMode,
        RegionCode,
        list[PlatformId],
        MediaTypeFilter,
        MoodId,
        list[list[TitleItem]],
        list[TitleItem],
        set[str],
        int | None,
        list[TitleItem],
    ]:
        async with self._lock:
            room = self._get_room_locked(code)
            caller = self._auth_member_locked(room, token)
            if not caller.is_host:
                raise HTTPException(
                    status_code=403,
                    detail="Solo quien creó la sala puede iniciar la partida.",
                )
            if room.phase != "lobby":
                raise HTTPException(
                    status_code=409,
                    detail="La partida ya comenzó.",
                )
            if len(room.members) < 2:
                raise HTTPException(
                    status_code=400,
                    detail="Se necesitan al menos 2 personas para iniciar la partida.",
                )
            favs = [list(m.favorite_titles) for m in room.members]
            if room.seed_title is not None:
                favs.append([room.seed_title])
            proposals = [m.proposal for m in room.members if m.proposal is not None]
            return (
                room.mode,
                room.region,
                list(room.selected_platforms),
                room.media_type_filter,
                room.group_mood,
                favs,
                proposals,
                set(room.excluded_title_ids),
                room.max_runtime_minutes,
                list(room.pinned_titles),
            )

    async def start_with_deck(
        self,
        code: str,
        deck_res: DeckBuildResult | list[TitleItem],
        deck_reasons: dict[str, str] | None = None,
    ) -> GameRoomPublicState:
        now = time.monotonic()
        if isinstance(deck_res, DeckBuildResult):
            deck = list(deck_res.deck)
            reasons = dict(deck_res.deck_reasons)
            if deck_reasons:
                reasons.update(deck_reasons)
        else:
            deck = list(deck_res)
            reasons = dict(deck_reasons or {})

        async with self._lock:
            room = self._get_room_locked(code)
            if room.phase != "lobby":
                raise HTTPException(
                    status_code=409,
                    detail="La partida ya comenzó.",
                )
            if not deck:
                raise HTTPException(
                    status_code=400,
                    detail="No encontramos suficientes títulos con esos filtros. Activa más plataformas.",
                )
            room.deck = list(deck)
            room.deck_reasons = reasons
            room.all_shown_items = {item.id: item for item in deck}
            room.phase = "swiping"
            room.rescue_used = False
            room.ignore_match_shortcut = False
            room.match_title_ids = []
            room.finalists = []
            room.vetoed_title = None
            room.tied_title_ids = []
            room.reveal = None
            for m in room.members:
                m.swipes = {}
                m.used_super_yes = False
                m.veto_submitted = False
                m.veto_target = None
                m.final_vote = None
            self._touch_room_locked(room, now)
            return room.to_public()

    async def record_swipe(
        self,
        code: str,
        token: str | None,
        *,
        title_id: str,
        action: SwipeAction,
    ) -> tuple[GameRoomPublicState, bool, bool]:
        """Record a player's swipe. Returns (state, needs_rescue_deck, needs_finalists)."""
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            member = self._auth_member_locked(room, token)
            if room.phase not in ("swiping", "rescue"):
                raise HTTPException(status_code=409, detail="No es momento de deslizar cartas.")
            deck_ids = [item.id for item in room.deck]
            if title_id not in deck_ids:
                raise HTTPException(status_code=400, detail="Ese título no está en el mazo actual.")

            if action == "super_yes":
                if room.mode != "couple":
                    raise HTTPException(
                        status_code=400,
                        detail="Súper Sí solo está disponible en Modo Pareja.",
                    )
                if member.used_super_yes and member.swipes.get(title_id) != "super_yes":
                    raise HTTPException(
                        status_code=400,
                        detail="Ya usaste tu Súper Sí en esta partida.",
                    )
                member.used_super_yes = True

            member.swipes[title_id] = action
            if action == "seen":
                self._append_excluded_locked(room, title_id)
            self._touch_room_locked(room, now)

            # Check for instant unanimous match (never matching titles marked "seen" / excluded)
            all_ids = list(room.all_shown_items.keys())
            excluded_now = self._all_excluded_ids_locked(room)
            matches = find_unanimous_matches(
                all_ids,
                [m.swipes for m in room.members],
                excluded_ids=excluded_now,
            )
            if matches and not room.ignore_match_shortcut:
                room.match_title_ids = matches
                room.phase = "match"
                return room.to_public(), False, False

            # Check if every member has swiped every card in the current deck (or marked seen)
            all_done = all(
                all(tid in m.swipes or tid in excluded_now for tid in deck_ids)
                for m in room.members
            )
            if not all_done:
                return room.to_public(), False, False

            # Everyone finished swiping this deck!
            if room.mode == "couple" and not room.rescue_used and not matches:
                return room.to_public(), True, False

            return room.to_public(), False, True

    async def get_rescue_inputs(
        self,
        code: str,
    ) -> tuple[
        GameMode,
        RegionCode,
        list[PlatformId],
        MediaTypeFilter,
        MoodId,
        dict[str, TitleItem],
        list[list[TitleItem]],
        list[dict[str, SwipeAction]],
        set[str],
        int | None,
    ]:
        async with self._lock:
            room = self._get_room_locked(code)
            fav_ids = {fav.id for m in room.members for fav in m.favorite_titles}
            excluded = (
                self._all_excluded_ids_locked(room)
                | set(room.all_shown_items.keys())
                | fav_ids
            )
            return (
                room.mode,
                room.region,
                list(room.selected_platforms),
                room.media_type_filter,
                room.group_mood,
                dict(room.all_shown_items),
                [list(m.favorite_titles) for m in room.members],
                [dict(m.swipes) for m in room.members],
                excluded,
                room.max_runtime_minutes,
            )

    async def enter_rescue_with_deck(
        self,
        code: str,
        rescue_res: DeckBuildResult | list[TitleItem],
        deck_reasons: dict[str, str] | None = None,
    ) -> tuple[GameRoomPublicState, bool]:
        """Transition into rescue phase; if rescue_deck is empty, signal direct move to finalists."""
        now = time.monotonic()
        if isinstance(rescue_res, DeckBuildResult):
            rescue_deck = list(rescue_res.deck)
            reasons = dict(rescue_res.deck_reasons)
            if deck_reasons:
                reasons.update(deck_reasons)
        else:
            rescue_deck = list(rescue_res)
            reasons = dict(deck_reasons or {})

        async with self._lock:
            room = self._get_room_locked(code)
            if room.phase not in {"swiping", "match"} or room.rescue_used:
                return room.to_public(), False
            room.rescue_used = True
            room.deck_reasons.update(reasons)
            if not rescue_deck:
                return room.to_public(), True
            room.deck = list(rescue_deck)
            for item in rescue_deck:
                room.all_shown_items[item.id] = item
            room.phase = "rescue"
            self._touch_room_locked(room, now)
            return room.to_public(), False

    async def enter_final_with_fallback(
        self,
        code: str,
        fallback_candidates: list[TitleItem],
    ) -> GameRoomPublicState:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            if room.phase not in {"swiping", "rescue", "match", "veto"}:
                return room.to_public()
            shown_list = list(room.all_shown_items.values())
            excluded_now = self._all_excluded_ids_locked(room)
            finalists = select_finalists(
                deck=shown_list,
                swipes_by_member=[m.swipes for m in room.members],
                fallback_candidates=fallback_candidates,
                count=3,
                excluded_ids=excluded_now,
                max_runtime_minutes=room.max_runtime_minutes,
                region=room.region,
                selected_platforms=list(room.selected_platforms),
                media_type_filter=room.media_type_filter,
                avoided_genres=set(FAMILY_EXCLUDED_GENRES) if room.mode == "family" else set(),
            )
            if not finalists:
                self._reset_room_to_lobby_locked(room, now, clear_proposals=True)
                return room.to_public()
            missing_reasons = [f for f in finalists if f.id not in room.deck_reasons]
            if missing_reasons:
                fav_genres = {
                    g.strip().lower()
                    for m in room.members
                    for fav in m.favorite_titles
                    for g in fav.genres
                    if g.strip()
                }
                room.deck_reasons.update(
                    build_deck_reasons(
                        missing_reasons,
                        mode=room.mode,
                        group_mood=room.group_mood,
                        fav_genres=fav_genres,
                    )
                )
            room.finalists = finalists
            for m in room.members:
                m.veto_submitted = False
                m.veto_target = None
                m.final_vote = None
            room.vetoed_title = None
            room.tied_title_ids = []
            if room.mode == "friends" and len(finalists) >= 3:
                room.phase = "veto"
            else:
                room.phase = "final_vote"
            self._touch_room_locked(room, now)
            return room.to_public()

    async def verify_skip_rescue(self, code: str, token: str | None) -> None:
        async with self._lock:
            room = self._get_room_locked(code)
            caller = self._auth_member_locked(room, token)
            if not caller.is_host:
                raise HTTPException(
                    status_code=403,
                    detail="Solo quien creó la sala puede saltar el rescate.",
                )
            if room.phase != "rescue":
                raise HTTPException(
                    status_code=409,
                    detail="Solo puedes avanzar a la final durante la ronda de rescate.",
                )

    async def handle_match_action(
        self,
        code: str,
        token: str | None,
        *,
        action: str,
        title_id: str | None = None,
    ) -> tuple[GameRoomPublicState, bool]:
        """Accept an instant match (-> reveal) or continue to Final of 3. Returns (state, needs_finalists)."""
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            self._auth_member_locked(room, token)
            if room.phase != "match":
                raise HTTPException(status_code=409, detail="No hay un match activo en este momento.")

            excluded_now = self._all_excluded_ids_locked(room)
            eligible_matches = [mid for mid in room.match_title_ids if mid not in excluded_now]

            if action == "accept":
                if not eligible_matches:
                    room.ignore_match_shortcut = True
                    room.match_title_ids = []
                    self._touch_room_locked(room, now)
                    return room.to_public(), True
                chosen_id = (
                    title_id
                    if title_id and title_id in eligible_matches
                    else eligible_matches[0]
                )
                winner = room.all_shown_items[chosen_id]
                room.phase = "reveal"
                room.reveal = self._build_reveal_locked(room, winner, won_by="match")
                self._touch_room_locked(room, now)
                return room.to_public(), False

            # Continue to Final of 3 (or resume swiping if some cards remain)
            room.ignore_match_shortcut = True
            deck_ids = [item.id for item in room.deck]
            all_done = all(
                all(tid in m.swipes or tid in excluded_now for tid in deck_ids)
                for m in room.members
            )
            if all_done:
                self._touch_room_locked(room, now)
                return room.to_public(), True
            room.phase = "rescue" if room.rescue_used else "swiping"
            self._touch_room_locked(room, now)
            return room.to_public(), False

    async def submit_veto(
        self,
        code: str,
        token: str | None,
        *,
        title_id: str | None,
    ) -> GameRoomPublicState:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            member = self._auth_member_locked(room, token)
            if room.phase != "veto":
                raise HTTPException(status_code=409, detail="La fase de veto no está activa.")
            finalist_ids = {f.id for f in room.finalists}
            if title_id is not None and title_id not in finalist_ids:
                raise HTTPException(status_code=400, detail="Ese título no está en la final.")

            member.veto_submitted = True
            member.veto_target = title_id
            self._touch_room_locked(room, now)

            if all(m.veto_submitted for m in room.members):
                self._resolve_veto_locked(room)

            return room.to_public()

    async def cast_final_vote(
        self,
        code: str,
        token: str | None,
        *,
        title_id: str,
    ) -> GameRoomPublicState:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            member = self._auth_member_locked(room, token)
            if room.phase != "final_vote":
                raise HTTPException(status_code=409, detail="La votación final no está activa.")
            finalist_ids = {f.id for f in room.finalists}
            if title_id not in finalist_ids:
                raise HTTPException(status_code=400, detail="Ese título no está en la final.")

            member.final_vote = title_id
            self._touch_room_locked(room, now)

            if all(m.final_vote is not None for m in room.members):
                self._resolve_final_vote_locked(room)

            return room.to_public()

    async def spin_roulette(
        self,
        code: str,
        token: str | None,
    ) -> GameRoomPublicState:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            self._auth_member_locked(room, token)
            if room.phase != "roulette" or not room.tied_title_ids:
                raise HTTPException(status_code=409, detail="No hay un empate activo para la ruleta.")
            chosen_id = secrets.choice(room.tied_title_ids)
            winner = next(f for f in room.finalists if f.id == chosen_id)
            room.phase = "reveal"
            room.reveal = self._build_reveal_locked(room, winner, won_by="roulette")
            self._touch_room_locked(room, now)
            return room.to_public()

    async def leave_room(
        self,
        code: str,
        token: str | None = None,
        *,
        member_id: str | None = None,
    ) -> tuple[GameRoomPublicState | None, bool, bool]:
        """Remove caller from room, reassign host, handle 1-player fallback or phase completion."""
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            leaving = self._resolve_member_locked(room, token=token, member_id=member_id)

            for tid, act in leaving.swipes.items():
                if act == "seen":
                    self._append_excluded_locked(room, tid)

            room.members = [m for m in room.members if m.id != leaving.id]
            if not room.members:
                self._rooms.pop(room.code, None)
                to_close = list(self._ws_connections.pop(room.code, ()))
                self._prune_orphan_op_locks_locked()
                if to_close:
                    asyncio.create_task(self._close_sockets(to_close, code=1001))
                return None, False, False

            if not any(m.is_host for m in room.members):
                room.members[0].is_host = True

            self._touch_room_locked(room, now)

            if len(room.members) == 1 and room.phase not in ("lobby", "reveal"):
                self._reset_room_to_lobby_locked(room, now, clear_proposals=False)
                return room.to_public(), False, False

            if len(room.members) >= 2:
                if room.phase in ("swiping", "rescue"):
                    excluded_now = self._all_excluded_ids_locked(room)
                    all_ids = list(room.all_shown_items.keys())
                    matches = find_unanimous_matches(
                        all_ids,
                        [m.swipes for m in room.members],
                        excluded_ids=excluded_now,
                    )
                    if matches and not room.ignore_match_shortcut:
                        room.match_title_ids = matches
                        room.phase = "match"
                        return room.to_public(), False, False
                    deck_ids = [item.id for item in room.deck]
                    all_done = all(
                        all(tid in m.swipes or tid in excluded_now for tid in deck_ids)
                        for m in room.members
                    )
                    if all_done:
                        if room.mode == "couple" and not room.rescue_used and not matches:
                            return room.to_public(), True, False
                        return room.to_public(), False, True
                elif room.phase == "veto" and all(m.veto_submitted for m in room.members):
                    self._resolve_veto_locked(room)
                elif room.phase == "final_vote" and all(
                    m.final_vote is not None for m in room.members
                ):
                    self._resolve_final_vote_locked(room)

            return room.to_public(), False, False

    async def advance_phase(
        self,
        code: str,
        token: str | None = None,
        *,
        member_id: str | None = None,
    ) -> tuple[GameRoomPublicState, bool, bool]:
        """Host-only phase advance when a member is lagging/AFK."""
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            caller = self._resolve_member_locked(room, token=token, member_id=member_id)
            if not caller.is_host:
                raise HTTPException(
                    status_code=403,
                    detail="Solo quien creó la sala puede avanzar la fase.",
                )
            if room.phase not in ("swiping", "rescue", "veto", "final_vote"):
                raise HTTPException(
                    status_code=409,
                    detail="No hay una fase activa para avanzar en este momento.",
                )
            if len(room.members) < 2:
                raise HTTPException(
                    status_code=409,
                    detail="Se necesitan al menos 2 participantes para avanzar.",
                )

            if room.phase in ("swiping", "rescue"):
                if not any(m.swipes for m in room.members):
                    raise HTTPException(
                        status_code=400,
                        detail="Al menos una persona debe deslizar cartas antes de avanzar.",
                    )
                self._touch_room_locked(room, now)
                excluded_now = self._all_excluded_ids_locked(room)
                all_ids = list(room.all_shown_items.keys())
                matches = find_unanimous_matches(
                    all_ids,
                    [m.swipes for m in room.members],
                    excluded_ids=excluded_now,
                )
                if (
                    room.mode == "couple"
                    and not room.rescue_used
                    and room.phase == "swiping"
                    and not matches
                ):
                    return room.to_public(), True, False
                return room.to_public(), False, True

            if room.phase == "veto":
                for m in room.members:
                    if not m.veto_submitted:
                        m.veto_submitted = True
                        m.veto_target = None
                self._resolve_veto_locked(room)
                self._touch_room_locked(room, now)
                return room.to_public(), False, False

            # room.phase == "final_vote"
            cast_votes = [m.final_vote for m in room.members if m.final_vote is not None]
            if not cast_votes:
                raise HTTPException(
                    status_code=400,
                    detail="Al menos una persona debe votar antes de cerrar la votación.",
                )
            self._resolve_final_vote_locked(room)
            self._touch_room_locked(room, now)
            return room.to_public(), False, False

    async def get_member_me(
        self,
        code: str,
        token: str | None = None,
        *,
        member_id: str | None = None,
    ) -> GameRoomMeResponse:
        """Return caller's private swipes/choices + public room snapshot (never peers' secrets)."""
        await self._sync_from_supabase(code)
        async with self._lock:
            room = self._get_room_locked(code)
            member = self._resolve_member_locked(room, token=token, member_id=member_id)
            return GameRoomMeResponse(
                room=room.to_public(),
                member_id=member.id,
                swipes=dict(member.swipes),
                proposal_title_id=member.proposal.id if member.proposal is not None else None,
                veto_target_id=member.veto_target,
                final_vote_id=member.final_vote,
            )

    async def restart_lobby(
        self,
        code: str,
        token: str | None,
    ) -> GameRoomPublicState:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            caller = self._auth_member_locked(room, token)
            if room.phase != "reveal" and not caller.is_host:
                raise HTTPException(
                    status_code=403,
                    detail="Solo quien creó la sala puede reiniciar una partida en curso.",
                )
            self._reset_room_to_lobby_locked(room, now, clear_proposals=True)
            return room.to_public()

    async def validate_ws_ticket(self, code: str, *, ticket: str | None = None) -> str:
        """Validate and consume a one-time WS ticket before calling websocket.accept()."""
        await self._sync_from_supabase(code)
        normalized = self.normalize_code(code)
        now = time.monotonic()
        async with self._lock:
            self._purge_expired_tickets_locked(now)
            if not ticket or not ticket.strip():
                raise HTTPException(status_code=401, detail="Falta el ticket de conexión.")
            ticket_info = self._ws_tickets.pop(ticket.strip(), None)
            if ticket_info is None:
                raise HTTPException(status_code=403, detail="Ticket de conexión inválido o expirado.")
            ticket_code, ticket_member_id, expires_at = ticket_info
            if ticket_code != normalized or now >= expires_at:
                raise HTTPException(status_code=403, detail="Ticket de conexión inválido o expirado.")
            room = self._get_room_locked(normalized)
            if not any(m.id == ticket_member_id for m in room.members):
                raise HTTPException(status_code=403, detail="El participante ya no está en la sala.")
            total_ws = sum(len(s) for s in self._ws_connections.values())
            if total_ws >= self.max_total_ws:
                raise HTTPException(
                    status_code=429,
                    detail="Demasiadas conexiones WebSocket activas.",
                )
            sockets = self._ws_connections.get(normalized)
            if sockets is not None and len(sockets) >= self.max_ws_per_room:
                raise HTTPException(
                    status_code=429,
                    detail="Demasiadas conexiones simultáneas en esta sala.",
                )
            return normalized

    async def attach_ws(self, code: str, websocket: WebSocket) -> GameRoomPublicState:
        """Register an already-accepted WebSocket and return the latest room snapshot."""
        normalized = self.normalize_code(code)
        async with self._lock:
            room = self._get_room_locked(normalized)
            total_ws = sum(len(s) for s in self._ws_connections.values())
            if total_ws >= self.max_total_ws:
                raise HTTPException(
                    status_code=429,
                    detail="Demasiadas conexiones WebSocket activas.",
                )
            sockets = self._ws_connections.setdefault(normalized, set())
            if len(sockets) >= self.max_ws_per_room:
                raise HTTPException(
                    status_code=429,
                    detail="Demasiadas conexiones simultáneas en esta sala.",
                )
            sockets.add(websocket)
            return room.to_public()

    async def register_ws(
        self,
        code: str,
        websocket: WebSocket,
        *,
        ticket: str | None = None,
    ) -> GameRoomPublicState:
        normalized = await self.validate_ws_ticket(code, ticket=ticket)
        return await self.attach_ws(normalized, websocket)

    async def unregister_ws(self, code: str, websocket: WebSocket) -> None:
        normalized = code.strip().upper()
        async with self._lock:
            sockets = self._ws_connections.get(normalized)
            if sockets:
                sockets.discard(websocket)
                if not sockets:
                    self._ws_connections.pop(normalized, None)

    async def broadcast_state(self, state: GameRoomPublicState) -> None:
        async with self._lock:
            sockets = list(self._ws_connections.get(state.code, ()))
        if not sockets:
            return
        payload = state.model_dump(mode="json")
        dead: list[WebSocket] = []
        for ws in sockets:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                active = self._ws_connections.get(state.code)
                if active:
                    for ws in dead:
                        active.discard(ws)
