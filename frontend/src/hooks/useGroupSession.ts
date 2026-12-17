import { useEffect, useState } from "react";
import { fetchCatalogMeta, fetchRecommendations, searchTitles } from "../api/client";
import {
  ALL_PLATFORMS,
  ALL_REGIONS,
  getPlatformsForRegion,
  type MediaTypeFilter,
  type MoodId,
  type ParticipantDraft,
  type PlatformId,
  type RecommendResponse,
  type RegionCode,
} from "../types";

const DEFAULT_GENRES = [
  "Acción",
  "Animación",
  "Aventura",
  "Ciencia ficción",
  "Comedia",
  "Crimen",
  "Drama",
  "Familia",
  "Fantasía",
  "Historia",
  "Misterio",
  "Música",
  "Romance",
  "Terror",
  "Thriller",
];

const STORAGE_KEY_REGION = "tanda_pref_region_v1";
const STORAGE_KEY_PLATFORMS = "tanda_pref_platforms_v1";

function readStoredRegion(): RegionCode {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_REGION);
    if (raw && (ALL_REGIONS as string[]).includes(raw)) {
      return raw as RegionCode;
    }
  } catch {
    // Ignore storage errors in private mode or test environments
  }
  return "MX";
}

function readStoredPlatforms(): PlatformId[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PLATFORMS);
    if (!raw) return ALL_PLATFORMS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const valid = parsed.filter((p): p is PlatformId =>
        (ALL_PLATFORMS as string[]).includes(String(p))
      );
      if (valid.length > 0) {
        return Array.from(new Set(valid));
      }
    }
  } catch {
    // Ignore storage errors
  }
  return ALL_PLATFORMS;
}

function sanitizePlatformsForRegion(
  platforms: PlatformId[],
  region: RegionCode
): PlatformId[] {
  const allowed = new Set(getPlatformsForRegion(region));
  const filtered = platforms.filter((p) => allowed.has(p));
  if (filtered.length > 0) return filtered;
  return (["netflix", "prime", "max", "disney"] as PlatformId[]).filter((p) =>
    allowed.has(p)
  );
}

function createEmptyMember(index: number): ParticipantDraft {
  return {
    id: `member-${Date.now()}-${index}`,
    name: `Persona ${index + 1}`,
    favorites: [],
    avoidedGenres: [],
    maxRuntimeMinutes: null,
  };
}

