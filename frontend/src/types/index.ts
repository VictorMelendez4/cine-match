export type PlatformId = "netflix" | "prime" | "max" | "disney" | "apple_tv";
export type MediaType = "movie" | "tv";
export type MediaTypeFilter = "all" | "movie" | "tv";

export const PLATFORM_LABELS: Record<PlatformId, string> = {
  netflix: "Netflix",
  prime: "Prime Video",
  max: "Max",
  disney: "Disney+",
  apple_tv: "Apple TV",
};

export const PLATFORM_DOT_COLORS: Record<PlatformId, string> = {
  netflix: "bg-[#E50914]",
  prime: "bg-[#00A8E1]",
  max: "bg-[#3B82F6]",
  disney: "bg-[#40BCF4]",
  apple_tv: "bg-[#D4DCE4]",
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
}

export interface CatalogMetaResponse {
  genres: string[];
  platforms: Record<PlatformId, string>;
  mode: "demo" | "tmdb";
  total_demo_titles: number;
}
