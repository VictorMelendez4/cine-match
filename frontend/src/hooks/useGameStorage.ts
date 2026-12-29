import { useCallback, useEffect, useState } from "react";
import type { TitleItem } from "../types";
import type { GameMode, NightHistoryEntry } from "../types/game";

const KEY_MY_FAVS = "sala.myFavorites.v1";
const LEGACY_KEY_MY_FAVS = "tanda_my_favorites_v1";
const KEY_WATCHED = "sala.watchedIds.v1";
const LEGACY_KEY_WATCHED = "tanda_watched_ids_v1";
const KEY_WATCHLIST = "sala.watchlist.v1";
const LEGACY_KEY_WATCHLIST = "tanda_watchlist_v1";
const KEY_HISTORY = "sala.nightHistory.v1";
const LEGACY_KEY_HISTORY = "tanda_night_history_v1";
const KEY_MY_NAME = "sala.myName.v1";
const LEGACY_KEY_MY_NAME = "tanda_my_name_v1";
const KEY_TOTAL_NIGHTS = "sala.totalNights.v1";
const LEGACY_KEY_TOTAL_NIGHTS = "tanda_total_nights_v1";

export function readStorageWithMigration(newKey: string, legacyKey: string): string | null {
  try {
    const current = window.localStorage.getItem(newKey);
    if (current !== null) return current;
    const legacy = window.localStorage.getItem(legacyKey);
    if (legacy !== null) {
      window.localStorage.setItem(newKey, legacy);
      window.localStorage.removeItem(legacyKey);
      return legacy;
    }
    return null;
  } catch {
    return null;
  }
}

function isValidTitleItem(val: unknown): val is TitleItem {
  if (!val || typeof val !== "object") return false;
  const obj = val as Record<string, unknown>;
  return (
    typeof obj.id === "string" &&
    obj.id.length > 0 &&
    typeof obj.title === "string" &&
    (obj.media_type === "movie" || obj.media_type === "tv") &&
    typeof obj.year === "number" &&
    Number.isFinite(obj.year) &&
    typeof obj.runtime_minutes === "number" &&
    Number.isFinite(obj.runtime_minutes) &&
    typeof obj.rating === "number" &&
    Number.isFinite(obj.rating) &&
    Array.isArray(obj.genres) &&
    Array.isArray(obj.platforms_mx) &&
    typeof obj.overview === "string" &&
    typeof obj.poster_url === "string"
  );
}

function isValidHistoryEntry(val: unknown): val is NightHistoryEntry {
  if (!val || typeof val !== "object") return false;
  const obj = val as Record<string, unknown>;
  return (
    typeof obj.id === "string" &&
    typeof obj.dateIso === "string" &&
    (obj.mode === "solo" ||
      obj.mode === "couple" ||
      obj.mode === "friends" ||
      obj.mode === "family") &&
    typeof obj.winnerId === "string" &&
    typeof obj.winnerTitle === "string" &&
    Array.isArray(obj.players) &&
    obj.players.every((p) => typeof p === "string")
  );
}

function isStringId(val: unknown): val is string {
  return typeof val === "string" && val.length > 0 && val.length <= 64;
}

