export type PlatformId =
  | "netflix"
  | "prime"
  | "max"
  | "disney"
  | "apple_tv"
  | "vix"
  | "paramount"
  | "crunchyroll"
  | "mubi";
export type RegionCode = "MX" | "CO" | "AR" | "CL" | "PE" | "ES" | "US";
export type MoodId = "any" | "light" | "tense" | "thoughtful" | "epic" | "nostalgic";
export type MediaType = "movie" | "tv";
export type MediaTypeFilter = "all" | "movie" | "tv";
export type VoteValue = "up" | "down" | "none";

export const ALL_PLATFORMS: PlatformId[] = [
  "netflix",
  "prime",
  "max",
  "disney",
  "apple_tv",
  "vix",
  "paramount",
  "crunchyroll",
  "mubi",
];

export const REGION_PLATFORMS: Record<RegionCode, PlatformId[]> = {
  MX: ALL_PLATFORMS,
  CO: ALL_PLATFORMS,
  AR: ALL_PLATFORMS,
  CL: ALL_PLATFORMS,
  PE: ALL_PLATFORMS,
  ES: ALL_PLATFORMS.filter((p) => p !== "vix"),
  US: ALL_PLATFORMS,
};

export function getPlatformsForRegion(region: RegionCode): PlatformId[] {
  return REGION_PLATFORMS[region] ?? ALL_PLATFORMS;
}

export const ALL_REGIONS: RegionCode[] = ["MX", "CO", "AR", "CL", "PE", "ES", "US"];
export const ALL_MOODS: MoodId[] = ["any", "light", "tense", "thoughtful", "epic", "nostalgic"];

export const PLATFORM_LABELS: Record<PlatformId, string> = {
  netflix: "Netflix",
  prime: "Prime Video",
  max: "Max",
  disney: "Disney+",
  apple_tv: "Apple TV",
  vix: "ViX",
  paramount: "Paramount+",
  crunchyroll: "Crunchyroll",
  mubi: "MUBI",
};

export const REGION_LABELS: Record<RegionCode, string> = {
  MX: "México",
  CO: "Colombia",
  AR: "Argentina",
  CL: "Chile",
  PE: "Perú",
  ES: "España",
  US: "EE. UU.",
};

export const MOOD_LABELS: Record<MoodId, string> = {
  any: "Cualquier vibra",
  light: "Ligera",
  tense: "Tensa",
  thoughtful: "Para pensar",
  epic: "Épica",
  nostalgic: "Clásico / Nostalgia",
};

export interface TitleItem {
  id: string;
  tmdb_id: number;
  title: string;
  original_title: string;
  media_type: MediaType;
  year: number;
  runtime_minutes: number;
  genres: string[];
  overview: string;
  keywords: string[];
  director?: string;
  cast?: string[];
  mood_tags?: string[];
  original_language?: string;
  rating: number;
  poster_url: string;
  platforms_mx: PlatformId[];
}

export interface ParticipantDraft {
  id: string;
  name: string;
  favorites: TitleItem[];
  avoidedGenres: string[];
  maxRuntimeMinutes: number | null;
}

export interface PersonExplanation {
  participant_name: string;
  match_score: number;
  closest_favorite_title: string;
  shared_genres: string[];
  reason: string;
}

export interface RecommendedTitle {
  item: TitleItem;
  group_score: number;
  min_person_score: number;
  explanations: PersonExplanation[];
}

export interface RecommendResponse {
  recommendations: RecommendedTitle[];
  mode: "demo" | "tmdb";
  effective_max_runtime: number | null;
  total_candidates_evaluated: number;
  region?: RegionCode;
  group_mood?: MoodId;
  has_more_candidates?: boolean;
}

export interface CatalogMetaResponse {
  genres: string[];
  platforms: Record<PlatformId, string>;
  regions?: Record<RegionCode, string>;
  moods?: Record<MoodId, string>;
  default_region?: RegionCode;
  mode: "demo" | "tmdb";
  total_demo_titles: number;
}

export interface RoomMemberPublic {
  id: string;
  name: string;
  is_host: boolean;
  favorite_titles: TitleItem[];
  avoided_genres: string[];
  max_runtime_minutes: number | null;
  ready: boolean;
}

export interface RoomVoteTally {
  up: number;
  down: number;
  voters_up: string[];
  voters_down: string[];
}

export interface RoomPublicState {
  code: string;
  region: RegionCode;
  selected_platforms: PlatformId[];
  media_type_filter: MediaTypeFilter;
  group_mood: MoodId;
  members: RoomMemberPublic[];
  dismissed_title_ids: string[];
  results: RecommendResponse | null;
  votes: Record<string, RoomVoteTally>;
  roulette_winner_id: string | null;
  updated_at: number;
}

export interface RoomSessionResponse {
  room: RoomPublicState;
  member_id: string;
  member_token: string;
}
