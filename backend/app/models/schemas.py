import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.services.url_safety import is_safe_poster_url

PlatformId = Literal[
    "netflix",
    "prime",
    "max",
    "disney",
    "apple_tv",
    "vix",
    "paramount",
    "crunchyroll",
    "mubi",
]
RegionCode = Literal["MX", "CO", "AR", "CL", "PE", "ES", "US"]
MoodId = Literal["any", "light", "tense", "thoughtful", "epic", "nostalgic"]
MediaType = Literal["movie", "tv"]
MediaTypeFilter = Literal["all", "movie", "tv"]
VoteValue = Literal["up", "down", "none"]

TITLE_ID_PATTERN = r"^(movie|tv):[1-9][0-9]{0,9}$"
TITLE_ID_RE = re.compile(TITLE_ID_PATTERN)
ROOM_CODE_PATTERN = r"^[A-Z2-9]{6}$"
ROOM_CODE_RE = re.compile(ROOM_CODE_PATTERN)
_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]")

SUPPORTED_PLATFORMS: dict[PlatformId, str] = {
    "netflix": "Netflix",
    "prime": "Amazon Prime Video",
    "max": "Max",
    "disney": "Disney+",
    "apple_tv": "Apple TV",
    "vix": "ViX",
    "paramount": "Paramount+",
    "crunchyroll": "Crunchyroll",
    "mubi": "MUBI",
}
MX_PLATFORMS = SUPPORTED_PLATFORMS

SUPPORTED_REGIONS: dict[RegionCode, str] = {
    "MX": "México",
    "CO": "Colombia",
    "AR": "Argentina",
    "CL": "Chile",
    "PE": "Perú",
    "ES": "España",
    "US": "Estados Unidos",
}

_ALL_LATAM_US_PLATFORMS: tuple[PlatformId, ...] = tuple(SUPPORTED_PLATFORMS.keys())

REGION_PLATFORMS: dict[RegionCode, tuple[PlatformId, ...]] = {
    "MX": _ALL_LATAM_US_PLATFORMS,
    "CO": _ALL_LATAM_US_PLATFORMS,
    "AR": _ALL_LATAM_US_PLATFORMS,
    "CL": _ALL_LATAM_US_PLATFORMS,
    "PE": _ALL_LATAM_US_PLATFORMS,
    "ES": tuple(p for p in _ALL_LATAM_US_PLATFORMS if p != "vix"),
    "US": _ALL_LATAM_US_PLATFORMS,
}

SUPPORTED_MOODS: dict[MoodId, str] = {
    "any": "Cualquier vibra",
    "light": "Ligera y divertida",
    "tense": "Tensa y al filo",
    "thoughtful": "Para pensar",
    "epic": "Épica y visual",
    "nostalgic": "Clásico o nostálgica",
}


def clean_no_control_chars(value: str) -> str:
    """Reject ASCII control characters and strip surrounding whitespace."""
    if _CONTROL_CHAR_RE.search(value):
        raise ValueError("El texto contiene caracteres de control no permitidos.")
    return value.strip()


def _validate_title_id_list(values: list[str], *, reject_duplicates: bool = True) -> list[str]:
    cleaned_ids: list[str] = []
    for raw_id in values:
        if _CONTROL_CHAR_RE.search(raw_id) or not TITLE_ID_RE.fullmatch(raw_id):
            raise ValueError("Cada ID de título debe tener el formato 'movie:<id>' o 'tv:<id>'.")
        cleaned_ids.append(raw_id)
    if reject_duplicates:
        if len(set(cleaned_ids)) != len(cleaned_ids):
            raise ValueError("No se permiten títulos duplicados.")
        return cleaned_ids
    return list(dict.fromkeys(cleaned_ids))


def _validate_genre_list(values: list[str]) -> list[str]:
    deduped: list[str] = []
    seen: set[str] = set()
    for raw_genre in values:
        cleaned = clean_no_control_chars(raw_genre)
        if not cleaned or len(cleaned) > 40:
            raise ValueError("Cada género a evitar debe tener entre 1 y 40 caracteres.")
        if cleaned not in seen:
            seen.add(cleaned)
            deduped.append(cleaned)
    return deduped


def _validate_participant_name(value: str) -> str:
    cleaned = clean_no_control_chars(value)
    if not cleaned or len(cleaned) > 40:
        raise ValueError("El nombre debe tener entre 1 y 40 caracteres.")
    return cleaned


