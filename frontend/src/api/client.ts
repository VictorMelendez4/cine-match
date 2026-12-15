import type {
  CatalogMetaResponse,
  MediaTypeFilter,
  PlatformId,
  RecommendResponse,
  TitleItem,
} from "../types";

export interface RecommendPayload {
  participants: {
    name: string;
    favorite_title_ids: string[];
    avoided_genres: string[];
    max_runtime_minutes: number | null;
  }[];
  selected_platforms: PlatformId[];
  media_type_filter: MediaTypeFilter;
}

export async function fetchCatalogMeta(): Promise<CatalogMetaResponse> {
  const res = await fetch("/api/meta");
  if (!res.ok) {
    throw new Error("No se pudo cargar la configuración del catálogo.");
  }
  return res.json();
}

export async function searchTitles(
  query: string,
  mediaType: MediaTypeFilter = "all",
  limit = 24
): Promise<{ results: TitleItem[]; mode: "demo" | "tmdb" }> {
  const params = new URLSearchParams({
    q: query,
    media_type: mediaType,
    limit: String(limit),
  });
  const res = await fetch(`/api/search?${params.toString()}`);
  if (!res.ok) {
    throw new Error("Error al buscar títulos.");
  }
  return res.json();
}

export async function fetchRecommendations(
  payload: RecommendPayload
): Promise<RecommendResponse> {
  const res = await fetch("/api/recommend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || "No se pudieron calcular las recomendaciones.");
  }
  return res.json();
}
