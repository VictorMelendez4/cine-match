import asyncio
import hmac
import secrets
import time
from collections import OrderedDict
from dataclasses import dataclass, field

from fastapi import HTTPException, WebSocket

from app.models.schemas import (
    ROOM_CODE_RE,
    MediaTypeFilter,
    MoodId,
    ParticipantProfile,
    PlatformId,
    RecommendRequest,
    RecommendResponse,
    RegionCode,
    RoomMemberPublic,
    RoomPublicState,
    RoomSessionResponse,
    RoomVoteTally,
    TitleItem,
    VoteValue,
)

_ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


@dataclass
class _MemberRecord:
    id: str
    token: str
    name: str
    is_host: bool
    favorite_titles: list[TitleItem] = field(default_factory=list)
    avoided_genres: list[str] = field(default_factory=list)
    max_runtime_minutes: int | None = None
    ready: bool = False

    def to_public(self) -> RoomMemberPublic:
        return RoomMemberPublic(
            id=self.id,
            name=self.name,
            is_host=self.is_host,
            favorite_titles=list(self.favorite_titles),
            avoided_genres=list(self.avoided_genres),
            max_runtime_minutes=self.max_runtime_minutes,
            ready=self.ready,
        )


@dataclass
class _RoomRecord:
    code: str
    region: RegionCode
    selected_platforms: list[PlatformId]
    media_type_filter: MediaTypeFilter
    group_mood: MoodId
    members: list[_MemberRecord]
    created_at: float
    updated_at: float
    dismissed_title_ids: list[str] = field(default_factory=list)
    results: RecommendResponse | None = None
    votes: dict[str, dict[str, VoteValue]] = field(default_factory=dict)
    roulette_winner_id: str | None = None

    def to_public(self) -> RoomPublicState:
        member_names = {m.id: m.name for m in self.members}
        tallies: dict[str, RoomVoteTally] = {}
        for title_id, member_votes in self.votes.items():
            voters_up: list[str] = []
            voters_down: list[str] = []
            for mid, vote in member_votes.items():
                m_name = member_names.get(mid)
                if not m_name:
                    continue
                if vote == "up":
                    voters_up.append(m_name)
                elif vote == "down":
                    voters_down.append(m_name)
            if voters_up or voters_down:
                tallies[title_id] = RoomVoteTally(
                    up=len(voters_up),
                    down=len(voters_down),
                    voters_up=voters_up,
                    voters_down=voters_down,
                )

        return RoomPublicState(
            code=self.code,
            region=self.region,
            selected_platforms=list(self.selected_platforms),
            media_type_filter=self.media_type_filter,
            group_mood=self.group_mood,
            members=[m.to_public() for m in self.members],
            dismissed_title_ids=list(self.dismissed_title_ids),
            results=self.results,
            votes=tallies,
            roulette_winner_id=self.roulette_winner_id,
            updated_at=self.updated_at,
        )


