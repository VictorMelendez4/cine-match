import type {
  CatalogMetaResponse,
  MediaTypeFilter,
  MoodId,
  PlatformId,
  RecommendResponse,
  RegionCode,
  RoomPublicState,
  RoomSessionResponse,
  TitleItem,
  VoteValue,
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
  region?: RegionCode;
  group_mood?: MoodId;
  excluded_title_ids?: string[];
}

async function extractErrorMessage(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => null);
  if (body && typeof body.detail === "string" && body.detail.trim().length > 0) {
    return body.detail;
  }
  if (res.status === 413) {
    return "La solicitud excede el tamaño máximo permitido.";
  }
  if (res.status === 429) {
    return "Demasiadas solicitudes. Intenta de nuevo en unos segundos.";
  }
  return fallback;
}

export async function fetchCatalogMeta(signal?: AbortSignal): Promise<CatalogMetaResponse> {
  const res = await fetch("/api/meta", { signal });
  if (!res.ok) {
    throw new Error(
      await extractErrorMessage(res, "No se pudo cargar la configuración del catálogo.")
    );
  }
  return res.json();
}

export async function searchTitles(
  query: string,
  mediaType: MediaTypeFilter = "all",
  limit = 30,
  signal?: AbortSignal,
  region: RegionCode = "MX"
): Promise<{ results: TitleItem[]; mode: "demo" | "tmdb" }> {
  const params = new URLSearchParams({
    q: query,
    media_type: mediaType,
    limit: String(limit),
    region,
  });
  const res = await fetch(`/api/search?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, "Error al buscar títulos."));
  }
  return res.json();
}

export async function fetchRecommendations(
  payload: RecommendPayload,
  signal?: AbortSignal
): Promise<RecommendResponse> {
  const res = await fetch("/api/recommend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) {
    throw new Error(
      await extractErrorMessage(res, "No se pudieron calcular las recomendaciones.")
    );
  }
  return res.json();
}

export async function createRoom(payload: {
  host_name: string;
  region: RegionCode;
  selected_platforms: PlatformId[];
  media_type_filter: MediaTypeFilter;
  group_mood: MoodId;
}): Promise<RoomSessionResponse> {
  const res = await fetch("/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, "No se pudo crear la sala."));
  }
  return res.json();
}

export async function fetchRoom(code: string, signal?: AbortSignal): Promise<RoomPublicState> {
  const cleanCode = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/rooms/${cleanCode}`, { signal });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, "La sala no existe o ya expiró."));
  }
  return res.json();
}

export async function joinRoom(code: string, name: string): Promise<RoomSessionResponse> {
  const cleanCode = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/rooms/${cleanCode}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, "No se pudo entrar a la sala."));
  }
  return res.json();
}

export async function updateRoomProfile(
  code: string,
  token: string,
  payload: {
    name: string;
    favorite_title_ids: string[];
    avoided_genres: string[];
    max_runtime_minutes: number | null;
    ready: boolean;
  }
): Promise<RoomPublicState> {
  const cleanCode = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/rooms/${cleanCode}/profile`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Room-Token": token,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, "No se pudo guardar tu perfil en la sala."));
  }
  return res.json();
}

export async function updateRoomSettings(
  code: string,
  token: string,
  payload: {
    region: RegionCode;
    selected_platforms: PlatformId[];
    media_type_filter: MediaTypeFilter;
    group_mood: MoodId;
  }
): Promise<RoomPublicState> {
  const cleanCode = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/rooms/${cleanCode}/settings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Room-Token": token,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, "No se pudo actualizar la configuración."));
  }
  return res.json();
}

export async function recommendRoom(code: string, token: string): Promise<RoomPublicState> {
  const cleanCode = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/rooms/${cleanCode}/recommend`, {
    method: "POST",
    headers: { "X-Room-Token": token },
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, "No se pudo calcular el Top 5 de la sala."));
  }
  return res.json();
}

export async function dismissRoomTitle(
  code: string,
  token: string,
  titleId: string
): Promise<RoomPublicState> {
  const cleanCode = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/rooms/${cleanCode}/dismiss`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Room-Token": token,
    },
    body: JSON.stringify({ title_id: titleId }),
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, "No se pudo reemplazar el título."));
  }
  return res.json();
}

export async function voteRoomTitle(
  code: string,
  token: string,
  titleId: string,
  vote: VoteValue
): Promise<RoomPublicState> {
  const cleanCode = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/rooms/${cleanCode}/vote`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Room-Token": token,
    },
    body: JSON.stringify({ title_id: titleId, vote }),
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, "No se pudo registrar tu voto."));
  }
  return res.json();
}

export async function spinRoomRoulette(code: string, token: string): Promise<RoomPublicState> {
  const cleanCode = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/rooms/${cleanCode}/roulette`, {
    method: "POST",
    headers: { "X-Room-Token": token },
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, "No se pudo girar la ruleta."));
  }
  return res.json();
}

export async function leaveRoom(code: string, token: string): Promise<void> {
  const cleanCode = encodeURIComponent(code.trim().toUpperCase());
  await fetch(`/api/rooms/${cleanCode}/leave`, {
    method: "POST",
    headers: { "X-Room-Token": token },
  }).catch(() => {});
}