class TitleItem(BaseModel):
    """Represents a movie or TV series with streaming provider and taste metadata."""

    model_config = ConfigDict(extra="forbid")

    id: str
    tmdb_id: int = Field(ge=1, le=9_999_999_999)
    title: str
    original_title: str = ""
    media_type: MediaType
    year: int = Field(ge=1888, le=2100)
    runtime_minutes: int = Field(ge=1)
    genres: list[str]
    overview: str
    keywords: list[str] = Field(default_factory=list)
    director: str = ""
    cast: list[str] = Field(default_factory=list)
    mood_tags: list[str] = Field(default_factory=list)
    original_language: str = ""
    rating: float = Field(ge=0.0, le=10.0)
    poster_url: str = ""
    platforms_mx: list[PlatformId] = Field(default_factory=list)

    @field_validator("id")
    @classmethod
    def _validate_id(cls, value: str) -> str:
        if not TITLE_ID_RE.fullmatch(value):
            raise ValueError("Formato de ID de título inválido.")
        return value

    @field_validator("poster_url")
    @classmethod
    def _validate_poster_url(cls, value: str) -> str:
        if not is_safe_poster_url(value):
            raise ValueError("URL de póster no permitida.")
        return value


class ParticipantProfile(BaseModel):
    """Preferences for one group member (2-3 loved titles, avoided genres, max runtime)."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(max_length=120)
    favorite_title_ids: list[str] = Field(min_length=2, max_length=3)
    avoided_genres: list[str] = Field(default_factory=list, max_length=20)
    max_runtime_minutes: int | None = Field(default=None, ge=15, le=360)

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str) -> str:
        return _validate_participant_name(value)

    @field_validator("favorite_title_ids")
    @classmethod
    def _validate_favorite_title_ids(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=True)

    @field_validator("avoided_genres")
    @classmethod
    def _validate_avoided_genres(cls, values: list[str]) -> list[str]:
        return _validate_genre_list(values)


class RecommendRequest(BaseModel):
    """Group recommendation session payload for 2 to 5 participants."""

    model_config = ConfigDict(extra="forbid")

    participants: list[ParticipantProfile] = Field(min_length=2, max_length=5)
    selected_platforms: list[PlatformId] = Field(
        default_factory=lambda: list(SUPPORTED_PLATFORMS.keys()),
        min_length=1,
        max_length=9,
    )
    media_type_filter: MediaTypeFilter = "all"
    region: RegionCode = "MX"
    group_mood: MoodId = "any"
    excluded_title_ids: list[str] = Field(default_factory=list, max_length=30)

    @field_validator("selected_platforms")
    @classmethod
    def _deduplicate_platforms(cls, values: list[PlatformId]) -> list[PlatformId]:
        return list(dict.fromkeys(values))

    @field_validator("excluded_title_ids")
    @classmethod
    def _validate_excluded_ids(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=False)


class PersonExplanation(BaseModel):
    """Personalized match score and human-readable reason for one participant."""

    participant_name: str
    match_score: float = Field(ge=0.0, le=100.0)
    closest_favorite_title: str
    shared_genres: list[str]
    reason: str


class RecommendedTitle(BaseModel):
    """A single recommended title in the Top 5 with group & per-person scores."""

    item: TitleItem
    group_score: float = Field(ge=0.0, le=100.0)
    min_person_score: float = Field(ge=0.0, le=100.0)
    explanations: list[PersonExplanation]


class RecommendResponse(BaseModel):
    """Top 5 group recommendations and session metadata."""

    recommendations: list[RecommendedTitle]
    mode: Literal["demo", "tmdb"]
    effective_max_runtime: int | None
    total_candidates_evaluated: int
    region: RegionCode = "MX"
    group_mood: MoodId = "any"
    has_more_candidates: bool = False


class SearchResponse(BaseModel):
    """Title search response."""

    results: list[TitleItem]
    mode: Literal["demo", "tmdb"]


class CatalogMetaResponse(BaseModel):
    """Available genres, platforms, regions, moods, and mode metadata."""

    genres: list[str]
    platforms: dict[PlatformId, str]
    regions: dict[RegionCode, str]
    moods: dict[MoodId, str]
    default_region: RegionCode = "MX"
    mode: Literal["demo", "tmdb"]
    total_demo_titles: int


class RoomCreateRequest(BaseModel):
    """Create a new ephemeral multi-device group room."""

    model_config = ConfigDict(extra="forbid")

    host_name: str = Field(max_length=120)
    region: RegionCode = "MX"
    selected_platforms: list[PlatformId] = Field(
        default_factory=lambda: list(SUPPORTED_PLATFORMS.keys()),
        min_length=1,
        max_length=9,
    )
    media_type_filter: MediaTypeFilter = "all"
    group_mood: MoodId = "any"

    @field_validator("host_name")
    @classmethod
    def _validate_host_name(cls, value: str) -> str:
        return _validate_participant_name(value)

    @field_validator("selected_platforms")
    @classmethod
    def _deduplicate_platforms(cls, values: list[PlatformId]) -> list[PlatformId]:
        return list(dict.fromkeys(values))


class RoomJoinRequest(BaseModel):
    """Join an existing ephemeral room from another device."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(max_length=120)

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str) -> str:
        return _validate_participant_name(value)