function safeReadArray<T>(
  key: string,
  legacyKey: string,
  guard: (val: unknown) => val is T,
  maxItems: number,
  takeEnd = false
): T[] {
  try {
    const raw = readStorageWithMigration(key, legacyKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(guard);
    return takeEnd ? valid.slice(-maxItems) : valid.slice(0, maxItems);
  } catch {
    return [];
  }
}

function safeReadNonNegativeInt(key: string, legacyKey: string, fallback: number): number {
  try {
    const raw = readStorageWithMigration(key, legacyKey);
    if (!raw) return fallback;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.max(parsed, fallback) : fallback;
  } catch {
    return fallback;
  }
}

export function useGameStorage() {
  const [myName, setMyName] = useState<string>(
    () => readStorageWithMigration(KEY_MY_NAME, LEGACY_KEY_MY_NAME) || ""
  );
  const [myFavorites, setMyFavorites] = useState<TitleItem[]>(() =>
    safeReadArray(KEY_MY_FAVS, LEGACY_KEY_MY_FAVS, isValidTitleItem, 12)
  );
  const [watchedIds, setWatchedIds] = useState<string[]>(() =>
    safeReadArray(KEY_WATCHED, LEGACY_KEY_WATCHED, isStringId, 100, true)
  );
  const [watchlist, setWatchlist] = useState<TitleItem[]>(() =>
    safeReadArray(KEY_WATCHLIST, LEGACY_KEY_WATCHLIST, isValidTitleItem, 50)
  );
  const [history, setHistory] = useState<NightHistoryEntry[]>(() =>
    safeReadArray(KEY_HISTORY, LEGACY_KEY_HISTORY, isValidHistoryEntry, 30)
  );
  const [totalNights, setTotalNights] = useState<number>(() => {
    const initialHistory = safeReadArray(
      KEY_HISTORY,
      LEGACY_KEY_HISTORY,
      isValidHistoryEntry,
      30
    );
    return safeReadNonNegativeInt(KEY_TOTAL_NIGHTS, LEGACY_KEY_TOTAL_NIGHTS, initialHistory.length);
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(KEY_MY_NAME, myName);
    } catch {
      // Ignore storage errors
    }
  }, [myName]);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEY_MY_FAVS, JSON.stringify(myFavorites));
    } catch {
      // Ignore storage errors
    }
  }, [myFavorites]);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEY_WATCHED, JSON.stringify(watchedIds));
    } catch {
      // Ignore storage errors
    }
  }, [watchedIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEY_WATCHLIST, JSON.stringify(watchlist));
    } catch {
      // Ignore storage errors
    }
  }, [watchlist]);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEY_HISTORY, JSON.stringify(history));
    } catch {
      // Ignore storage errors
    }
  }, [history]);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEY_TOTAL_NIGHTS, String(totalNights));
    } catch {
      // Ignore storage errors
    }
  }, [totalNights]);

  const markWatched = useCallback((titleId: string) => {
    setWatchedIds((prev) => (prev.includes(titleId) ? prev : [...prev, titleId].slice(-100)));
  }, []);

  const toggleWatched = useCallback((titleId: string, seen?: boolean) => {
    setWatchedIds((prev) => {
      const exists = prev.includes(titleId);
      const shouldBeSeen = seen !== undefined ? seen : !exists;
      if (shouldBeSeen) {
        return exists ? prev : [...prev, titleId].slice(-100);
      }
      return exists ? prev.filter((id) => id !== titleId) : prev;
    });
  }, []);

  const isWatched = useCallback((titleId: string) => watchedIds.includes(titleId), [watchedIds]);

  const toggleWatchlist = useCallback((item: TitleItem) => {
    setWatchlist((prev) => {
      const exists = prev.some((w) => w.id === item.id);
      if (exists) return prev.filter((w) => w.id !== item.id);
      return [item, ...prev].slice(0, 50);
    });
  }, []);

  const isInWatchlist = useCallback(
    (titleId: string) => watchlist.some((w) => w.id === titleId),
    [watchlist]
  );

  const recordNight = useCallback(
    (mode: GameMode, winner: TitleItem, players: string[]) => {
      markWatched(winner.id);
      const entry: NightHistoryEntry = {
        id: `${Date.now()}-${winner.id}`,
        dateIso: new Date().toISOString(),
        mode,
        winnerId: winner.id,
        winnerTitle: winner.title,
        players,
      };
      setHistory((prev) => [entry, ...prev.filter((e) => e.winnerId !== winner.id)].slice(0, 30));
      setTotalNights((prev) => prev + 1);
    },
    [markWatched]
  );

  const clearWatched = useCallback(() => setWatchedIds([]), []);

  const toggleFavorite = useCallback((item: TitleItem) => {
    setMyFavorites((prev) => {
      const exists = prev.some((f) => f.id === item.id);
      if (exists) return prev.filter((f) => f.id !== item.id);
      return [item, ...prev].slice(0, 12);
    });
  }, []);

  const hydrateFromCloud = useCallback(
    (snapshot: {
      display_name: string;
      favorites: TitleItem[];
      watchlist: TitleItem[];
      watched_ids: string[];
      night_history: NightHistoryEntry[];
      total_nights: number;
    }) => {
      setMyName(snapshot.display_name);
      setMyFavorites(snapshot.favorites);
      setWatchlist(snapshot.watchlist);
      setWatchedIds(snapshot.watched_ids);
      setHistory(snapshot.night_history);
      setTotalNights(snapshot.total_nights);
    },
    []
  );

  return {
    myName,
    setMyName,
    myFavorites,
    setMyFavorites,
    toggleFavorite,
    watchedIds,
    markWatched,
    toggleWatched,
    isWatched,
    clearWatched,
    watchlist,
    toggleWatchlist,
    isInWatchlist,
    history,
    totalNights,
    recordNight,
    hydrateFromCloud,
  };
}
