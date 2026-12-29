import {
  Bookmark,
  Check,
  ChevronDown,
  Copy,
  Film,
  Heart,
  Loader2,
  MessageCircle,
  Search,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { fetchLocalGameDeck } from "./api/gameClient";
import { fetchHomeFeed, fetchSoloPick, type HomeFeedResponse } from "./api/homeClient";
import { BrandMark } from "./components/BrandMark";
import type { LocalPlayerSetup } from "./components/game/LocalGameFlow";
import { HomeFeed } from "./components/home/HomeFeed";
import { RegionMenu } from "./components/RegionMenu";
import { useGameRoom } from "./hooks/useGameRoom";
import { readStorageWithMigration, useGameStorage } from "./hooks/useGameStorage";
import { useSupabaseAuth } from "./hooks/useSupabaseAuth";
import { getSupabaseClient } from "./lib/supabaseClient";
import {
  ALL_MOODS,
  ALL_PLATFORMS,
  ALL_REGIONS,
  MOOD_LABELS,
  PLATFORM_LABELS,
  getPlatformsForRegion,
  type MediaTypeFilter,
  type MoodId,
  type PlatformId,
  type RegionCode,
  type TitleItem,
} from "./types";
import { GAME_MODE_META, type GameMode } from "./types/game";
import { recordWeeklyReturnIfEligible, trackEvent } from "./utils/analytics";
import { copyTextWithFallback } from "./utils/clipboard";
import { mergeLocalAndCloudProfile, type CloudProfileSnapshot } from "./utils/profileMerge";

const LocalGameFlow = lazy(() =>
  import("./components/game/LocalGameFlow").then((m) => ({ default: m.LocalGameFlow }))
);
const SwipeDeck = lazy(() =>
  import("./components/game/SwipeDeck").then((m) => ({ default: m.SwipeDeck }))
);
const MatchOverlay = lazy(() =>
  import("./components/game/MatchOverlay").then((m) => ({ default: m.MatchOverlay }))
);
const FinalStage = lazy(() =>
  import("./components/game/FinalStage").then((m) => ({ default: m.FinalStage }))
);
const RevealCard = lazy(() =>
  import("./components/game/RevealCard").then((m) => ({ default: m.RevealCard }))
);
const TitlePickerModal = lazy(() =>
  import("./components/game/TitlePickerModal").then((m) => ({ default: m.TitlePickerModal }))
);
const WatchlistDrawer = lazy(() =>
  import("./components/game/WatchlistDrawer").then((m) => ({ default: m.WatchlistDrawer }))
);
const PlayRoomModal = lazy(() =>
  import("./components/home/PlayRoomModal").then((m) => ({ default: m.PlayRoomModal }))
);
const TitleDetailModal = lazy(() =>
  import("./components/home/TitleDetailModal").then((m) => ({ default: m.TitleDetailModal }))
);
const LegalModal = lazy(() =>
  import("./components/LegalModal").then((m) => ({ default: m.LegalModal }))
);
const AuthModal = lazy(() =>
  import("./components/auth/AuthModal").then((m) => ({ default: m.AuthModal }))
);
const QrCodeSvg = lazy(() =>
  import("./components/QrCodeSvg").then((m) => ({ default: m.QrCodeSvg }))
);

const STORAGE_KEY_REGION = "sala.prefRegion.v1";
const LEGACY_STORAGE_KEY_REGION = "tanda_pref_region_v1";
const STORAGE_KEY_PLATFORMS = "sala.prefPlatforms.v1";
const LEGACY_STORAGE_KEY_PLATFORMS = "tanda_pref_platforms_v1";

function readRegion(): RegionCode {
  try {
    const raw = readStorageWithMigration(STORAGE_KEY_REGION, LEGACY_STORAGE_KEY_REGION);
    if (raw && (ALL_REGIONS as string[]).includes(raw)) return raw as RegionCode;
  } catch {
    // Ignore storage errors
  }
  return "MX";
}

function readPlatforms(region: RegionCode): PlatformId[] {
  const allowed = new Set(getPlatformsForRegion(region));
  try {
    const raw = readStorageWithMigration(STORAGE_KEY_PLATFORMS, LEGACY_STORAGE_KEY_PLATFORMS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(
          (p): p is PlatformId => typeof p === "string" && allowed.has(p as PlatformId)
        );
        if (valid.length > 0) return Array.from(new Set(valid));
      }
    }
  } catch {
    // Ignore storage errors
  }
  return ALL_PLATFORMS.filter((p) => allowed.has(p));
}

function defaultPlayersForMode(mode: GameMode, myName: string, myFavs: TitleItem[]): LocalPlayerSetup[] {
  const p1Name = myName.trim() || (mode === "solo" ? "Tú" : "Persona 1");
  if (mode === "solo") {
    return [{ id: "p-1", name: p1Name, favorites: myFavs.slice(0, 3), proposal: null }];
  }
  if (mode === "couple") {
    return [
      { id: "p-1", name: p1Name, favorites: myFavs.slice(0, 3), proposal: null },
      { id: "p-2", name: "Persona 2", favorites: [], proposal: null },
    ];
  }
  return [
    { id: "p-1", name: p1Name, favorites: myFavs.slice(0, 3), proposal: null },
    { id: "p-2", name: "Persona 2", favorites: [], proposal: null },
    { id: "p-3", name: "Persona 3", favorites: [], proposal: null },
  ];
}