class RoomProfileUpdateRequest(BaseModel):
    """Update the caller's own participant picks and filters inside a room."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(max_length=120)
    favorite_title_ids: list[str] = Field(default_factory=list, max_length=3)
    avoided_genres: list[str] = Field(default_factory=list, max_length=20)
    max_runtime_minutes: int | None = Field(default=None, ge=15, le=360)
    ready: bool = False

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str) -> str:
        return _validate_participant_name(value)

    @field_validator("favorite_title_ids")
    @classmethod
    def _validate_favorites(cls, values: list[str]) -> list[str]:
        return _validate_title_id_list(values, reject_duplicates=True)

    @field_validator("avoided_genres")
    @classmethod
    def _validate_avoided(cls, values: list[str]) -> list[str]:
        return _validate_genre_list(values)


class RoomSettingsUpdateRequest(BaseModel):
    """Update shared room settings (region, platforms, media type, group mood)."""

    model_config = ConfigDict(extra="forbid")

    region: RegionCode = "MX"
    selected_platforms: list[PlatformId] = Field(min_length=1, max_length=9)
    media_type_filter: MediaTypeFilter = "all"
    group_mood: MoodId = "any"

    @field_validator("selected_platforms")
    @classmethod
    def _deduplicate_platforms(cls, values: list[PlatformId]) -> list[PlatformId]:
        return list(dict.fromkeys(values))


class RoomVoteRequest(BaseModel):
    """Cast or clear a vote on a recommended title in a room."""

    model_config = ConfigDict(extra="forbid")

    title_id: str
    vote: VoteValue

    @field_validator("title_id")
    @classmethod
    def _validate_title_id(cls, value: str) -> str:
        if not TITLE_ID_RE.fullmatch(value):
            raise ValueError("Formato de ID de título inválido.")
        return value


class RoomDismissRequest(BaseModel):
    """Dismiss a recommended title ('Ya la vimos') and trigger replacement."""

    model_config = ConfigDict(extra="forbid")

    title_id: str

    @field_validator("title_id")
    @classmethod
    def _validate_title_id(cls, value: str) -> str:
        if not TITLE_ID_RE.fullmatch(value):
            raise ValueError("Formato de ID de título inválido.")
        return value


class RoomMemberPublic(BaseModel):
    """Public member view inside a room (never exposes member token)."""

    id: str
    name: str
    is_host: bool
    favorite_titles: list[TitleItem]
    avoided_genres: list[str]
    max_runtime_minutes: int | None
    ready: bool


class RoomVoteTally(BaseModel):
    """Aggregated upvotes/downvotes for a single title inside a room."""

    up: int = 0
    down: int = 0
    voters_up: list[str] = Field(default_factory=list)
    voters_down: list[str] = Field(default_factory=list)


class RoomPublicState(BaseModel):
    """Synchronized room snapshot broadcast to connected devices."""

    code: str
    region: RegionCode
    selected_platforms: list[PlatformId]
    media_type_filter: MediaTypeFilter
    group_mood: MoodId
    members: list[RoomMemberPublic]
    dismissed_title_ids: list[str]
    results: RecommendResponse | None
    votes: dict[str, RoomVoteTally]
    roulette_winner_id: str | None
    updated_at: float


class RoomSessionResponse(BaseModel):
    """Response returned only to the joining/creating member, carrying their secret token."""

    room: RoomPublicState
    member_id: str
    member_token: str
