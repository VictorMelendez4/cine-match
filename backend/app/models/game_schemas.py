"""Strict Pydantic schemas for Tanda's interactive game flow (Couple, Friends, Family)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.schemas import (
    SUPPORTED_PLATFORMS,
    TITLE_ID_RE,
    MediaTypeFilter,
    MoodId,
    PlatformId,
    RegionCode,
    TitleItem,
    _validate_participant_name,
    _validate_title_id_list,
)

GameMode = Literal["solo", "couple", "friends", "family"]
SwipeAction = Literal["yes", "no", "seen", "super_yes"]
GamePhase = Literal[
    "lobby",
    "swiping",
    "match",
    "rescue",
    "veto",
    "final_vote",
    "roulette",
    "reveal",
]

MODE_DECK_SIZES: dict[GameMode, int] = {
    "solo": 8,
    "couple": 8,
    "family": 10,
    "friends": 12,
}
COUPLE_RESCUE_SIZE = 6
MAX_FAVORITE_TITLES = 12
FAMILY_EXCLUDED_GENRES: frozenset[str] = frozenset(
    {"terror", "crimen", "thriller", "suspense", "horror", "crime"}
)
FAMILY_PREFERRED_GENRES: frozenset[str] = frozenset(
    {"animación", "familia", "aventura", "comedia", "fantasía", "música"}
)


class SocialInsight(BaseModel):
    """A short, playful social observation shown on the final reveal card."""

    kind: str
    headline: str
    detail: str


class GameDeckRequest(BaseModel):
    """Request to build a personalized shared deck (used by 1-phone local mode)."""

    model_config = ConfigDict(extra="forbid")

    mode: GameMode = "couple"
    region: RegionCode = "MX"
    selected_platforms: list[PlatformId] = Field(
        default_factory=lambda: list(SUPPORTED_PLATFORMS.keys()),
        min_length=1,
        max_length=9,
    )
    media_type_filter: MediaTypeFilter = "all"
    group_mood: MoodId = "any"
    member_favorite_ids: list[list[str]] = Field(default_factory=list, max_length=5)
    proposal_title_ids: list[str] = Field(default_factory=list, max_length=5)
    pinned_title_ids: list[str] = Field(default_factory=list, max_length=12)
    seed_title_id: str | None = None
    excluded_title_ids: list[str] = Field(default_factory=list, max_length=100)
    max_runtime_minutes: int | None = Field(default=None, ge=60, le=240)

    @field_validator("seed_title_id")
    @classmethod
    def _validate_seed_tid(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not TITLE_ID_RE.fullmatch(value):
            raise ValueError("Formato de ID de título inválido.")
        return value

    @field_validator("selected_platforms")
    @classmethod
    def _dedup_platforms(cls, values: list[PlatformId]) -> list[PlatformId]:
        return list(dict.fromkeys(values))

    @field_validator("member_favorite_ids")
    @classmethod
    def _validate_member_favs(cls, groups: list[list[str]]) -> list[list[str]]:
        validated: list[list[str]] = []
        for ids in groups:
            if len(ids) > MAX_FAVORITE_TITLES:
                raise ValueError(
                    f"Puedes elegir como máximo {MAX_FAVORITE_TITLES} títulos favoritos por participante."
                )
            validated.append(_validate_title_id_list(ids, reject_duplicates=True))
        return validated

    @field_validator("proposal_title_ids", "pinned_title_ids")
    @classmethod
    def _validate_proposals(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=False)

    @field_validator("excluded_title_ids", "pinned_title_ids")
    @classmethod
    def _validate_excluded(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=False)

    @model_validator(mode="after")
    def _require_favorites_without_seed(self) -> GameDeckRequest:
        if self.seed_title_id or self.pinned_title_ids:
            return self
        if not self.member_favorite_ids:
            raise ValueError(
                "Elige al menos 1 título favorito por participante para armar el mazo."
            )
        missing_indices = [
            idx + 1 for idx, favs in enumerate(self.member_favorite_ids) if len(favs) < 1
        ]
        if missing_indices:
            if self.mode == "solo":
                raise ValueError("Elige al menos 1 título favorito para armar tu mazo Solo.")
            who = ", ".join(f"Persona {i}" for i in missing_indices)
            raise ValueError(f"Falta elegir al menos 1 favorita para: {who}.")
        return self


class GameDeckResponse(BaseModel):
    """Personalized shared deck returned to the client."""

    deck: list[TitleItem]
    mode: GameMode
    catalog_mode: Literal["demo", "tmdb"]
    deck_reasons: dict[str, str] = Field(default_factory=dict)


class MemberSwipeMap(BaseModel):
    """One participant's swipes for local 1-phone rescue/finalist evaluation."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(max_length=120)
    favorite_title_ids: list[str] = Field(default_factory=list, max_length=MAX_FAVORITE_TITLES)
    proposal_title_id: str | None = None
    swipes: dict[str, SwipeAction] = Field(default_factory=dict)

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str) -> str:
        return _validate_participant_name(value)

    @field_validator("favorite_title_ids")
    @classmethod
    def _validate_favs(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=True)

    @field_validator("proposal_title_id")
    @classmethod
    def _validate_prop(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not TITLE_ID_RE.fullmatch(value):
            raise ValueError("Formato de ID de título inválido.")
        return value

    @field_validator("swipes")
    @classmethod
    def _validate_swipes(cls, mapping: dict[str, SwipeAction]) -> dict[str, SwipeAction]:
        if len(mapping) > 40:
            raise ValueError("Demasiadas cartas deslizadas.")
        for tid in mapping:
            if not TITLE_ID_RE.fullmatch(tid):
                raise ValueError("Formato de ID de título inválido.")
        return mapping


class GameRescueRequest(BaseModel):
    """Request for an adaptive 6-card rescue deck in Couple/Solo mode when 0 matches occurred."""

    model_config = ConfigDict(extra="forbid")

    mode: GameMode = "couple"
    region: RegionCode = "MX"
    selected_platforms: list[PlatformId] = Field(min_length=1, max_length=9)
    media_type_filter: MediaTypeFilter = "all"
    group_mood: MoodId = "any"
    members: list[MemberSwipeMap] = Field(min_length=1, max_length=5)
    shown_title_ids: list[str] = Field(default_factory=list, max_length=60)
    excluded_title_ids: list[str] = Field(default_factory=list, max_length=100)
    max_runtime_minutes: int | None = Field(default=None, ge=60, le=240)

    @field_validator("shown_title_ids", "excluded_title_ids")
    @classmethod
    def _validate_ids(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=False)

    @model_validator(mode="after")
    def _cap_total_lookup_ids(self) -> GameRescueRequest:
        if self.mode == "solo" and len(self.members) != 1:
            raise ValueError("El modo Solo requiere exactamente 1 participante.")
        if self.mode != "solo" and len(self.members) < 2:
            raise ValueError("Este modo requiere al menos 2 participantes.")
        unique_ids: set[str] = set(self.shown_title_ids)
        for m in self.members:
            unique_ids.update(m.favorite_title_ids)
            unique_ids.update(m.swipes.keys())
        if len(unique_ids) > 120:
            raise ValueError("Demasiados títulos únicos en la solicitud de rescate.")
        return self


class GameFinalizeRequest(BaseModel):
    """Compute Final of 3 (and social insights) for 1-phone local pass-and-play or solo."""

    model_config = ConfigDict(extra="forbid")

    mode: GameMode = "couple"
    region: RegionCode = "MX"
    selected_platforms: list[PlatformId] = Field(min_length=1, max_length=9)
    media_type_filter: MediaTypeFilter = "all"
    group_mood: MoodId = "any"
    members: list[MemberSwipeMap] = Field(min_length=1, max_length=5)
    deck_title_ids: list[str] = Field(min_length=1, max_length=40)
    excluded_title_ids: list[str] = Field(default_factory=list, max_length=100)
    max_runtime_minutes: int | None = Field(default=None, ge=60, le=240)

    @field_validator("deck_title_ids", "excluded_title_ids")
    @classmethod
    def _validate_ids(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=False)

    @model_validator(mode="after")
    def _validate_member_count_for_mode(self) -> GameFinalizeRequest:
        if self.mode == "solo" and len(self.members) != 1:
            raise ValueError("El modo Solo requiere exactamente 1 participante.")
        if self.mode != "solo" and len(self.members) < 2:
            raise ValueError("Este modo requiere al menos 2 participantes.")
        return self


class GameFinalizeResponse(BaseModel):
    """Final 3 candidates and precomputed social insights for 1-phone mode."""

    finalists: list[TitleItem]
    match_title_ids: list[str]
    insights: list[SocialInsight]
    deck_reasons: dict[str, str] = Field(default_factory=dict)
    compatibility_pct: int | None = None
    compatibility_agreed: int = 0
    compatibility_compared: int = 0


# --- Multi-device Game Room Schemas ---


class GameRoomCreateRequest(BaseModel):
    """Create a new ephemeral multi-device Tanda game room."""

    model_config = ConfigDict(extra="forbid")

    host_name: str = Field(max_length=120)
    mode: GameMode = "couple"

    @field_validator("mode")
    @classmethod
    def _reject_solo_room(cls, value: GameMode) -> GameMode:
        if value == "solo":
            raise ValueError("El modo Solo se juega directamente en tu dispositivo.")
        return value
    region: RegionCode = "MX"
    selected_platforms: list[PlatformId] = Field(
        default_factory=lambda: list(SUPPORTED_PLATFORMS.keys()),
        min_length=1,
        max_length=9,
    )
    media_type_filter: MediaTypeFilter = "all"
    group_mood: MoodId = "any"
    favorite_title_ids: list[str] = Field(default_factory=list, max_length=MAX_FAVORITE_TITLES)
    pinned_title_ids: list[str] = Field(default_factory=list, max_length=12)
    seed_title_id: str | None = None
    excluded_title_ids: list[str] = Field(default_factory=list, max_length=100)
    max_runtime_minutes: int | None = Field(default=None, ge=60, le=240)

    @field_validator("seed_title_id")
    @classmethod
    def _validate_room_seed_tid(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not TITLE_ID_RE.fullmatch(value):
            raise ValueError("Formato de ID de título inválido.")
        return value

    @field_validator("host_name")
    @classmethod
    def _validate_host_name(cls, value: str) -> str:
        return _validate_participant_name(value)

    @field_validator("selected_platforms")
    @classmethod
    def _dedup_platforms(cls, values: list[PlatformId]) -> list[PlatformId]:
        return list(dict.fromkeys(values))

    @field_validator("favorite_title_ids")
    @classmethod
    def _validate_favs(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=True)

    @field_validator("excluded_title_ids", "pinned_title_ids")
    @classmethod
    def _validate_excluded(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=False)


class GameRoomJoinRequest(BaseModel):
    """Join an existing Tanda game room."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(max_length=120)
    favorite_title_ids: list[str] = Field(default_factory=list, max_length=MAX_FAVORITE_TITLES)

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str) -> str:
        return _validate_participant_name(value)

    @field_validator("favorite_title_ids")
    @classmethod
    def _validate_favs(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=True)


class GameRoomSettingsRequest(BaseModel):
    """Update lobby settings before starting the game."""

    model_config = ConfigDict(extra="forbid")

    mode: GameMode = "couple"

    @field_validator("mode")
    @classmethod
    def _reject_solo_room_settings(cls, value: GameMode) -> GameMode:
        if value == "solo":
            raise ValueError("El modo Solo se juega directamente en tu dispositivo.")
        return value
    region: RegionCode = "MX"
    selected_platforms: list[PlatformId] = Field(min_length=1, max_length=9)
    media_type_filter: MediaTypeFilter = "all"
    group_mood: MoodId = "any"
    max_runtime_minutes: int | None = Field(default=None, ge=60, le=240)

    @field_validator("selected_platforms")
    @classmethod
    def _dedup_platforms(cls, values: list[PlatformId]) -> list[PlatformId]:
        return list(dict.fromkeys(values))


class GameProposalRequest(BaseModel):
    """Submit 1 anonymous title proposal into the shared deck during lobby."""

    model_config = ConfigDict(extra="forbid")

    title_id: str

    @field_validator("title_id")
    @classmethod
    def _validate_tid(cls, value: str) -> str:
        if not TITLE_ID_RE.fullmatch(value):
            raise ValueError("Formato de ID de título inválido.")
        return value


class GameFavoritesUpdateRequest(BaseModel):
    """Update caller's saved favorite titles in the lobby for deck personalization."""

    model_config = ConfigDict(extra="forbid")

    favorite_title_ids: list[str] = Field(default_factory=list, max_length=MAX_FAVORITE_TITLES)

    @field_validator("favorite_title_ids")
    @classmethod
    def _validate_favs(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=True)


class GameSwipeRequest(BaseModel):
    """Record a single swipe on the current shared deck."""

    model_config = ConfigDict(extra="forbid")

    title_id: str
    action: SwipeAction

    @field_validator("title_id")
    @classmethod
    def _validate_tid(cls, value: str) -> str:
        if not TITLE_ID_RE.fullmatch(value):
            raise ValueError("Formato de ID de título inválido.")
        return value


class GameMatchActionRequest(BaseModel):
    """Decide whether to accept an instant Match or continue to Final of 3."""

    model_config = ConfigDict(extra="forbid")

    action: Literal["accept", "continue"]
    title_id: str | None = None

    @field_validator("title_id")
    @classmethod
    def _validate_tid(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not TITLE_ID_RE.fullmatch(value):
            raise ValueError("Formato de ID de título inválido.")
        return value


class GameVetoRequest(BaseModel):
    """Submit an optional secret veto on one finalist in Friends mode."""

    model_config = ConfigDict(extra="forbid")

    title_id: str | None = None

    @field_validator("title_id")
    @classmethod
    def _validate_tid(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not TITLE_ID_RE.fullmatch(value):
            raise ValueError("Formato de ID de título inválido.")
        return value


class GameFinalVoteRequest(BaseModel):
    """Cast a secret final vote for one of the remaining finalists."""

    model_config = ConfigDict(extra="forbid")

    title_id: str

    @field_validator("title_id")
    @classmethod
    def _validate_tid(cls, value: str) -> str:
        if not TITLE_ID_RE.fullmatch(value):
            raise ValueError("Formato de ID de título inválido.")
        return value


class GameMemberPublic(BaseModel):
    """Public status of a player in a game room (never exposes secret votes or proposals)."""

    id: str
    name: str
    is_host: bool
    has_favorites: bool = False
    has_proposed: bool = False
    swiped_count: int = 0
    used_super_yes: bool = False
    has_vetoed: bool = False
    has_voted: bool = False


class GameRevealPayload(BaseModel):
    """Full reveal data broadcast ONLY once phase == 'reveal'."""

    winner: TitleItem
    won_by: Literal["match", "vote", "roulette", "veto_survivor"]
    final_vote_tallies: dict[str, list[str]] = Field(default_factory=dict)
    vetoed_title: TitleItem | None = None
    revealed_proposals: dict[str, str] = Field(default_factory=dict)  # title_id -> member_name
    insights: list[SocialInsight] = Field(default_factory=list)
    compatibility_pct: int | None = None
    compatibility_agreed: int = 0
    compatibility_compared: int = 0


class TelemetryEventRequest(BaseModel):
    """Cookieless, zero-PII product telemetry event for 30-day validation KPIs."""

    model_config = ConfigDict(extra="forbid")

    event: Literal["game_started", "game_completed", "share_triggered", "return_visit"]
    mode: GameMode | None = None
    device_mode: Literal["local", "live"] | None = None
    won_by: Literal["match", "vote", "roulette", "veto_survivor"] | None = None
    channel: (
        Literal[
            "card_shared",
            "card_downloaded",
            "copy_summary",
            "whatsapp_invite",
            "copy_invite",
        ]
        | None
    ) = None
    duration_seconds: int | None = Field(default=None, ge=0, le=3600)
    compatibility_pct: int | None = Field(default=None, ge=0, le=100)


class GameRoomPublicState(BaseModel):
    """Synchronized game room snapshot. Enforces strict vote/swipe/proposal secrecy until reveal."""

    code: str
    mode: GameMode
    phase: GamePhase
    region: RegionCode
    selected_platforms: list[PlatformId]
    media_type_filter: MediaTypeFilter
    group_mood: MoodId
    max_runtime_minutes: int | None = Field(default=None, ge=60, le=240)
    members: list[GameMemberPublic]
    deck: list[TitleItem] = Field(default_factory=list)
    deck_reasons: dict[str, str] = Field(default_factory=dict)
    rescue_used: bool = False
    match_title_ids: list[str] = Field(default_factory=list)
    finalists: list[TitleItem] = Field(default_factory=list)
    tied_title_ids: list[str] = Field(default_factory=list)
    reveal: GameRevealPayload | None = None
    version: int = 1
    updated_at: float


class GameWsTicketResponse(BaseModel):
    """Short-lived single-use ticket authorizing a WebSocket connection to a game room."""

    ticket: str
    expires_in_seconds: int = 30


class GameRoomSessionResponse(BaseModel):
    """Returned to the creating/joining player with their secret auth token."""

    room: GameRoomPublicState
    member_id: str
    member_token: str


class GameRoomMeResponse(BaseModel):
    """Caller-scoped snapshot for reconnect recovery (never exposes other members' secrets)."""

    model_config = ConfigDict(extra="forbid")

    room: GameRoomPublicState
    member_id: str
    swipes: dict[str, SwipeAction] = Field(default_factory=dict)
    proposal_title_id: str | None = None
    veto_target_id: str | None = None
    final_vote_id: str | None = None


# --- Cinematic Home Feed & Solo Experience Schemas ---


class HomeFeedRequest(BaseModel):
    """Request for the cinematic home screen (hero + curated & personalized rows)."""

    model_config = ConfigDict(extra="forbid")

    region: RegionCode = "MX"
    selected_platforms: list[PlatformId] = Field(
        default_factory=lambda: list(SUPPORTED_PLATFORMS.keys()),
        min_length=1,
        max_length=9,
    )
    mood: MoodId = "any"
    media_type_filter: MediaTypeFilter = "all"
    favorite_title_ids: list[str] = Field(default_factory=list, max_length=12)
    excluded_title_ids: list[str] = Field(default_factory=list, max_length=100)

    @field_validator("selected_platforms")
    @classmethod
    def _dedup_home_platforms(cls, values: list[PlatformId]) -> list[PlatformId]:
        return list(dict.fromkeys(values))

    @field_validator("favorite_title_ids", "excluded_title_ids")
    @classmethod
    def _validate_home_ids(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=False)


class HomeRow(BaseModel):
    """A horizontal poster carousel row on the home screen."""

    id: str
    title: str
    subtitle: str
    items: list[TitleItem]


class HomeFeedResponse(BaseModel):
    """Hero featured title + curated/personalized rows for the home screen."""

    hero: TitleItem | None
    heroes: list[TitleItem] = Field(default_factory=list)
    rows: list[HomeRow]
    dna_starter_picks: list[TitleItem] = Field(default_factory=list)
    region: RegionCode


class SoloPickRequest(BaseModel):
    """Request for an instant 1-tap solo recommendation ('Elige por mí')."""

    model_config = ConfigDict(extra="forbid")

    region: RegionCode = "MX"
    selected_platforms: list[PlatformId] = Field(
        default_factory=lambda: list(SUPPORTED_PLATFORMS.keys()),
        min_length=1,
        max_length=9,
    )
    mood: MoodId = "any"
    media_type_filter: MediaTypeFilter = "all"
    favorite_title_ids: list[str] = Field(default_factory=list, max_length=12)
    excluded_title_ids: list[str] = Field(default_factory=list, max_length=100)

    @field_validator("selected_platforms")
    @classmethod
    def _dedup_solo_platforms(cls, values: list[PlatformId]) -> list[PlatformId]:
        return list(dict.fromkeys(values))

    @field_validator("favorite_title_ids", "excluded_title_ids")
    @classmethod
    def _validate_solo_ids(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=False)


class SoloPickResponse(BaseModel):
    """Single instant recommendation for a solo viewer with a short reason."""

    item: TitleItem | None
    reason: str