class RoomStore:
    """Bounded, ephemeral in-memory store for multi-device group sessions."""

    def __init__(
        self,
        max_rooms: int = 500,
        ttl_seconds: int = 7_200,
        max_members: int = 5,
        max_ws_per_room: int = 12,
    ) -> None:
        self.max_rooms = max_rooms
        self.ttl_seconds = ttl_seconds
        self.max_members = max_members
        self.max_ws_per_room = max_ws_per_room
        self._lock = asyncio.Lock()
        self._rooms: OrderedDict[str, _RoomRecord] = OrderedDict()
        self._ws_connections: dict[str, set[WebSocket]] = {}

    def _purge_expired_locked(self, now: float) -> None:
        expired = [
            code
            for code, rec in self._rooms.items()
            if (now - rec.updated_at) > self.ttl_seconds
        ]
        for code in expired:
            self._rooms.pop(code, None)
            self._ws_connections.pop(code, None)

    @staticmethod
    def normalize_code(code: str) -> str:
        normalized = code.strip().upper()
        if not ROOM_CODE_RE.fullmatch(normalized):
            raise HTTPException(status_code=400, detail="Código de sala inválido.")
        return normalized

    def _get_room_locked(self, code: str) -> _RoomRecord:
        normalized = self.normalize_code(code)
        now = time.monotonic()
        self._purge_expired_locked(now)
        room = self._rooms.get(normalized)
        if room is None:
            raise HTTPException(status_code=404, detail="La sala no existe o ya expiró.")
        self._rooms.move_to_end(normalized)
        return room

    @staticmethod
    def _auth_member_locked(room: _RoomRecord, token: str | None) -> _MemberRecord:
        if not token or not token.strip():
            raise HTTPException(status_code=401, detail="Falta el token de participante.")
        cleaned = token.strip()
        for member in room.members:
            if hmac.compare_digest(member.token, cleaned):
                return member
        raise HTTPException(status_code=403, detail="Token de participante inválido para esta sala.")

    def _generate_code_locked(self) -> str:
        for _ in range(30):
            candidate = "".join(secrets.choice(_ROOM_ALPHABET) for _ in range(6))
            if candidate not in self._rooms:
                return candidate
        raise HTTPException(status_code=503, detail="No se pudo generar un código de sala.")

    async def create_room(
        self,
        host_name: str,
        region: RegionCode,
        selected_platforms: list[PlatformId],
        media_type_filter: MediaTypeFilter,
        group_mood: MoodId,
    ) -> RoomSessionResponse:
        now = time.monotonic()
        async with self._lock:
            self._purge_expired_locked(now)
            if len(self._rooms) >= self.max_rooms:
                oldest_code, _ = self._rooms.popitem(last=False)
                self._ws_connections.pop(oldest_code, None)

            code = self._generate_code_locked()
            host = _MemberRecord(
                id=f"m-{secrets.token_hex(6)}",
                token=secrets.token_urlsafe(24),
                name=host_name,
                is_host=True,
            )
            room = _RoomRecord(
                code=code,
                region=region,
                selected_platforms=list(selected_platforms),
                media_type_filter=media_type_filter,
                group_mood=group_mood,
                members=[host],
                created_at=now,
                updated_at=time.time(),
            )
            room.updated_at = now
            self._rooms[code] = room
            return RoomSessionResponse(
                room=room.to_public(),
                member_id=host.id,
                member_token=host.token,
            )

    async def get_room_public(self, code: str) -> RoomPublicState:
        async with self._lock:
            room = self._get_room_locked(code)
            return room.to_public()

    async def join_room(self, code: str, name: str) -> RoomSessionResponse:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            if len(room.members) >= self.max_members:
                raise HTTPException(
                    status_code=409,
                    detail="La sala ya alcanzó el máximo de 5 participantes.",
                )
            member = _MemberRecord(
                id=f"m-{secrets.token_hex(6)}",
                token=secrets.token_urlsafe(24),
                name=name,
                is_host=False,
            )
            room.members.append(member)
            room.updated_at = now
            return RoomSessionResponse(
                room=room.to_public(),
                member_id=member.id,
                member_token=member.token,
            )

    async def update_profile(
        self,
        code: str,
        token: str | None,
        *,
        name: str,
        favorite_titles: list[TitleItem],
        avoided_genres: list[str],
        max_runtime_minutes: int | None,
        ready: bool,
    ) -> RoomPublicState:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            member = self._auth_member_locked(room, token)
            member.name = name
            member.favorite_titles = list(favorite_titles)
            member.avoided_genres = list(avoided_genres)
            member.max_runtime_minutes = max_runtime_minutes
            member.ready = ready and len(favorite_titles) >= 2
            room.updated_at = now
            return room.to_public()

    async def update_settings(
        self,
        code: str,
        token: str | None,
        *,
        region: RegionCode,
        selected_platforms: list[PlatformId],
        media_type_filter: MediaTypeFilter,
        group_mood: MoodId,
    ) -> RoomPublicState:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            self._auth_member_locked(room, token)
            room.region = region
            room.selected_platforms = list(selected_platforms)
            room.media_type_filter = media_type_filter
            room.group_mood = group_mood
            room.updated_at = now
            return room.to_public()

    async def build_recommend_request(
        self,
        code: str,
        token: str | None,
    ) -> tuple[RecommendRequest, list[str]]:
        async with self._lock:
            room = self._get_room_locked(code)
            self._auth_member_locked(room, token)
            if len(room.members) < 2:
                raise HTTPException(
                    status_code=400,
                    detail="Se necesitan al menos 2 integrantes en la sala para recomendar.",
                )
            incomplete = [m.name for m in room.members if len(m.favorite_titles) < 2]
            if incomplete:
                raise HTTPException(
                    status_code=400,
                    detail=f"Falta que elijan al menos 2 títulos: {', '.join(incomplete)}",
                )
            profiles = [
                ParticipantProfile(
                    name=m.name,
                    favorite_title_ids=[t.id for t in m.favorite_titles],
                    avoided_genres=m.avoided_genres,
                    max_runtime_minutes=m.max_runtime_minutes,
                )
                for m in room.members
            ]
            req = RecommendRequest(
                participants=profiles,
                selected_platforms=room.selected_platforms,
                media_type_filter=room.media_type_filter,
                region=room.region,
                group_mood=room.group_mood,
                excluded_title_ids=room.dismissed_title_ids,
            )
            all_loved = list({tid for p in profiles for tid in p.favorite_title_ids})
            return req, all_loved

    async def set_results(self, code: str, results: RecommendResponse) -> RoomPublicState:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            valid_ids = {rec.item.id for rec in results.recommendations}
            room.results = results
            room.votes = {tid: mv for tid, mv in room.votes.items() if tid in valid_ids}
            room.roulette_winner_id = None
            room.updated_at = now
            return room.to_public()

    async def add_dismissed_title(
        self,
        code: str,
        token: str | None,
        title_id: str,
    ) -> tuple[RecommendRequest, list[str]]:
        async with self._lock:
            room = self._get_room_locked(code)
            self._auth_member_locked(room, token)
            if title_id not in room.dismissed_title_ids:
                if len(room.dismissed_title_ids) >= 30:
                    raise HTTPException(
                        status_code=400,
                        detail="Se alcanzó el máximo de títulos descartados en esta sala.",
                    )
                room.dismissed_title_ids.append(title_id)
            room.votes.pop(title_id, None)
            if room.roulette_winner_id == title_id:
                room.roulette_winner_id = None
        return await self.build_recommend_request(code, token)

    async def cast_vote(
        self,
        code: str,
        token: str | None,
        *,
        title_id: str,
        vote: VoteValue,
    ) -> RoomPublicState:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            member = self._auth_member_locked(room, token)
            if room.results is None or not any(
                rec.item.id == title_id for rec in room.results.recommendations
            ):
                raise HTTPException(
                    status_code=400,
                    detail="Solo puedes votar por títulos que estén en el Top 5 actual.",
                )
            title_votes = room.votes.setdefault(title_id, {})
            if vote == "none":
                title_votes.pop(member.id, None)
            else:
                title_votes[member.id] = vote
            room.updated_at = now
            return room.to_public()

    async def spin_roulette(self, code: str, token: str | None) -> RoomPublicState:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            self._auth_member_locked(room, token)
            if room.results is None or not room.results.recommendations:
                raise HTTPException(
                    status_code=400,
                    detail="Calcula el Top 5 antes de girar la ruleta.",
                )

            recs = room.results.recommendations
            # Prefer candidates with best net vote score; pick randomly among tied top candidates
            best_net = -10_000
            pool: list[str] = []
            for rec in recs:
                tid = rec.item.id
                mv = room.votes.get(tid, {})
                ups = sum(1 for v in mv.values() if v == "up")
                downs = sum(1 for v in mv.values() if v == "down")
                net = ups - downs
                if net > best_net:
                    best_net = net
                    pool = [tid]
                elif net == best_net:
                    pool.append(tid)

            room.roulette_winner_id = secrets.choice(pool)
            room.updated_at = now
            return room.to_public()

    async def leave_room(self, code: str, token: str | None) -> RoomPublicState | None:
        now = time.monotonic()
        async with self._lock:
            room = self._get_room_locked(code)
            member = self._auth_member_locked(room, token)
            room.members = [m for m in room.members if m.id != member.id]
            for mv in room.votes.values():
                mv.pop(member.id, None)
            if not room.members:
                self._rooms.pop(room.code, None)
                self._ws_connections.pop(room.code, None)
                return None
            if not any(m.is_host for m in room.members):
                room.members[0].is_host = True
            room.updated_at = now
            return room.to_public()

    async def connect_ws(self, code: str, websocket: WebSocket) -> RoomPublicState | None:
        async with self._lock:
            try:
                room = self._get_room_locked(code)
            except HTTPException:
                return None
            conns = self._ws_connections.setdefault(room.code, set())
            if len(conns) >= self.max_ws_per_room:
                return None
            conns.add(websocket)
            return room.to_public()

    async def disconnect_ws(self, code: str, websocket: WebSocket) -> None:
        normalized = code.strip().upper()
        async with self._lock:
            conns = self._ws_connections.get(normalized)
            if conns is not None:
                conns.discard(websocket)
                if not conns:
                    self._ws_connections.pop(normalized, None)

    async def broadcast_state(self, state: RoomPublicState) -> None:
        async with self._lock:
            conns = list(self._ws_connections.get(state.code, set()))
        if not conns:
            return
        payload = state.model_dump(mode="json")
        dead: list[WebSocket] = []
        for ws in conns:
            try:
                await ws.send_json({"type": "room_state", "room": payload})
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                bucket = self._ws_connections.get(state.code)
                if bucket:
                    for ws in dead:
                        bucket.discard(ws)

    def reset(self) -> None:
        """Clear all rooms and sockets (for deterministic tests)."""
        self._rooms.clear()
        self._ws_connections.clear()
