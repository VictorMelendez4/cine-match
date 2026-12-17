export const ALLOWED_POSTER_HOSTS: ReadonlySet<string> = new Set([
  "image.tmdb.org",
  "static.tvmaze.com",
  "m.media-amazon.com",
]);

export function isSafePosterUrl(url: string): boolean {
  if (!url || typeof url !== "string") {
    return false;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") {
      return false;
    }
    if (parsed.username !== "" || parsed.password !== "" || parsed.port !== "") {
      return false;
    }
    return ALLOWED_POSTER_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}