export default function App() {
  const storage = useGameStorage();
  const roomCtrl = useGameRoom();
  const auth = useSupabaseAuth();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<"local" | "syncing" | "synced" | "error">("local");
  const hydratedUserIdRef = useRef<string | null>(null);
  const lastSyncedPayloadRef = useRef<string>("");

  const [mode, setMode] = useState<GameMode>("couple");
  const [region, setRegion] = useState<RegionCode>(() => readRegion());
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformId[]>(() =>
    readPlatforms(readRegion())
  );
  const [mediaTypeFilter, setMediaTypeFilter] = useState<MediaTypeFilter>("all");
  const [groupMood, setGroupMood] = useState<MoodId>("any");
  const [maxRuntimeMinutes, setMaxRuntimeMinutes] = useState<number | null>(null);

  // Home feed & individual experience state
  const [homeFeed, setHomeFeed] = useState<HomeFeedResponse | null>(null);
  const [homeLoading, setHomeLoading] = useState(true);
  const [homeError, setHomeError] = useState<string | null>(null);
  const [homeRetryNonce, setHomeRetryNonce] = useState(0);
  const [detailItem, setDetailItem] = useState<TitleItem | null>(null);
  const [soloReason, setSoloReason] = useState<string | null>(null);
  const [soloNotice, setSoloNotice] = useState<string | null>(null);
  const [soloLoading, setSoloLoading] = useState(false);
  const [soloSeenIds, setSoloSeenIds] = useState<string[]>([]);

  // Play modal ("Jugar en Sala" / "Armar Sala con esta vibra" / Invitación)
  const [playModalOpen, setPlayModalOpen] = useState<boolean>(() => Boolean(roomCtrl.pendingCode));
  const [playModalInviteMode, setPlayModalInviteMode] = useState<boolean>(() =>
    Boolean(roomCtrl.pendingCode)
  );
  const [playModalManualJoin, setPlayModalManualJoin] = useState<boolean>(false);
  const [seedTitle, setSeedTitle] = useState<TitleItem | null>(null);
  const [pinnedTitles, setPinnedTitles] = useState<TitleItem[]>([]);
  const [lobbySettingsOpen, setLobbySettingsOpen] = useState(false);

  const [joinCodeInput, setJoinCodeInput] = useState<string>(() => roomCtrl.pendingCode);
  const [localPlayers, setLocalPlayers] = useState<LocalPlayerSetup[]>(() =>
    defaultPlayersForMode("couple", storage.myName, storage.myFavorites)
  );
  const [localDeck, setLocalDeck] = useState<TitleItem[] | null>(null);
  const [localDeckReasons, setLocalDeckReasons] = useState<Record<string, string>>({});
  const [localLoading, setLocalLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const [watchlistOpen, setWatchlistOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [pickerState, setPickerState] = useState<
    | null
    | { kind: "browse_search" }
    | { kind: "my_favorites"; returnToWatchlist?: boolean }
    | { kind: "room_proposal" }
    | { kind: "local_proposal"; playerIdx: number }
    | { kind: "local_favorites"; playerIdx: number }
  >(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const recordedRevealRef = useRef<string | null>(null);
  const liveStartTimeRef = useRef<number | null>(null);
  const soloPickReqRef = useRef<number>(0);
  const inGameRef = useRef<boolean>(false);

  useEffect(() => {
    recordWeeklyReturnIfEligible();
  }, []);

  const favoriteIds = useMemo(
    () => new Set(storage.myFavorites.map((f) => f.id)),
    [storage.myFavorites]
  );
  const watchlistIds = useMemo(
    () => new Set(storage.watchlist.map((w) => w.id)),
    [storage.watchlist]
  );
  const watchedIdSet = useMemo(() => new Set(storage.watchedIds), [storage.watchedIds]);
  const favKey = storage.myFavorites.map((f) => f.id).join(",");
  const platKey = selectedPlatforms.join(",");
  const watchedKey = storage.watchedIds.join(",");

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_REGION, region);
      window.localStorage.setItem(STORAGE_KEY_PLATFORMS, JSON.stringify(selectedPlatforms));
    } catch {
      // Ignore storage errors
    }
  }, [region, selectedPlatforms]);

  const inLiveRoom = Boolean(roomCtrl.room && roomCtrl.myMember);
  inGameRef.current = localDeck !== null || inLiveRoom;
  const { recordNight, hydrateFromCloud } = storage;

  // Hydrate & merge profile once when optional Supabase user signs in
  useEffect(() => {
    const userId = auth.user?.id ?? null;
    if (!userId) {
      hydratedUserIdRef.current = null;
      lastSyncedPayloadRef.current = "";
      setSyncStatus("local");
      return undefined;
    }
    if (hydratedUserIdRef.current === userId) return undefined;

    let cancelled = false;
    setSyncStatus("syncing");
    void getSupabaseClient().then(async (client) => {
      if (cancelled || !client) return;
      try {
        const { data, error } = await client
          .from("user_profiles")
          .select(
            "display_name, region, selected_platforms, favorites, watchlist, watched_ids, night_history, total_nights"
          )
          .eq("user_id", userId)
          .maybeSingle();
        if (cancelled) return;
        if (error) {
          setSyncStatus("error");
          return;
        }
        const localSnapshot: CloudProfileSnapshot = {
          display_name: storage.myName,
          region,
          selected_platforms: selectedPlatforms,
          favorites: storage.myFavorites,
          watchlist: storage.watchlist,
          watched_ids: storage.watchedIds,
          night_history: storage.history,
          total_nights: storage.totalNights,
        };
        const merged = mergeLocalAndCloudProfile(
          localSnapshot,
          (data as Partial<CloudProfileSnapshot> | null) ?? null
        );
        hydrateFromCloud(merged);
        if (merged.region !== region) setRegion(merged.region);
        if (merged.selected_platforms.length > 0) {
          setSelectedPlatforms(merged.selected_platforms);
        }
        const serialized = JSON.stringify(merged);
        lastSyncedPayloadRef.current = serialized;
        hydratedUserIdRef.current = userId;
        const { error: upsertErr } = await client.from("user_profiles").upsert({
          user_id: userId,
          ...merged,
          updated_at: new Date().toISOString(),
        });
        if (!cancelled) setSyncStatus(upsertErr ? "error" : "synced");
      } catch {
        if (!cancelled) setSyncStatus("error");
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.user?.id, hydrateFromCloud]);

  // Debounced cloud sync after initial hydration
  useEffect(() => {
    const userId = auth.user?.id ?? null;
    if (!userId || hydratedUserIdRef.current !== userId) return undefined;

    const payload: CloudProfileSnapshot = {
      display_name: storage.myName.slice(0, 40),
      region,
      selected_platforms: selectedPlatforms,
      favorites: storage.myFavorites,
      watchlist: storage.watchlist,
      watched_ids: storage.watchedIds,
      night_history: storage.history,
      total_nights: storage.totalNights,
    };
    const serialized = JSON.stringify(payload);
    if (serialized === lastSyncedPayloadRef.current) return undefined;

    const timer = window.setTimeout(() => {
      setSyncStatus("syncing");
      void getSupabaseClient().then(async (client) => {
        if (!client || hydratedUserIdRef.current !== userId) return;
        const { error } = await client.from("user_profiles").upsert({
          user_id: userId,
          ...payload,
          updated_at: new Date().toISOString(),
        });
        if (error) {
          setSyncStatus("error");
        } else {
          lastSyncedPayloadRef.current = serialized;
          setSyncStatus("synced");
        }
      });
    }, 800);

    return () => window.clearTimeout(timer);
  }, [
    auth.user?.id,
    storage.myName,
    storage.myFavorites,
    storage.watchlist,
    storage.watchedIds,
    storage.history,
    storage.totalNights,
    region,
    selectedPlatforms,
  ]);

  // Fetch cinematic Home Feed whenever visible Home filters/DNA/watchedIds change
  useEffect(() => {
    if (inLiveRoom || localDeck !== null) return undefined;
    const controller = new AbortController();
    setHomeLoading(true);
    setHomeError(null);
    const platforms = platKey ? (platKey.split(",") as PlatformId[]) : [];
    fetchHomeFeed(
      {
        region,
        selected_platforms: platforms,
        mood: groupMood,
        media_type_filter: mediaTypeFilter,
        favorite_title_ids: favKey ? favKey.split(",") : [],
        excluded_title_ids: watchedKey ? watchedKey.split(",") : [],
      },
      controller.signal
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setHomeFeed(res);
          setHomeError(null);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setHomeError(err instanceof Error ? err.message : "No se pudo cargar la portada.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setHomeLoading(false);
      });
    return () => controller.abort();
  }, [region, platKey, groupMood, mediaTypeFilter, favKey, watchedKey, homeRetryNonce, inLiveRoom, localDeck]);

  useEffect(() => {
    setLocalPlayers((prev) =>
      prev.map((p, idx) => (idx === 0 ? { ...p, favorites: storage.myFavorites } : p))
    );
  }, [storage.myFavorites]);

  useEffect(() => {
    const trimmed = storage.myName.trim();
    if (!trimmed) return;
    setLocalPlayers((prev) =>
      prev.map((p, idx) => {
        if (idx !== 0) return p;
        const isDefault = p.name === "Persona 1" || p.name === "Tú" || !p.name.trim();
        return isDefault ? { ...p, name: trimmed } : p;
      })
    );
  }, [storage.myName]);

  useEffect(() => {
    const rev = roomCtrl.room?.reveal;
    if (roomCtrl.room?.phase !== "reveal") {
      recordedRevealRef.current = null;
      return;
    }
    if (rev) {
      const key = `${roomCtrl.room.code}:${rev.winner.id}`;
      if (recordedRevealRef.current !== key) {
        recordedRevealRef.current = key;
        if (roomCtrl.myMember?.is_host) {
          const durationSeconds =
            liveStartTimeRef.current !== null
              ? Math.max(1, Math.min(3600, Math.round((Date.now() - liveStartTimeRef.current) / 1000)))
              : undefined;
          liveStartTimeRef.current = null;
          trackEvent({
            event: "game_completed",
            mode: roomCtrl.room.mode,
            device_mode: "live",
            won_by: rev.won_by,
            duration_seconds: durationSeconds,
            compatibility_pct: rev.compatibility_pct,
          });
        }
        recordNight(
          roomCtrl.room.mode,
          rev.winner,
          roomCtrl.room.members.map((m) => m.name)
        );
      }
    }
  }, [roomCtrl.room, roomCtrl.myMember?.is_host, recordNight]);

  const activeRegion = roomCtrl.room ? roomCtrl.room.region : region;
  const activePlatforms = roomCtrl.room ? roomCtrl.room.selected_platforms : selectedPlatforms;
  const activeMood = roomCtrl.room ? roomCtrl.room.group_mood : groupMood;
  const activeMode = roomCtrl.room ? roomCtrl.room.mode : mode;
  const activeMediaType = roomCtrl.room ? roomCtrl.room.media_type_filter : mediaTypeFilter;
  const activeMaxRuntime = roomCtrl.room
    ? (roomCtrl.room.max_runtime_minutes ?? null)
    : maxRuntimeMinutes;

  const handleSelectMode = (nextMode: GameMode) => {
    setMode(nextMode);
    if (nextMode === "friends" || nextMode === "family") {
      setLocalPlayers((prev) => {
        if (prev.length < 3) {
          return [
            ...prev,
            { id: `p-${Date.now()}`, name: `Persona ${prev.length + 1}`, favorites: [], proposal: null },
          ];
        }
        return prev;
      });
    }
    if (inLiveRoom && roomCtrl.room?.phase === "lobby") {
      void roomCtrl.syncSettings({
        mode: nextMode,
        region: activeRegion,
        selectedPlatforms: activePlatforms,
        mediaTypeFilter: activeMediaType,
        groupMood: activeMood,
        maxRuntimeMinutes: activeMaxRuntime,
      });
    }
  };

  const handleRegionChange = (nextRegion: RegionCode) => {
    setRegion(nextRegion);
    setLocalError(null);
    roomCtrl.clearError();
    setSoloNotice(null);
    const allowed = new Set(getPlatformsForRegion(nextRegion));
    const filtered = selectedPlatforms.filter((p) => allowed.has(p));
    const nextPlats =
      filtered.length > 0
        ? filtered
        : (["netflix", "prime", "max", "disney"] as PlatformId[]).filter((p) => allowed.has(p));
    setSelectedPlatforms(nextPlats);

    if (inLiveRoom && roomCtrl.room?.phase === "lobby") {
      void roomCtrl.syncSettings({
        mode: activeMode,
        region: nextRegion,
        selectedPlatforms: nextPlats,
        mediaTypeFilter: activeMediaType,
        groupMood: activeMood,
        maxRuntimeMinutes: activeMaxRuntime,
      });
    }
  };

  const handleTogglePlatform = (plat: PlatformId) => {
    const allowed = getPlatformsForRegion(activeRegion);
    if (!allowed.includes(plat)) return;
    setLocalError(null);
    roomCtrl.clearError();
    setSoloNotice(null);
    const next = activePlatforms.includes(plat)
      ? activePlatforms.length > 1
        ? activePlatforms.filter((p) => p !== plat)
        : activePlatforms
      : [...activePlatforms, plat];
    setSelectedPlatforms(next);
    if (inLiveRoom && roomCtrl.room?.phase === "lobby") {
      void roomCtrl.syncSettings({
        mode: activeMode,
        region: activeRegion,
        selectedPlatforms: next,
        mediaTypeFilter: activeMediaType,
        groupMood: activeMood,
        maxRuntimeMinutes: activeMaxRuntime,
      });
    }
  };

  const handleChangeMood = (nextMood: MoodId) => {
    setGroupMood(nextMood);
    setLocalError(null);
    roomCtrl.clearError();
    setSoloNotice(null);
    if (inLiveRoom && roomCtrl.room?.phase === "lobby") {
      void roomCtrl.syncSettings({
        mode: activeMode,
        region: activeRegion,
        selectedPlatforms: activePlatforms,
        mediaTypeFilter: activeMediaType,
        groupMood: nextMood,
        maxRuntimeMinutes: activeMaxRuntime,
      });
    }
  };

  const handleChangeMediaType = (nextMediaType: MediaTypeFilter) => {
    setMediaTypeFilter(nextMediaType);
    setLocalError(null);
    roomCtrl.clearError();
    setSoloNotice(null);
    if (inLiveRoom && roomCtrl.room?.phase === "lobby") {
      void roomCtrl.syncSettings({
        mode: activeMode,
        region: activeRegion,
        selectedPlatforms: activePlatforms,
        mediaTypeFilter: nextMediaType,
        groupMood: activeMood,
        maxRuntimeMinutes: activeMaxRuntime,
      });
    }
  };

  const handleChangeMaxRuntime = (nextRuntime: number | null) => {
    setMaxRuntimeMinutes(nextRuntime);
    if (inLiveRoom && roomCtrl.room?.phase === "lobby") {
      void roomCtrl.syncSettings({
        mode: activeMode,
        region: activeRegion,
        selectedPlatforms: activePlatforms,
        mediaTypeFilter: activeMediaType,
        groupMood: activeMood,
        maxRuntimeMinutes: nextRuntime,
      });
    }
  };

  const handleSoloPick = async () => {
    const reqId = ++soloPickReqRef.current;
    setLocalError(null);
    roomCtrl.clearError();
    setSoloNotice(null);
    setSoloLoading(true);
    try {
      const res = await fetchSoloPick({
        region,
        selected_platforms: selectedPlatforms,
        mood: groupMood,
        media_type_filter: mediaTypeFilter,
        favorite_title_ids: storage.myFavorites.map((f) => f.id),
        excluded_title_ids: [...storage.watchedIds, ...soloSeenIds].slice(-100),
      });
      if (reqId !== soloPickReqRef.current || inGameRef.current) return;
      if (res.item) {
        setDetailItem(res.item);
        setSoloReason(res.reason);
        setSoloSeenIds((prev) => [...prev, res.item!.id].slice(-25));
      } else {
        setSoloNotice(
          res.reason ||
            "No encontramos más títulos disponibles con tus filtros. Prueba activar más plataformas."
        );
      }
    } catch (err) {
      if (reqId !== soloPickReqRef.current || inGameRef.current) return;
      setSoloNotice(
        err instanceof Error
          ? err.message
          : "No pudimos elegir una recomendación ahora. Intenta de nuevo."
      );
    } finally {
      if (reqId === soloPickReqRef.current) {
        setSoloLoading(false);
      }
    }
  };

  const handleCreateLiveRoom = async () => {
    soloPickReqRef.current += 1;
    setSoloLoading(false);
    setLocalError(null);
    roomCtrl.clearError();
    setSoloNotice(null);
    const hostName = storage.myName.trim() || "Anfitrión";
    const ok = await roomCtrl.create({
      hostName,
      mode,
      region,
      selectedPlatforms,
      mediaTypeFilter,
      groupMood,
      favoriteTitleIds: storage.myFavorites.map((f) => f.id),
      seedTitleId: seedTitle?.id ?? null,
      pinnedTitleIds: pinnedTitles.map((t) => t.id),
      excludedTitleIds: storage.watchedIds,
      maxRuntimeMinutes,
    });
    if (ok) {
      setPlayModalOpen(false);
      setPlayModalInviteMode(false);
      setSeedTitle(null);
      setPinnedTitles([]);
    }
  };

  const handleJoinLiveRoom = async () => {
    const code = joinCodeInput.trim().toUpperCase();
    if (!code) return;
    soloPickReqRef.current += 1;
    setSoloLoading(false);
    setLocalError(null);
    roomCtrl.clearError();
    setSoloNotice(null);
    const myName = storage.myName.trim() || "Invitado";
    const ok = await roomCtrl.join(
      code,
      myName,
      storage.myFavorites.slice(0, 3).map((f) => f.id)
    );
    if (ok) {
      setPlayModalOpen(false);
      setPlayModalInviteMode(false);
      setPinnedTitles([]);
    }
  };

  const activeLocalPlayers = useMemo(
    () =>
      mode === "solo"
        ? localPlayers.slice(0, 1)
        : mode === "couple"
          ? localPlayers.slice(0, 2)
          : localPlayers,
    [mode, localPlayers]
  );

  const handleStartLocalGame = async (opts?: {
    modeOverride?: GameMode;
    clearSeedAndPinned?: boolean;
  }) => {
    if (localLoading) return;
    soloPickReqRef.current += 1;
    setSoloLoading(false);
    const targetMode = opts?.modeOverride ?? mode;
    const effectiveSeed = opts?.clearSeedAndPinned ? null : seedTitle;
    const effectivePinned = opts?.clearSeedAndPinned ? [] : pinnedTitles;
    setLocalError(null);
    roomCtrl.clearError();
    const sourcePlayers =
      targetMode === "solo"
        ? localPlayers.slice(0, 1)
        : targetMode === "couple"
          ? localPlayers.slice(0, 2)
          : localPlayers;
    const cleanedActive = sourcePlayers.map((p, idx) => {
      if (targetMode === "solo") {
        const rawName = p.name.trim();
        const soloName =
          rawName && rawName !== "Persona 1" ? rawName : storage.myName.trim() || "Tú";
        return { ...p, name: soloName };
      }
      return { ...p, name: p.name.trim() || `Persona ${idx + 1}` };
    });
    if (targetMode !== "solo" && cleanedActive.length < 2) {
      setLocalError("Se necesitan al menos 2 personas para jugar.");
      return;
    }
    if (!effectiveSeed && effectivePinned.length === 0) {
      const missing = cleanedActive.filter((p) => p.favorites.length < 1);
      if (missing.length > 0) {
        if (targetMode === "solo") {
          setLocalError("Elige al menos 1 título favorito para armar tu mazo Solo.");
          if (!playModalOpen) {
            setMode("solo");
            setPlayModalInviteMode(false);
            setPlayModalManualJoin(false);
            setPlayModalOpen(true);
          }
        } else {
          const msg =
            missing.length === 1
              ? `A ${missing[0].name} le falta elegir al menos 1 favorita (0/1).`
              : `Falta elegir al menos 1 favorita para: ${missing
                  .map((p) => `${p.name} (0/1)`)
                  .join(", ")}.`;
          setLocalError(msg);
        }
        return;
      }
    }
    setLocalPlayers((prev) =>
      prev.map((p, idx) => (idx < cleanedActive.length ? cleanedActive[idx] : p))
    );
    setLocalLoading(true);
    try {
      const res = await fetchLocalGameDeck({
        mode: targetMode,
        region,
        selected_platforms: selectedPlatforms,
        media_type_filter: mediaTypeFilter,
        group_mood: groupMood,
        member_favorite_ids: cleanedActive.map((p) => p.favorites.slice(0, 12).map((f) => f.id)),
        proposal_title_ids:
          targetMode === "solo"
            ? []
            : cleanedActive
                .map((p) => p.proposal?.id)
                .filter((id): id is string => Boolean(id)),
        seed_title_id: effectiveSeed?.id ?? null,
        pinned_title_ids: effectivePinned.map((t) => t.id),
        excluded_title_ids: storage.watchedIds,
        max_runtime_minutes: maxRuntimeMinutes,
      });
      if (res.deck.length === 0) {
        setLocalError("No encontramos títulos con esos filtros. Activa más plataformas.");
        return;
      }
      if (opts?.modeOverride && opts.modeOverride !== mode) {
        setMode(opts.modeOverride);
      }
      setLocalDeckReasons(res.deck_reasons ?? {});
      setLocalDeck(res.deck);
      setPlayModalOpen(false);
      setPlayModalInviteMode(false);
      setSeedTitle(null);
      setPinnedTitles([]);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "No se pudo iniciar la partida.");
    } finally {
      setLocalLoading(false);
    }
  };

  const copyInviteLink = async (code: string) => {
    const url = `${window.location.origin}/?game=${encodeURIComponent(code)}`;
    const ok = await copyTextWithFallback(url);
    if (ok) {
      trackEvent({
        event: "share_triggered",
        mode: roomCtrl.room?.mode,
        channel: "copy_invite",
      });
      setCopyFailed(false);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } else {
      setCopiedCode(false);
      setCopyFailed(true);
      window.setTimeout(() => setCopyFailed(false), 3000);
    }
  };

  const inviteUrl = roomCtrl.room
    ? `${window.location.origin}/?game=${encodeURIComponent(roomCtrl.room.code)}`
    : "";
  const whatsappInviteUrl = roomCtrl.room
    ? `https://wa.me/?text=${encodeURIComponent(
        `¡Únete a mi Sala para elegir qué ver hoy! Código ${roomCtrl.room.code}: ${inviteUrl}`
      )}`
    : "";

  const clearLocalProposals = () => {
    setLocalPlayers((prev) => prev.map((p) => (p.proposal ? { ...p, proposal: null } : p)));
  };

  const handleGoHome = () => {
    soloPickReqRef.current += 1;
    setSoloLoading(false);
    setLocalDeck(null);
    setLocalDeckReasons({});
    setLocalError(null);
    clearLocalProposals();
    roomCtrl.clearError();
    if (inLiveRoom) {
      roomCtrl.leave();
    }
    setSeedTitle(null);
    setPinnedTitles([]);
    setSoloNotice(null);
    setLobbySettingsOpen(false);
    setPlayModalOpen(false);
    setPlayModalInviteMode(false);
    setPlayModalManualJoin(false);
    setDetailItem(null);
    setSoloReason(null);
    setPickerState(null);
    setWatchlistOpen(false);
    setLegalOpen(false);
    setAuthModalOpen(false);
    if (typeof window !== "undefined") {
      try {
        if (typeof window.scrollTo === "function" && !/jsdom/i.test(navigator.userAgent)) {
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          document.documentElement.scrollTop = 0;
          document.body.scrollTop = 0;
        }
      } catch {
        document.documentElement.scrollTop = 0;
      }
    }
  };

  const effectiveError = roomCtrl.error || localError;

  return (
    <div className="flex min-h-dvh flex-col bg-[#050507] text-[#FFFFFF]">
      <header className="sticky top-0 z-30 border-b border-[#222631] bg-[#050507]/95 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[1440px] items-center justify-between gap-2 px-4 py-2.5 sm:px-6 sm:py-3 lg:px-10">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={handleGoHome}
              aria-label="Ir al inicio"
              className="sala-press flex min-h-[34px] cursor-pointer items-center gap-2 rounded-md text-left transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#609BFF] sm:gap-3"
            >
              <BrandMark />
              <h1
                translate="no"
                className="font-editorial text-xl leading-none font-extrabold tracking-[-0.03em] text-[#FFFFFF] sm:text-[1.4rem]"
              >
                Kinori
              </h1>
            </button>
            <div className="flex items-center gap-2 sm:gap-3">
              <span className="hidden h-4 w-px bg-[#222631] sm:inline-block" aria-hidden="true" />
              <RegionMenu
                value={activeRegion}
                disabled={
                  localDeck !== null ||
                  (inLiveRoom && (!roomCtrl.myMember?.is_host || roomCtrl.room?.phase !== "lobby"))
                }
                onChange={handleRegionChange}
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            {!inLiveRoom && localDeck === null && (
              <button
                type="button"
                aria-label="Buscar película o serie"
                onClick={() => setPickerState({ kind: "browse_search" })}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#13161D] px-2.5 py-1.5 text-xs font-medium text-[#B4BCCB] transition-colors hover:bg-[#191D27] hover:text-[#FFFFFF] sm:px-3"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Buscar</span>
              </button>
            )}

            <button
              type="button"
              aria-label="Mi Sala"
              onClick={() => {
                setLocalError(null);
                roomCtrl.clearError();
                setSoloNotice(null);
                setWatchlistOpen(true);
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#13161D] px-2.5 py-1.5 text-xs font-medium text-[#B4BCCB] transition-colors hover:bg-[#191D27] hover:text-[#FFFFFF] sm:px-3"
            >
              <Bookmark className="h-3.5 w-3.5 text-[#609BFF]" aria-hidden="true" />
              <span className="hidden sm:inline">Mi Sala</span>
              {(storage.watchlist.length > 0 || storage.myFavorites.length > 0) && (
                <span className="font-num rounded bg-[#1D63DC]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#609BFF]">
                  {storage.watchlist.length + storage.myFavorites.length}
                </span>
              )}
            </button>

            {!inLiveRoom && localDeck === null && (
              <button
                type="button"
                onClick={() => {
                  if (mode === "solo") setMode("couple");
                  setSeedTitle(null);
                  setPinnedTitles([]);
                  setLocalError(null);
                  roomCtrl.clearError();
                  setPlayModalInviteMode(false);
                  setPlayModalManualJoin(false);
                  setPlayModalOpen(true);
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#1D63DC] px-3 py-1.5 text-xs font-bold text-[#FFFFFF] transition-colors hover:bg-[#1752B8] sm:px-3.5"
              >
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Jugar</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-12 sm:px-6 lg:px-10"
      >
        {effectiveError && !playModalOpen ? (
          <div
            role="alert"
            className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-[#EF4444]/15 px-4 py-2.5 text-xs font-medium text-[#FFFFFF]"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#EF4444]" aria-hidden="true" />
              <span>{effectiveError}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                roomCtrl.clearError();
              }}
              className="shrink-0 font-semibold text-[#FFFFFF]/85 hover:text-[#FFFFFF] hover:underline"
            >
              Cerrar
            </button>
          </div>
        ) : soloNotice ? (
          <div
            role="status"
            className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-[#1D63DC]/50 bg-[#0E1422] px-4 py-2.5 text-xs text-[#FFFFFF]"
          >
            <span>{soloNotice}</span>
            <button
              type="button"
              onClick={() => setSoloNotice(null)}
              className="shrink-0 font-semibold text-[#609BFF] hover:underline"
            >
              Cerrar
            </button>
          </div>
        ) : !inLiveRoom &&
          localDeck === null &&
          homeError &&
          !homeLoading &&
          Boolean(homeFeed?.hero) ? (
          <div
            role="alert"
            className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2.5 text-xs text-[#FFFFFF]"
          >
            <span>{homeError}</span>
            <button
              type="button"
              onClick={() => {
                setHomeError(null);
                setHomeRetryNonce((n) => n + 1);
              }}
              className="shrink-0 font-semibold text-[#609BFF] hover:underline"
            >
              Reintentar
            </button>
          </div>
        ) : null}

        {/* 1. ACTIVE 1-PHONE PASS-AND-PLAY GAME */}
        {localDeck !== null ? (
          <Suspense
            fallback={<div className="py-16 text-center text-xs text-[#8E98AE]">Cargando…</div>}
          >
            <LocalGameFlow
              mode={mode}
              region={region}
              selectedPlatforms={selectedPlatforms}
              mediaTypeFilter={mediaTypeFilter}
              groupMood={groupMood}
              maxRuntimeMinutes={maxRuntimeMinutes}
              players={activeLocalPlayers}
              initialDeck={localDeck}
              initialDeckReasons={localDeckReasons}
              excludedIds={storage.watchedIds}
              nightNumber={Math.max(1, storage.totalNights)}
              isInWatchlist={storage.isInWatchlist}
              onToggleWatchlist={storage.toggleWatchlist}
              onRecordNight={storage.recordNight}
              onMarkWatched={storage.markWatched}
              onUnmarkWatched={(id) => storage.toggleWatched(id, false)}
              onExit={() => {
                setLocalDeck(null);
                clearLocalProposals();
              }}
            />
          </Suspense>
        ) : inLiveRoom && roomCtrl.room ? (
          /* 2. ACTIVE MULTI-DEVICE LIVE GAME ROOM */
          <div className="space-y-6 pt-5">
            {!roomCtrl.wsConnected && import.meta.env?.VITE_DISABLE_WS !== "true" && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center justify-center gap-2 rounded-lg border border-[#343A4B] bg-[#0E1015] px-3 py-1.5 text-xs text-[#B4BCCB]"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#609BFF]" aria-hidden="true" />
                <span>Reconectando a la sala en vivo…</span>
              </div>
            )}
            {roomCtrl.room.phase === "lobby" && (
              <section className="mx-auto max-w-4xl space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#222631] pb-4">
                  <div>
                    <span className="text-xs font-semibold text-[#609BFF]">
                      Sala en vivo · Modo {GAME_MODE_META[roomCtrl.room.mode].label}
                    </span>
                    <h2 className="font-editorial mt-0.5 text-3xl font-bold text-[#FFFFFF]">
                      Código {roomCtrl.room.code}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={whatsappInviteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        trackEvent({
                          event: "share_triggered",
                          mode: roomCtrl.room?.mode,
                          channel: "whatsapp_invite",
                        })
                      }
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#1D63DC]/60 bg-[#1D63DC]/18 px-3 py-1.5 text-xs font-semibold text-[#609BFF] transition-colors hover:bg-[#1D63DC]/28"
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Invitar por WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={() => void copyInviteLink(roomCtrl.room!.code)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[#13161D] px-3 py-1.5 text-xs font-semibold text-[#FFFFFF] hover:text-[#609BFF]"
                    >
                      {copiedCode ? (
                        <Check className="h-3.5 w-3.5 text-[#609BFF]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedCode
                        ? "Enlace copiado"
                        : copyFailed
                          ? "No se pudo copiar"
                          : "Copiar enlace"}
                    </button>
                    <button
                      type="button"
                      onClick={roomCtrl.leave}
                      className="min-h-[36px] rounded-md border border-[#222631] bg-[#0E1015] px-3 py-1.5 text-xs font-semibold text-[#B4BCCB] transition-colors hover:border-[#EF4444]/60 hover:text-[#EF4444]"
                    >
                      Salir
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-6 md:grid-cols-[220px_1fr]">
                  <div className="flex flex-col items-center justify-center rounded-xl border border-[#222631] bg-[#0E1015] p-5 text-center">
                    <div className="rounded-lg bg-white p-2.5">
                      <Suspense fallback={<div className="h-[156px] w-[156px]" />}>
                        <QrCodeSvg value={inviteUrl} size={156} />
                      </Suspense>
                    </div>
                    <p className="mt-3 text-xs text-[#8E98AE]">
                      Escanea con otro celular o entra con{" "}
                      <strong className="font-num text-[#FFFFFF]">{roomCtrl.room.code}</strong>
                    </p>
                  </div>

                  <div className="space-y-5">
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-semibold text-[#B4BCCB]">
                        Jugadores en sala ({roomCtrl.room.members.length}/
                        {roomCtrl.room.mode === "couple" ? 2 : 5})
                      </h3>
                      <ul className="divide-y divide-[#222631] border-y border-[#222631]">
                        {roomCtrl.room.members.map((m) => (
                          <li
                            key={m.id}
                            className="flex items-center justify-between px-1 py-2.5 text-xs"
                          >
                            <span className="font-semibold text-[#FFFFFF]">
                              {m.name} {m.id === roomCtrl.memberId ? "(Tú)" : ""}
                            </span>
                            <div className="flex items-center gap-2">
                              {m.has_favorites && (
                                <span className="rounded bg-[#1D63DC]/18 px-2 py-0.5 text-[11px] font-medium text-[#609BFF]">
                                  Favoritas ✓
                                </span>
                              )}
                              {m.has_proposed && (
                                <span className="rounded bg-[#191D27] px-2 py-0.5 text-[11px] font-medium text-[#B4BCCB]">
                                  Propuesta secreta ✓
                                </span>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setPickerState({ kind: "room_proposal" })}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#343A4B] bg-[#0E1015] px-3.5 py-2 text-xs font-medium text-[#FFFFFF] hover:border-[#609BFF] hover:text-[#609BFF]"
                      >
                        <Film className="h-3.5 w-3.5 text-[#609BFF]" aria-hidden="true" />
                        {roomCtrl.myMember?.has_proposed
                          ? "Cambiar mi propuesta anónima"
                          : "Proponer 1 título (anónimo)"}
                      </button>

                      <button
                        type="button"
                        onClick={() => setPickerState({ kind: "my_favorites" })}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#222631] bg-[#0E1015] px-3.5 py-2 text-xs font-medium text-[#B4BCCB] hover:text-[#FFFFFF]"
                      >
                        <Heart className="h-3.5 w-3.5" />
                        Mis favoritas ({storage.myFavorites.length})
                      </button>
                    </div>

                    {roomCtrl.myMember?.is_host && (
                      <div className="rounded-xl border border-[#222631] bg-[#0E1015]">
                        <button
                          type="button"
                          aria-expanded={lobbySettingsOpen}
                          onClick={() => setLobbySettingsOpen((prev) => !prev)}
                          className="flex min-h-[42px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs font-semibold text-[#B4BCCB] hover:text-[#FFFFFF]"
                        >
                          <span className="inline-flex items-center gap-2">
                            <SlidersHorizontal className="h-3.5 w-3.5 text-[#609BFF]" aria-hidden="true" />
                            Ajustes de la sala
                          </span>
                          <ChevronDown
                            className={`h-4 w-4 transition-transform ${lobbySettingsOpen ? "rotate-180" : ""}`}
                            aria-hidden="true"
                          />
                        </button>
                        {lobbySettingsOpen && (
                          <div className="space-y-3 border-t border-[#222631] p-3.5 text-xs">
                            <div className="space-y-1.5">
                              <span className="block text-[11px] font-medium text-[#8E98AE]">Modo</span>
                              <div className="flex flex-wrap gap-1.5">
                                {(["couple", "friends", "family"] as GameMode[]).map((m) => (
                                  <button
                                    key={m}
                                    type="button"
                                    aria-pressed={activeMode === m}
                                    onClick={() => handleSelectMode(m)}
                                    className={`min-h-[34px] rounded-md border px-3 py-1 font-medium ${
                                      activeMode === m
                                        ? "border-[#1D63DC] bg-[#1D63DC]/18 text-[#FFFFFF]"
                                        : "border-[#222631] bg-[#050507] text-[#B4BCCB]"
                                    }`}
                                  >
                                    {GAME_MODE_META[m].label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <span className="block text-[11px] font-medium text-[#8E98AE]">Plataformas</span>
                              <div className="flex flex-wrap gap-1.5">
                                {getPlatformsForRegion(activeRegion).map((plat) => {
                                  const active = activePlatforms.includes(plat);
                                  return (
                                    <button
                                      key={plat}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() => handleTogglePlatform(plat)}
                                      className={`min-h-[32px] rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                                        active
                                          ? "border-[#1D63DC]/60 bg-[#1D63DC]/18 text-[#FFFFFF]"
                                          : "border-[#222631] bg-[#050507] text-[#8E98AE]"
                                      }`}
                                    >
                                      {PLATFORM_LABELS[plat]}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <span className="block text-[11px] font-medium text-[#8E98AE]">Vibra</span>
                              <div className="flex flex-wrap gap-1.5">
                                {ALL_MOODS.map((moodId) => (
                                  <button
                                    key={moodId}
                                    type="button"
                                    aria-pressed={activeMood === moodId}
                                    onClick={() => handleChangeMood(moodId)}
                                    className={`min-h-[32px] rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                                      activeMood === moodId
                                        ? "border-[#1D63DC] bg-[#1D63DC]/18 text-[#FFFFFF]"
                                        : "border-[#222631] bg-[#050507] text-[#B4BCCB]"
                                    }`}
                                  >
                                    {MOOD_LABELS[moodId]}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div className="space-y-1.5">
                                <span className="block text-[11px] font-medium text-[#8E98AE]">Formato</span>
                                <div className="flex flex-wrap gap-1.5">
                                  {(
                                    [
                                      { id: "all", label: "Todo" },
                                      { id: "movie", label: "Películas" },
                                      { id: "tv", label: "Series" },
                                    ] as { id: MediaTypeFilter; label: string }[]
                                  ).map((opt) => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      aria-pressed={activeMediaType === opt.id}
                                      onClick={() => handleChangeMediaType(opt.id)}
                                      className={`min-h-[32px] rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                                        activeMediaType === opt.id
                                          ? "border-[#1D63DC] bg-[#1D63DC]/18 text-[#FFFFFF]"
                                          : "border-[#222631] bg-[#050507] text-[#B4BCCB]"
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              <div className="space-y-1.5">
                                <span className="block text-[11px] font-medium text-[#8E98AE]">Duración máxima</span>
                                <div className="flex flex-wrap gap-1.5">
                                  {[
                                    { label: "Sin límite", value: null },
                                    { label: "< 105 min", value: 105 },
                                    { label: "< 135 min", value: 135 },
                                  ].map((opt) => (
                                    <button
                                      key={opt.label}
                                      type="button"
                                      aria-pressed={activeMaxRuntime === opt.value}
                                      onClick={() => handleChangeMaxRuntime(opt.value)}
                                      className={`min-h-[32px] rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                                        activeMaxRuntime === opt.value
                                          ? "border-[#1D63DC] bg-[#1D63DC]/18 text-[#FFFFFF]"
                                          : "border-[#222631] bg-[#050507] text-[#B4BCCB]"
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="pt-2">
                      {roomCtrl.myMember?.is_host ? (
                        <button
                          type="button"
                          disabled={roomCtrl.loading || roomCtrl.room.members.length < 2}
                          onClick={() => {
                            liveStartTimeRef.current = Date.now();
                            trackEvent({
                              event: "game_started",
                              mode: roomCtrl.room!.mode,
                              device_mode: "live",
                            });
                            void roomCtrl.start();
                          }}
                          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-[#1D63DC] px-6 py-2.5 text-sm font-bold text-[#FFFFFF] transition-colors hover:bg-[#1752B8] disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
                        >
                          {roomCtrl.loading && <Loader2 className="h-4 w-4 animate-spin" />}
                          {roomCtrl.room.members.length < 2
                            ? "Esperando al menos 1 persona más…"
                            : `Empezar partida (${GAME_MODE_META[roomCtrl.room.mode].deckSize} cartas)`}
                        </button>
                      ) : (
                        <p className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-[#222631] bg-[#0E1015] px-4 py-2 text-xs text-[#B4BCCB]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#609BFF]" aria-hidden="true" />
                          <span>Esperando a que el anfitrión inicie la partida…</span>
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            )}

            <Suspense
              fallback={<div className="py-16 text-center text-xs text-[#8E98AE]">Cargando…</div>}
            >
              {(roomCtrl.room.phase === "swiping" || roomCtrl.room.phase === "rescue") && (
                <SwipeDeck
                  mode={roomCtrl.room.mode}
                  deck={roomCtrl.room.deck}
                  deckReasons={roomCtrl.room.deck_reasons}
                  mySwipes={roomCtrl.mySwipes}
                  usedSuperYes={Boolean(roomCtrl.myMember?.used_super_yes)}
                  isRescue={roomCtrl.room.phase === "rescue"}
                  members={roomCtrl.room.members}
                  isHost={Boolean(roomCtrl.myMember?.is_host)}
                  loading={roomCtrl.loading}
                  onSwipe={(tid, act) => {
                    if (act === "seen") storage.markWatched(tid);
                    void roomCtrl.swipe(tid, act);
                  }}
                  onSkipRescue={
                    roomCtrl.room.phase === "rescue" ? () => void roomCtrl.skipRescue() : undefined
                  }
                  onAdvancePhase={() => void roomCtrl.advancePhase()}
                />
              )}

              {roomCtrl.room.phase === "match" &&
                roomCtrl.room.match_title_ids.length > 0 &&
                (() => {
                  const matchedItem =
                    roomCtrl.room!.deck.find((c) => c.id === roomCtrl.room!.match_title_ids[0]) ??
                    roomCtrl.room!.deck[0];
                  if (!matchedItem) return null;
                  return (
                    <MatchOverlay
                      matchedTitle={matchedItem}
                      loading={roomCtrl.loading}
                      onAccept={() =>
                        void roomCtrl.matchAction("accept", roomCtrl.room!.match_title_ids[0])
                      }
                      onContinue={() => void roomCtrl.matchAction("continue")}
                    />
                  );
                })()}

              {(roomCtrl.room.phase === "veto" ||
                roomCtrl.room.phase === "final_vote" ||
                roomCtrl.room.phase === "roulette") && (
                <FinalStage
                  phase={roomCtrl.room.phase}
                  finalists={roomCtrl.room.finalists}
                  tiedIds={roomCtrl.room.tied_title_ids}
                  members={roomCtrl.room.members}
                  mySubmitted={
                    roomCtrl.room.phase === "veto"
                      ? Boolean(roomCtrl.myMember?.has_vetoed)
                      : roomCtrl.room.phase === "final_vote"
                        ? Boolean(roomCtrl.myMember?.has_voted)
                        : false
                  }
                  isHost={Boolean(roomCtrl.myMember?.is_host)}
                  loading={roomCtrl.loading}
                  onVeto={(tid) => void roomCtrl.veto(tid)}
                  onVote={(tid) => void roomCtrl.vote(tid)}
                  onSpinRoulette={() => void roomCtrl.spinRoulette()}
                  onAdvancePhase={() => void roomCtrl.advancePhase()}
                />
              )}

              {roomCtrl.room.phase === "reveal" && roomCtrl.room.reveal && (
                <RevealCard
                  reveal={roomCtrl.room.reveal}
                  mode={roomCtrl.room.mode}
                  nightNumber={Math.max(1, storage.totalNights)}
                  playerNames={roomCtrl.room.members.map((m) => m.name)}
                  finalists={roomCtrl.room.finalists}
                  deckReasons={roomCtrl.room.deck_reasons}
                  savedToWatchlist={storage.isInWatchlist(roomCtrl.room.reveal.winner.id)}
                  isInWatchlist={storage.isInWatchlist}
                  onToggleWatchlist={storage.toggleWatchlist}
                  onPlayAgain={() => void roomCtrl.restart()}
                  onExit={roomCtrl.leave}
                />
              )}
            </Suspense>
          </div>
        ) : (
          /* 3. CINEMATIC HOME FEED — APPLE TV / MUBI MINIMALISM */
          <HomeFeed
            feed={homeFeed}
            loading={homeLoading}
            favoriteIds={favoriteIds}
            watchlistIds={watchlistIds}
            watchedIds={watchedIdSet}
            watchlist={storage.watchlist}
            region={region}
            selectedPlatforms={selectedPlatforms}
            activeMood={groupMood}
            mediaTypeFilter={mediaTypeFilter}
            soloLoading={soloLoading}
            localLoading={localLoading}
            homeError={homeError}
            nightCount={storage.totalNights}
            lastWinnerTitle={storage.history[0]?.winnerTitle}
            onSelectTitle={(item) => {
              setSoloReason(null);
              setDetailItem(item);
            }}
            onToggleFavorite={storage.toggleFavorite}
            onToggleWatchlist={storage.toggleWatchlist}
            onOpenPlayModal={(seed) => {
              if (mode === "solo") setMode("couple");
              setSeedTitle(seed ?? null);
              setPinnedTitles([]);
              setLocalError(null);
              roomCtrl.clearError();
              setSoloNotice(null);
              setPlayModalInviteMode(false);
              setPlayModalManualJoin(false);
              setPlayModalOpen(true);
            }}
            onOpenPlayModalWithList={(items) => {
              if (mode === "solo") setMode("couple");
              setSeedTitle(null);
              setPinnedTitles(items);
              setLocalError(null);
              roomCtrl.clearError();
              setSoloNotice(null);
              setPlayModalInviteMode(false);
              setPlayModalManualJoin(false);
              setPlayModalOpen(true);
            }}
            onStartSoloGame={() => {
              setSeedTitle(null);
              setPinnedTitles([]);
              void handleStartLocalGame({ modeOverride: "solo", clearSeedAndPinned: true });
            }}
            onSoloPick={() => void handleSoloPick()}
            onOpenDnaDrawer={() => setWatchlistOpen(true)}
            onTogglePlatform={handleTogglePlatform}
            onSelectAllPlatforms={() => {
              setLocalError(null);
              roomCtrl.clearError();
              setSoloNotice(null);
              setSelectedPlatforms(getPlatformsForRegion(region));
            }}
            onRetryHome={() => {
              setHomeError(null);
              setHomeRetryNonce((n) => n + 1);
            }}
            onResetDiscoveryFilters={() => {
              setLocalError(null);
              roomCtrl.clearError();
              setSoloNotice(null);
              setGroupMood("any");
              setMediaTypeFilter("all");
            }}
            onChangeMood={handleChangeMood}
            onChangeMediaType={handleChangeMediaType}
            onOpenJoinWithCode={(code) => {
              setJoinCodeInput(code.trim().toUpperCase());
              setSeedTitle(null);
              setPinnedTitles([]);
              setLocalError(null);
              roomCtrl.clearError();
              setSoloNotice(null);
              setPlayModalInviteMode(true);
              setPlayModalManualJoin(true);
              setPlayModalOpen(true);
            }}
          />
        )}
      </main>

      <footer className="border-t border-[#222631] bg-[#050507]">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col items-center gap-4 px-4 py-8 sm:px-6 lg:px-10">
          <div className="flex flex-col items-center justify-center gap-2.5 sm:flex-row sm:gap-3.5">
            <span className="text-[11px] font-medium tracking-[0.14em] text-[#8E98AE] uppercase">
              Powered by
            </span>
            <img
              src="/codigo-del-norte.png"
              alt="Código del Norte"
              width={190}
              height={78}
              loading="lazy"
              className="h-8 w-auto opacity-85 transition-opacity duration-150 hover:opacity-100 sm:h-9"
            />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-[11px] text-[#8E98AE]">
            <span>This product uses the TMDB API but is not endorsed or certified by TMDB.</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span>Disponibilidad de streaming vía JustWatch</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <button
              type="button"
              onClick={() => setLegalOpen(true)}
              className="font-semibold text-[#609BFF] hover:underline"
            >
              Privacidad y créditos
            </button>
          </div>
        </div>
      </footer>

      {/* LAZY-LOADED MODALS & DRAWERS */}
      <Suspense fallback={null}>
        {detailItem && (
          <TitleDetailModal
            item={detailItem}
            isFavorite={favoriteIds.has(detailItem.id)}
            isSaved={watchlistIds.has(detailItem.id)}
            isWatched={storage.isWatched(detailItem.id)}
            soloReason={soloReason}
            soloLoading={soloLoading}
            onToggleFavorite={storage.toggleFavorite}
            onToggleWatchlist={storage.toggleWatchlist}
            onSetWatched={(item, seen) => storage.toggleWatched(item.id, seen)}
            onStartSalaWithVibe={(item) => {
              if (mode === "solo") setMode("couple");
              setDetailItem(null);
              setSoloReason(null);
              setSeedTitle(item);
              setPinnedTitles([]);
              setLocalError(null);
              roomCtrl.clearError();
              setPlayModalInviteMode(false);
              setPlayModalManualJoin(false);
              setPlayModalOpen(true);
            }}
            onAnotherSoloPick={soloReason ? () => void handleSoloPick() : undefined}
            onClose={() => {
              setDetailItem(null);
              setSoloReason(null);
            }}
          />
        )}

        {playModalOpen && (
          <PlayRoomModal
            mode={mode}
            region={region}
            selectedPlatforms={selectedPlatforms}
            mediaTypeFilter={mediaTypeFilter}
            groupMood={groupMood}
            maxRuntimeMinutes={maxRuntimeMinutes}
            seedTitle={seedTitle}
            pinnedTitles={pinnedTitles}
            inviteMode={playModalInviteMode}
            manualJoin={playModalManualJoin}
            myName={storage.myName}
            joinCodeInput={joinCodeInput}
            localPlayers={localPlayers}
            roomLoading={roomCtrl.loading}
            localLoading={localLoading}
            errorMessage={effectiveError}
            onSelectMode={handleSelectMode}
            onTogglePlatform={handleTogglePlatform}
            onChangeMood={handleChangeMood}
            onChangeMediaType={handleChangeMediaType}
            onChangeMaxRuntime={handleChangeMaxRuntime}
            onChangeMyName={storage.setMyName}
            onChangeJoinCode={setJoinCodeInput}
            onCreateRoom={() => void handleCreateLiveRoom()}
            onJoinRoom={() => void handleJoinLiveRoom()}
            onUpdateLocalPlayers={setLocalPlayers}
            onPickLocalFavorites={(idx) => setPickerState({ kind: "local_favorites", playerIdx: idx })}
            onPickLocalProposal={(idx) => setPickerState({ kind: "local_proposal", playerIdx: idx })}
            onStartLocalGame={() => void handleStartLocalGame()}
            onClearSeed={() => setSeedTitle(null)}
            onClearPinned={() => setPinnedTitles([])}
            onClearError={() => {
              setLocalError(null);
              roomCtrl.clearError();
            }}
            onClose={() => {
              setPlayModalOpen(false);
              setPlayModalInviteMode(false);
              setPlayModalManualJoin(false);
              setSeedTitle(null);
              setPinnedTitles([]);
              setLocalError(null);
              roomCtrl.clearError();
            }}
          />
        )}

        {pickerState && (
          <TitlePickerModal
            title={
              pickerState.kind === "browse_search"
                ? "Buscar en Kinori"
                : pickerState.kind === "my_favorites"
                  ? "Tus favoritas"
                  : pickerState.kind === "local_favorites"
                    ? mode === "solo" ||
                      !localPlayers[pickerState.playerIdx]?.name?.trim() ||
                      localPlayers[pickerState.playerIdx]?.name?.trim() === "Tú"
                      ? "Tus favoritas"
                      : `Favoritos de ${localPlayers[pickerState.playerIdx]?.name}`
                    : "Proponer 1 título (anónimo)"
            }
            subtitle={
              pickerState.kind === "browse_search"
                ? "Elige cualquier película o serie para ver su ficha, guardarla o armar una Sala."
                : pickerState.kind === "my_favorites" || pickerState.kind === "local_favorites"
                  ? pickerState.kind === "local_favorites" && mode === "solo"
                    ? "Alimentan tus recomendaciones y afinan tu mazo Solo."
                    : "Alimentan tus recomendaciones individuales y afinan el mazo en pareja."
                  : "Se mezcla en el mazo sin decir quién lo eligió hasta la tarjeta final."
            }
            instantSelect={pickerState.kind === "browse_search"}
            region={activeRegion}
            maxSelections={
              pickerState.kind === "browse_search" ||
              pickerState.kind === "room_proposal" ||
              pickerState.kind === "local_proposal"
                ? 1
                : pickerState.kind === "my_favorites" ||
                    (pickerState.kind === "local_favorites" && pickerState.playerIdx === 0)
                  ? 12
                  : 6
            }
            selected={
              pickerState.kind === "my_favorites"
                ? storage.myFavorites
                : pickerState.kind === "local_favorites"
                  ? localPlayers[pickerState.playerIdx]?.favorites ?? []
                  : pickerState.kind === "local_proposal" &&
                      localPlayers[pickerState.playerIdx]?.proposal
                    ? [localPlayers[pickerState.playerIdx].proposal!]
                    : []
            }
            onConfirm={(items) => {
              setLocalError(null);
              roomCtrl.clearError();
              setSoloNotice(null);
              if (pickerState.kind === "browse_search") {
                if (items[0]) {
                  setSoloReason(null);
                  setDetailItem(items[0]);
                }
              } else if (pickerState.kind === "my_favorites") {
                storage.setMyFavorites(items);
                if (inLiveRoom) {
                  void roomCtrl.syncFavorites(items.slice(0, 3).map((i) => i.id));
                }
              } else if (pickerState.kind === "room_proposal") {
                if (items[0]) void roomCtrl.propose(items[0].id);
              } else if (pickerState.kind === "local_favorites") {
                setLocalPlayers((prev) =>
                  prev.map((p, i) => (i === pickerState.playerIdx ? { ...p, favorites: items } : p))
                );
                if (pickerState.playerIdx === 0) storage.setMyFavorites(items);
              } else if (pickerState.kind === "local_proposal") {
                setLocalPlayers((prev) =>
                  prev.map((p, i) =>
                    i === pickerState.playerIdx ? { ...p, proposal: items[0] ?? null } : p
                  )
                );
              }
            }}
            onClose={() => {
              const returnToWatchlist =
                pickerState.kind === "my_favorites" && Boolean(pickerState.returnToWatchlist);
              setPickerState(null);
              if (returnToWatchlist) {
                setWatchlistOpen(true);
              }
            }}
          />
        )}

        {watchlistOpen && (
          <WatchlistDrawer
            myFavorites={storage.myFavorites}
            watchlist={storage.watchlist}
            history={storage.history}
            watchedCount={storage.watchedIds.length}
            authConfigured={auth.authConfigured}
            userEmail={auth.user?.email ?? null}
            syncStatus={syncStatus}
            onOpenAuth={() => {
              setWatchlistOpen(false);
              setAuthModalOpen(true);
            }}
            onSignOut={() => void auth.signOut()}
            onEditFavorites={() => {
              setWatchlistOpen(false);
              setPickerState({ kind: "my_favorites", returnToWatchlist: true });
            }}
            onRemoveWatchlist={storage.toggleWatchlist}
            onClearWatched={storage.clearWatched}
            onClose={() => setWatchlistOpen(false)}
          />
        )}

        {authModalOpen && (
          <AuthModal
            onSignIn={auth.signInWithPassword}
            onSignUp={auth.signUpWithPassword}
            onClose={() => setAuthModalOpen(false)}
          />
        )}

        {legalOpen && (
          <LegalModal
            userEmail={auth.user?.email ?? null}
            onDeleteAccount={auth.user ? auth.deleteAccount : undefined}
            onClose={() => setLegalOpen(false)}
          />
        )}
      </Suspense>
    </div>
  );
}
