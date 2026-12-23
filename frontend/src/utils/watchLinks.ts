import type { PlatformId } from "../types";

export function getTrailerSearchUrl(title: string, year?: number): string {
  const query = year ? `${title} ${year} trailer` : `${title} trailer`;
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}

export function getPlatformSearchUrl(platform: PlatformId, title: string): string {
  const q = encodeURIComponent(title);
  switch (platform) {
    case "netflix":
      return `https://www.netflix.com/search?q=${q}`;
    case "prime":
      return `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${q}`;
    case "max":
      return `https://play.max.com/search?q=${q}`;
    case "disney":
      return `https://www.disneyplus.com/search?q=${q}`;
    case "apple_tv":
      return `https://tv.apple.com/search?term=${q}`;
    case "vix":
      return `https://vix.com/es-es/search?q=${q}`;
    case "paramount":
      return `https://www.paramountplus.com/search/?q=${q}`;
    case "crunchyroll":
      return `https://www.crunchyroll.com/search?q=${q}`;
    case "mubi":
      return `https://mubi.com/en/search?query=${q}`;
  }
}
