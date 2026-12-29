import type { MediaTypeFilter, MoodId, PlatformId, RegionCode, TitleItem } from "./index";

export type GameMode = "solo" | "couple" | "friends" | "family";
export type SwipeAction = "yes" | "no" | "seen" | "super_yes";
export type GamePhase =
  | "lobby"
  | "swiping"
  | "match"
  | "rescue"
  | "veto"
  | "final_vote"
  | "roulette"
  | "reveal";

export const GAME_MODE_META: Record<
  GameMode,
  {
    label: string;
    subtitle: string;
    duration: string;
    deckSize: number;
    badge?: string;
    perk: string;
  }
> = {
  solo: {
    label: "Solo",
    subtitle: "1 persona · mazo rápido para ti",
    duration: "~45 s",
    deckSize: 8,
    perk: "1 Súper Sí + rescate adaptativo",
  },
  couple: {
    label: "Pareja",
    subtitle: "2 personas · afinado a sus gustos",
    duration: "~60 s",
    deckSize: 8,
    badge: "Recomendado",
    perk: "1 Súper Sí por persona + rescate adaptativo",
  },
  friends: {
    label: "Amigos",
    subtitle: "3 a 5 personas · estrategia y risas",
    duration: "2–3 min",
    deckSize: 12,
    perk: "1 veto secreto antes de la final",
  },
  family: {
    label: "Familia",
    subtitle: "Simple, inclusivo y seguro",
    duration: "~90 s",
    deckSize: 10,
    perk: "Sin terror, crimen ni thrillers fuertes",
  },
};

export interface SocialInsight {
  kind: string;
  headline: string;
  detail: string;
}

export interface GameMemberPublic {
  id: string;
  name: string;
  is_host: boolean;
  has_favorites: boolean;
  has_proposed: boolean;
  swiped_count: number;
  used_super_yes: boolean;
  has_vetoed: boolean;
  has_voted: boolean;
}

export interface GameRevealPayload {
  winner: TitleItem;
  won_by: "match" | "vote" | "roulette" | "veto_survivor";
  final_vote_tallies: Record<string, string[]>;
  vetoed_title: TitleItem | null;
  revealed_proposals: Record<string, string>;
  insights: SocialInsight[];
  compatibility_pct?: number | null;
  compatibility_agreed?: number;
  compatibility_compared?: number;
}

export interface GameDeckRequest {
  mode: GameMode;
  region: RegionCode;
  selected_platforms: PlatformId[];
  media_type_filter: MediaTypeFilter;
  group_mood: MoodId;
  member_favorite_ids: string[][];
  proposal_title_ids: string[];
  pinned_title_ids?: string[];
  seed_title_id?: string | null;
  excluded_title_ids: string[];
  max_runtime_minutes?: number | null;
}

export interface GameDeckResponse {
  deck: TitleItem[];
  mode: GameMode;
  catalog_mode: "demo" | "tmdb";
  deck_reasons?: Record<string, string>;
}

export interface MemberSwipePayload {
  name: string;
  favorite_title_ids: string[];
  proposal_title_id: string | null;
  swipes: Record<string, SwipeAction>;
}

export interface GameRescueRequest {
  mode: GameMode;
  region: RegionCode;
  selected_platforms: PlatformId[];
  media_type_filter: MediaTypeFilter;
  group_mood: MoodId;
  members: MemberSwipePayload[];
  shown_title_ids: string[];
  excluded_title_ids: string[];
  max_runtime_minutes?: number | null;
}

export interface GameFinalizeRequest {
  mode: GameMode;
  region: RegionCode;
  selected_platforms: PlatformId[];
  media_type_filter: MediaTypeFilter;
  group_mood: MoodId;
  members: MemberSwipePayload[];
  deck_title_ids: string[];
  excluded_title_ids: string[];
  max_runtime_minutes?: number | null;
}

export interface GameFinalizeResponse {
  finalists: TitleItem[];
  match_title_ids: string[];
  insights: SocialInsight[];
  deck_reasons?: Record<string, string>;
  compatibility_pct?: number | null;
  compatibility_agreed?: number;
  compatibility_compared?: number;
}

export interface GameRoomCreateRequest {
  host_name: string;
  mode: GameMode;
  region: RegionCode;
  selected_platforms: PlatformId[];
  media_type_filter: MediaTypeFilter;
  group_mood: MoodId;
  favorite_title_ids: string[];
  pinned_title_ids?: string[];
  seed_title_id?: string | null;
  excluded_title_ids: string[];
  max_runtime_minutes?: number | null;
}

export interface GameRoomSettingsRequest {
  mode: GameMode;
  region: RegionCode;
  selected_platforms: PlatformId[];
  media_type_filter: MediaTypeFilter;
  group_mood: MoodId;
  max_runtime_minutes?: number | null;
}

export interface GameRoomPublicState {
  code: string;
  mode: GameMode;
  phase: GamePhase;
  region: RegionCode;
  selected_platforms: PlatformId[];
  media_type_filter: MediaTypeFilter;
  group_mood: MoodId;
  max_runtime_minutes?: number | null;
  members: GameMemberPublic[];
  deck: TitleItem[];
  deck_reasons?: Record<string, string>;
  rescue_used: boolean;
  match_title_ids: string[];
  finalists: TitleItem[];
  tied_title_ids: string[];
  reveal: GameRevealPayload | null;
  version?: number;
  updated_at: number;
}

export interface GameRoomSessionResponse {
  room: GameRoomPublicState;
  member_id: string;
  member_token: string;
}

export interface GameRoomMeResponse {
  room: GameRoomPublicState;
  member_id: string;
  swipes: Record<string, SwipeAction>;
  proposal_title_id: string | null;
  veto_target_id: string | null;
  final_vote_id: string | null;
}

export interface NightHistoryEntry {
  id: string;
  dateIso: string;
  mode: GameMode;
  winnerId: string;
  winnerTitle: string;
  players: string[];
}