export function useGroupSession() {
  const [members, setMembers] = useState<ParticipantDraft[]>(() => [
    createEmptyMember(0),
    createEmptyMember(1),
  ]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [region, setRegion] = useState<RegionCode>(() => readStoredRegion());
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformId[]>(() =>
    sanitizePlatformsForRegion(readStoredPlatforms(), readStoredRegion())
  );
  const [mediaTypeFilter, setMediaTypeFilter] = useState<MediaTypeFilter>("all");
  const [groupMood, setGroupMood] = useState<MoodId>("any");
  const [availableGenres, setAvailableGenres] = useState<string[]>(DEFAULT_GENRES);
  const [view, setView] = useState<"session" | "results">("session");
  const [results, setResults] = useState<RecommendResponse | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [localVotes, setLocalVotes] = useState<Record<string, { up: number; down: number }>>({});
  const [rouletteWinnerId, setRouletteWinnerId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchCatalogMeta(controller.signal)
      .then((meta) => {
        if (meta.genres.length > 0) {
          setAvailableGenres(meta.genres);
        }
      })
      .catch(() => {
        // Keep default genres if catalog metadata is temporarily unavailable
      });
    return () => {
      controller.abort();
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_REGION, region);
    } catch {
      // Ignore storage errors
    }
  }, [region]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_PLATFORMS, JSON.stringify(selectedPlatforms));
    } catch {
      // Ignore storage errors
    }
  }, [selectedPlatforms]);

  const changeRegion = (nextRegion: RegionCode) => {
    setRegion(nextRegion);
    setSelectedPlatforms((prev) => sanitizePlatformsForRegion(prev, nextRegion));
  };

  const togglePlatform = (platform: PlatformId) => {
    const allowed = getPlatformsForRegion(region);
    if (!allowed.includes(platform)) return;
    setSelectedPlatforms((prev) => {
      if (prev.includes(platform)) {
        return prev.length > 1 ? prev.filter((p) => p !== platform) : prev;
      }
      return [...prev, platform];
    });
  };

  const addMember = () => {
    if (members.length >= 5) return;
    const nextIndex = members.length;
    setMembers((prev) => [...prev, createEmptyMember(nextIndex)]);
    setActiveIndex(nextIndex);
    setView("session");
  };

  const removeMember = (id: string) => {
    if (members.length <= 2) return;
    setMembers((prev) => {
      const next = prev.filter((m) => m.id !== id);
      setActiveIndex((curr) => Math.max(0, Math.min(curr, next.length - 1)));
      return next;
    });
  };

  const updateMember = (updated: ParticipantDraft) => {
    setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    setError(null);
  };

  const loadExample = async () => {
    setError(null);
    try {
      const { results: catalog } = await searchTitles("", "all", 30, undefined, region);
      const byId = new Map(catalog.map((t) => [t.id, t]));
      const pick = (ids: string[]) =>
        ids.map((id) => byId.get(id)).filter((t): t is NonNullable<typeof t> => Boolean(t));

      const p1 = pick(["movie:27205", "movie:329865"]);
      const p2 = pick(["movie:324857", "movie:354912"]);
      const p3 = pick(["movie:496243", "movie:546554"]);

      if (p1.length >= 2 && p2.length >= 2 && p3.length >= 2) {
        setMembers([
          {
            id: "ex-1",
            name: "Ana",
            favorites: p1,
            avoidedGenres: ["Terror"],
            maxRuntimeMinutes: 150,
          },
          {
            id: "ex-2",
            name: "Diego",
            favorites: p2,
            avoidedGenres: ["Terror"],
            maxRuntimeMinutes: 150,
          },
          {
            id: "ex-3",
            name: "Sofía",
            favorites: p3,
            avoidedGenres: [],
            maxRuntimeMinutes: null,
          },
        ]);
        setDismissedIds([]);
        setLocalVotes({});
        setRouletteWinnerId(null);
        setActiveIndex(0);
        setView("session");
      }
    } catch {
      setError("No se pudo conectar con el catálogo para cargar el ejemplo.");
    }
  };

  const readyCount = members.filter(
    (m) => m.name.trim().length > 0 && m.favorites.length >= 2 && m.favorites.length <= 3
  ).length;
  const firstIncomplete = members.find(
    (m) => m.name.trim().length === 0 || m.favorites.length < 2
  );
  const isReady = readyCount === members.length;

  const runRecommend = async (excludedIds: string[], scrollTop: boolean) => {
    setLoading(true);
    try {
      const response = await fetchRecommendations({
        participants: members.map((m) => ({
          name: m.name.trim(),
          favorite_title_ids: m.favorites.map((f) => f.id),
          avoided_genres: m.avoidedGenres,
          max_runtime_minutes: m.maxRuntimeMinutes,
        })),
        selected_platforms: selectedPlatforms,
        media_type_filter: mediaTypeFilter,
        region,
        group_mood: groupMood,
        excluded_title_ids: excludedIds,
      });
      setResults(response);
      const validIds = new Set(response.recommendations.map((r) => r.item.id));
      setLocalVotes((prev) => {
        const next: Record<string, { up: number; down: number }> = {};
        for (const [tid, counts] of Object.entries(prev)) {
          if (validIds.has(tid)) {
            next[tid] = counts;
          }
        }
        return next;
      });
      setRouletteWinnerId(null);
      setView("results");
      if (scrollTop) {
        window.scrollTo?.({ top: 0, behavior: "smooth" });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron obtener recomendaciones.");
    } finally {
      setLoading(false);
    }
  };

  const submitRecommendations = async () => {
    setError(null);
    if (!isReady) {
      const missingIndex = members.findIndex(
        (m) => m.name.trim().length === 0 || m.favorites.length < 2
      );
      if (missingIndex >= 0) {
        setActiveIndex(missingIndex);
      }
      setError("Cada integrante necesita nombre y al menos 2 títulos elegidos.");
      return;
    }

    setLocalVotes({});
    setDismissedIds([]);
    await runRecommend([], true);
  };

  const dismissLocalTitle = async (titleId: string) => {
    if (dismissedIds.includes(titleId)) return;
    const nextDismissed = [...dismissedIds, titleId];
    setDismissedIds(nextDismissed);
    setLocalVotes((prev) => {
      if (!(titleId in prev)) return prev;
      const next = { ...prev };
      delete next[titleId];
      return next;
    });
    await runRecommend(nextDismissed, false);
  };

  const voteLocal = (titleId: string, direction: "up" | "down") => {
    const maxVotes = Math.max(1, members.length);
    setLocalVotes((prev) => {
      const curr = prev[titleId] ?? { up: 0, down: 0 };
      const currVal = curr[direction];
      const nextVal = currVal >= maxVotes ? 0 : currVal + 1;
      return {
        ...prev,
        [titleId]: {
          ...curr,
          [direction]: nextVal,
        },
      };
    });
  };

  const spinLocalRoulette = () => {
    if (!results || results.recommendations.length === 0) return;
    let bestNet = -10_000;
    let pool: string[] = [];
    for (const rec of results.recommendations) {
      const tally = localVotes[rec.item.id] ?? { up: 0, down: 0 };
      const net = tally.up - tally.down;
      if (net > bestNet) {
        bestNet = net;
        pool = [rec.item.id];
      } else if (net === bestNet) {
        pool.push(rec.item.id);
      }
    }
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    setRouletteWinnerId(chosen);
  };

  const safeActiveIndex = Math.min(activeIndex, members.length - 1);
  const activeMember = members[safeActiveIndex];

  return {
    members,
    activeIndex: safeActiveIndex,
    activeMember,
    region,
    selectedPlatforms,
    mediaTypeFilter,
    groupMood,
    availableGenres,
    view,
    results,
    localVotes,
    rouletteWinnerId,
    loading,
    error,
    readyCount,
    firstIncomplete,
    isReady,
    setActiveIndex,
    setRegion: changeRegion,
    setMediaTypeFilter,
    setGroupMood,
    setView,
    togglePlatform,
    addMember,
    removeMember,
    updateMember,
    loadExample,
    submitRecommendations,
    dismissLocalTitle,
    voteLocal,
    spinLocalRoulette,
  };
}
