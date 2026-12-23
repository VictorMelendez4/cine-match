import type { MediaTypeFilter, RegionCode, TitleItem } from "../types";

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

export async function searchTitles(
  query: string,
  mediaType: MediaTypeFilter = "all",
  limit = 30,
  signal?: AbortSignal,
  region: RegionCode = "MX",
  offset = 0
): Promise<{ results: TitleItem[]; mode: "demo" | "tmdb"; total?: number; has_more?: boolean }> {
  const params = new URLSearchParams({
    q: query,
    media_type: mediaType,
    limit: String(limit),
    region,
  });
  if (offset > 0) {
    params.set("offset", String(offset));
  }
  const res = await fetch(`/api/search?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, "Error al buscar títulos."));
  }
  return res.json();
}
