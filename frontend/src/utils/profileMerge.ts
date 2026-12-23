import { ALL_REGIONS, getPlatformsForRegion, type PlatformId, type RegionCode, type TitleItem } from "../types";
import type { NightHistoryEntry } from "../types/game";

export interface CloudProfileSnapshot {
  display_name: string;
  region: RegionCode;
  selected_platforms: PlatformId[];
  favorites: TitleItem[];
  watchlist: TitleItem[];
  watched_ids: string[];
  night_history: NightHistoryEntry[];
  total_nights: number;
}

function dedupeById<T extends { id: string }>(primary: T[], secondary: T[], limit: number): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const item of [...primary, ...secondary]) {
    if (!item || typeof item.id !== "string" || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
    if (merged.length >= limit) break;
  }
  return merged;
}

function mergeHistory(
  local: NightHistoryEntry[],
  cloud: NightHistoryEntry[],
  limit = 30
): NightHistoryEntry[] {
  const byWinner = new Map<string, NightHistoryEntry>();
  for (const entry of [...local, ...cloud]) {
    if (!entry || typeof entry.winnerId !== "string" || !entry.winnerId) continue;
    const prev = byWinner.get(entry.winnerId);
    if (!prev || entry.dateIso > prev.dateIso) {
      byWinner.set(entry.winnerId, entry);
    }
  }
  return Array.from(byWinner.values())
    .sort((a, b) => (b.dateIso > a.dateIso ? 1 : b.dateIso < a.dateIso ? -1 : 0))
    .slice(0, limit);
}

export function mergeLocalAndCloudProfile(
  local: CloudProfileSnapshot,
  cloud: Partial<CloudProfileSnapshot> | null
): CloudProfileSnapshot {
  if (!cloud) {
    return {
      ...local,
      favorites: dedupeById(local.favorites, [], 12),
      watchlist: dedupeById(local.watchlist, [], 50),
      watched_ids: Array.from(new Set(local.watched_ids.filter(Boolean))).slice(-100),
      night_history: mergeHistory(local.night_history, [], 30),
      total_nights: Math.max(local.total_nights, local.night_history.length),
    };
  }

  const cloudRegion =
    cloud.region && (ALL_REGIONS as string[]).includes(cloud.region) ? cloud.region : null;
  const region: RegionCode =
    local.region && (ALL_REGIONS as string[]).includes(local.region)
      ? local.region
      : (cloudRegion ?? "MX");

  const allowedPlats = new Set(getPlatformsForRegion(region));
  const localPlats = local.selected_platforms.filter((p) => allowedPlats.has(p));
  const cloudPlats = (cloud.selected_platforms ?? []).filter((p) => allowedPlats.has(p));
  const selected_platforms = Array.from(
    new Set(localPlats.length > 0 ? localPlats : cloudPlats)
  );

  const favorites = dedupeById(
    local.favorites,
    Array.isArray(cloud.favorites) ? cloud.favorites : [],
    12
  );
  const watchlist = dedupeById(
    local.watchlist,
    Array.isArray(cloud.watchlist) ? cloud.watchlist : [],
    50
  );
  const watchedCombined = [
    ...(Array.isArray(cloud.watched_ids) ? cloud.watched_ids : []),
    ...local.watched_ids,
  ].filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 64);
  const watched_ids = Array.from(new Set(watchedCombined)).slice(-100);

  const night_history = mergeHistory(
    local.night_history,
    Array.isArray(cloud.night_history) ? cloud.night_history : [],
    30
  );
  const total_nights = Math.max(
    local.total_nights,
    typeof cloud.total_nights === "number" && Number.isFinite(cloud.total_nights)
      ? Math.max(0, Math.floor(cloud.total_nights))
      : 0,
    night_history.length
  );

  const display_name = (local.display_name.trim() || (cloud.display_name ?? "").trim()).slice(
    0,
    40
  );

  return {
    display_name,
    region,
    selected_platforms,
    favorites,
    watchlist,
    watched_ids,
    night_history,
    total_nights,
  };
}
