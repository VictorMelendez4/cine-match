import type { MediaTypeFilter, MoodId, PlatformId, RegionCode, TitleItem } from "../types";

export interface HomeRow {
  id: string;
  title: string;
  subtitle: string;
  items: TitleItem[];
}

export interface HomeFeedResponse {
  hero: TitleItem | null;
  heroes?: TitleItem[];
  rows: HomeRow[];
  dna_starter_picks?: TitleItem[];
  region: RegionCode;
}

export interface SoloPickResponse {
  item: TitleItem | null;
  reason: string;
}

export async function fetchHomeFeed(
  payload: {
    region: RegionCode;
    selected_platforms: PlatformId[];
    mood?: MoodId;
    media_type_filter?: MediaTypeFilter;
    favorite_title_ids: string[];
    excluded_title_ids: string[];
  },
  signal?: AbortSignal
): Promise<HomeFeedResponse> {
  const res = await fetch("/api/game/home", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) {
    throw new Error("No se pudo cargar la portada.");
  }
  return res.json();
}

export async function fetchSoloPick(payload: {
  region: RegionCode;
  selected_platforms: PlatformId[];
  mood?: MoodId;
  media_type_filter?: MediaTypeFilter;
  favorite_title_ids: string[];
  excluded_title_ids: string[];
}): Promise<SoloPickResponse> {
  const res = await fetch("/api/game/solo-pick", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error("No se pudo elegir una recomendación.");
  }
  return res.json();
}
