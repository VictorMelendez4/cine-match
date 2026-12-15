from typing import Literal

from pydantic import BaseModel, Field

PlatformId = Literal["netflix", "prime", "max", "disney", "apple_tv"]
MediaType = Literal["movie", "tv"]
MediaTypeFilter = Literal["all", "movie", "tv"]

MX_PLATFORMS: dict[PlatformId, str] = {
    "netflix": "Netflix",
    "prime": "Amazon Prime Video",
    "max": "Max",
    "disney": "Disney+",
    "apple_tv": "Apple TV",
}


class TitleItem(BaseModel):
    """Represents a movie or TV series with Mexico streaming provider metadata."""

    id: str
    tmdb_id: int
    title: str
    original_title: str = ""
    media_type: MediaType
    year: int
    runtime_minutes: int = Field(ge=1)
    genres: list[str]
    overview: str
    keywords: list[str] = Field(default_factory=list)
    rating: float = Field(ge=0.0, le=10.0)
    poster_url: str = ""
    platforms_mx: list[PlatformId] = Field(default_factory=list)


class ParticipantProfile(BaseModel):
    """Preferences for one group member (2-3 loved titles, avoided genres, max runtime)."""

    name: str = Field(min_length=1, max_length=40)
    favorite_title_ids: list[str] = Field(min_length=2, max_length=3)
    avoided_genres: list[str] = Field(default_factory=list)
    max_runtime_minutes: int | None = Field(default=None, ge=15, le=360)


class RecommendRequest(BaseModel):
    """Group recommendation session payload for 2 to 5 participants."""

    participants: list[ParticipantProfile] = Field(min_length=2, max_length=5)
    selected_platforms: list[PlatformId] = Field(
        default_factory=lambda: ["netflix", "prime", "max", "disney", "apple_tv"],
        min_length=1,
    )
    media_type_filter: MediaTypeFilter = "all"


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


class SearchResponse(BaseModel):
    """Title search response."""

    results: list[TitleItem]
    mode: Literal["demo", "tmdb"]


class CatalogMetaResponse(BaseModel):
    """Available genres, platforms, and mode metadata."""

    genres: list[str]
    platforms: dict[PlatformId, str]
    mode: Literal["demo", "tmdb"]
    total_demo_titles: int
