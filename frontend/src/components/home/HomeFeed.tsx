import {
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Dices,
  Heart,
  ListVideo,
  Loader2,
  Play,
  SlidersHorizontal,
  Star,
  Ticket,
  User,
  Users,
} from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import type { HomeFeedResponse } from "../../api/homeClient";
import {
  ALL_MOODS,
  PLATFORM_LABELS,
  getPlatformsForRegion,
  type MediaTypeFilter,
  type MoodId,
  type PlatformId,
  type RegionCode,
  type TitleItem,
} from "../../types";
import { isSafePosterUrl } from "../../utils/urlSafety";
import { PlatformIcon } from "../PlatformIcon";
import { Poster } from "../Poster";
import { PosterCarouselRow } from "./PosterCarouselRow";

const HERO_AUTO_INTERVAL_MS = 6500;

const HOME_MOOD_LABELS: Record<MoodId, string> = {
  any: "Para hoy",
  light: "Ligera",
  tense: "Tensa",
  thoughtful: "Para pensar",
  epic: "Épica",
  nostalgic: "Clásico",
};

const MEDIA_TYPE_OPTIONS: { id: MediaTypeFilter; label: string }[] = [
  { id: "all", label: "Todo" },
  { id: "movie", label: "Películas" },
  { id: "tv", label: "Series" },
];

interface HomeFeedProps {
  feed: HomeFeedResponse | null;
  loading: boolean;
  favoriteIds: Set<string>;
  watchlistIds: Set<string>;
  watchedIds?: Set<string>;
  watchlist?: TitleItem[];
  region?: RegionCode;
  selectedPlatforms?: PlatformId[];
  activeMood?: MoodId;
  mediaTypeFilter?: MediaTypeFilter;
  soloLoading: boolean;
  localLoading?: boolean;
  homeError?: string | null;
  nightCount: number;
  lastWinnerTitle?: string;
  onSelectTitle: (item: TitleItem) => void;
  onToggleFavorite: (item: TitleItem) => void;
  onToggleWatchlist: (item: TitleItem) => void;
  onOpenPlayModal: (seed?: TitleItem | null) => void;
  onOpenPlayModalWithList?: (items: TitleItem[]) => void;
  onStartSoloGame?: () => void;
  onSoloPick: () => void;
  onOpenDnaDrawer: () => void;
  onTogglePlatform?: (plat: PlatformId) => void;
  onSelectAllPlatforms?: () => void;
  onRetryHome?: () => void;
  onResetDiscoveryFilters?: () => void;
  onChangeMood?: (mood: MoodId) => void;
  onChangeMediaType?: (mt: MediaTypeFilter) => void;
  onOpenJoinWithCode?: (code: string) => void;
}

export function HomeFeed({
  feed,
  loading,
  favoriteIds,
  watchlistIds,
  watchedIds,
  watchlist = [],
  region = "MX",
  selectedPlatforms = [],
  activeMood = "any",
  mediaTypeFilter = "all",
  soloLoading,
  localLoading = false,
  homeError = null,
  nightCount,
  lastWinnerTitle,
  onSelectTitle,
  onToggleFavorite,
  onToggleWatchlist,
  onOpenPlayModal,
  onOpenPlayModalWithList,
  onStartSoloGame,
  onSoloPick,
  onOpenDnaDrawer,
  onTogglePlatform,
  onSelectAllPlatforms,
  onRetryHome,
  onResetDiscoveryFilters,
  onChangeMood,
  onChangeMediaType,
  onOpenJoinWithCode,
}: HomeFeedProps) {
  const heroes = useMemo(() => {
    if (feed?.heroes && feed.heroes.length > 0) return feed.heroes;
    return feed?.hero ? [feed.hero] : [];
  }, [feed]);
  const dnaStarterPicks = feed?.dna_starter_picks ?? [];
  const firstHeroId = heroes[0]?.id ?? "";

  const [heroIndex, setHeroIndex] = useState(0);
  const [heroDirection, setHeroDirection] = useState<1 | -1>(1);
  const [heroPaused, setHeroPaused] = useState(false);
  const [platformsOpen, setPlatformsOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const platformsWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setHeroIndex(0);
    setHeroDirection(1);
  }, [firstHeroId]);

  useEffect(() => {
    if (heroes.length <= 1 || heroPaused) return undefined;
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      (window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
        window.matchMedia("(hover: none) and (pointer: coarse)").matches)
    ) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      setHeroDirection(1);
      setHeroIndex((prev) => (prev + 1) % heroes.length);
    }, HERO_AUTO_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [heroes.length, heroPaused, heroIndex]);

  useEffect(() => {
    if (!platformsOpen) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      if (
        platformsWrapRef.current &&
        !platformsWrapRef.current.contains(event.target as Node)
      ) {
        setPlatformsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPlatformsOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [platformsOpen]);

  const safeIndex = heroes.length > 0 ? heroIndex % heroes.length : 0;
  const activeHero = heroes[safeIndex] ?? null;
  const heroHasSafeBackdrop = Boolean(activeHero && isSafePosterUrl(activeHero.poster_url));
  const regionPlatforms = getPlatformsForRegion(region);
  const activePlatformSet = useMemo(() => new Set(selectedPlatforms), [selectedPlatforms]);
  const isRefreshing = loading && Boolean(activeHero);

  const cycleHero = (delta: -1 | 1) => {
    if (heroes.length <= 1) return;
    setHeroDirection(delta);
    setHeroIndex((prev) => (prev + delta + heroes.length) % heroes.length);
  };

  const handleJoinSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!cleaned) return;
    if (onOpenJoinWithCode) {
      onOpenJoinWithCode(cleaned);
    } else {
      onOpenPlayModal(null);
    }
    setJoinOpen(false);
    setJoinCode("");
  };

  return (
    <div className="space-y-8 pt-5 pb-8">
      {/* 1. ROTATING CINEMATIC HERO STAGE */}
      {loading && !activeHero ? (
        <div className="space-y-8" aria-busy="true" aria-label="Cargando portada">
          <div className="poster-shimmer h-[300px] w-full rounded-2xl border border-[#222631] sm:h-[360px]" />
          {[0, 1].map((rowIdx) => (
            <div key={`skel-row-${rowIdx}`} className="space-y-3">
              <div className="poster-shimmer h-5 w-48 rounded-md" />
              <div className="flex gap-3.5 overflow-hidden">
                {[0, 1, 2, 3, 4].map((cardIdx) => (
                  <div
                    key={`skel-card-${rowIdx}-${cardIdx}`}
                    className="poster-shimmer aspect-[2/3] w-[140px] shrink-0 rounded-lg border border-[#222631] sm:w-[168px]"
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : activeHero ? (
        <section
          aria-label="Destacado de hoy"
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          onTouchStart={() => setHeroPaused(true)}
          onFocusCapture={() => setHeroPaused(true)}
          onBlurCapture={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setHeroPaused(false);
            }
          }}
          className="premiere-stage relative overflow-hidden rounded-2xl border border-[#222631] p-4 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-20 before:h-px before:bg-gradient-to-r before:from-transparent before:via-white/15 before:to-transparent sm:p-8 lg:p-10"
        >
          {/* Atmospheric blurred poster backdrop */}
          {heroHasSafeBackdrop && (
            <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
              <img
                key={`bg-${activeHero.id}`}
                src={activeHero.poster_url}
                alt=""
                referrerPolicy="no-referrer"
                className="animate-hero-backdrop h-full w-full scale-110 object-cover opacity-22 blur-3xl"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#050507]/95 via-[#090B10]/85 to-[#050507]/75" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#050507] via-transparent to-[#050507]/40" />
            </div>
          )}

          {/* Compact mobile layout (< md): side-by-side poster + title/meta above the fold */}
          <div
            key={activeHero.id}
            className={`${heroDirection >= 0 ? "animate-hero-next" : "animate-hero-prev"} relative z-10 grid grid-cols-[96px_1fr] items-start gap-x-4 gap-y-3 sm:grid-cols-[112px_1fr] md:grid-cols-[200px_1fr] md:items-center md:gap-x-7 md:gap-y-4 lg:grid-cols-[230px_1fr] lg:gap-x-10`}
          >
            <button
              type="button"
              onClick={() => onSelectTitle(activeHero)}
              className="sala-press group relative w-24 shrink-0 overflow-hidden rounded-lg text-left shadow-[0_24px_48px_-20px_rgba(0,0,0,0.9)] ring-1 ring-white/10 transition-all duration-300 ease-[var(--ease-out-console)] hover:ring-white/25 sm:w-28 md:row-span-2 md:w-full"
            >
              <div className="transition-transform duration-300 ease-[var(--ease-out-console)] group-hover:scale-[1.03]">
                <Poster item={activeHero} />
              </div>
            </button>

            <div className="min-w-0 space-y-2 md:space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-full bg-[#1D63DC]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#609BFF] md:px-3 md:py-1">
                    {activeMood !== "any"
                      ? `Destacado · ${HOME_MOOD_LABELS[activeMood]}`
                      : "Destacado de hoy"}
                  </span>
                  {nightCount > 0 && lastWinnerTitle && (
                    <button
                      type="button"
                      onClick={onOpenDnaDrawer}
                      className="hidden text-xs text-[#8E98AE] transition-colors hover:text-[#FFFFFF] sm:inline"
                    >
                      Noche #{nightCount + 1} · Última: {lastWinnerTitle}
                    </button>
                  )}
                </div>

                {heroes.length > 1 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Destacado anterior"
                      onClick={() => cycleHero(-1)}
                      className="sala-press inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#343A4B] bg-[#0E1015]/80 text-[#B4BCCB] hover:border-[#1D63DC]/60 hover:text-[#FFFFFF]"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Siguiente destacado"
                      onClick={() => cycleHero(1)}
                      className="sala-press inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#343A4B] bg-[#0E1015]/80 text-[#B4BCCB] hover:border-[#1D63DC]/60 hover:text-[#FFFFFF]"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>

              <div>
                <h2 className="font-editorial text-2xl leading-[1.08] font-extrabold text-[#FFFFFF] sm:text-3xl md:text-4xl lg:text-5xl">
                  {activeHero.title}
                </h2>
                <p className="font-num mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#B4BCCB] md:mt-2 md:gap-x-3 md:text-xs">
                  <span>{activeHero.year}</span>
                  <span>·</span>
                  <span>{activeHero.media_type === "movie" ? "Película" : "Serie"}</span>
                  <span>·</span>
                  <span>
                    {activeHero.runtime_minutes} {activeHero.media_type === "tv" ? "min/ep" : "min"}
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#609BFF]">
                    <Star className="h-3 w-3 fill-[#609BFF] md:h-3.5 md:w-3.5" />
                    {activeHero.rating.toFixed(1)}
                  </span>
                  <span className="hidden text-[#8E98AE] sm:inline">
                    {activeHero.genres.slice(0, 3).join(", ")}
                  </span>
                </p>
              </div>
            </div>

            <div className="col-span-2 space-y-3 md:col-span-1 md:col-start-2 md:space-y-4">
              <p className="max-w-2xl text-pretty text-xs leading-relaxed text-[#B4BCCB] line-clamp-2 md:text-sm md:line-clamp-3">
                {activeHero.overview}
              </p>

              {activeHero.platforms_mx.length > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                  {activeHero.platforms_mx.slice(0, 4).map((plat) => (
                    <span
                      key={plat}
                      translate="no"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FFFFFF]"
                    >
                      <PlatformIcon platform={plat} size="sm" />
                      {PLATFORM_LABELS[plat]}
                    </span>
                  ))}
                </div>
              )}

              {/* Title-focused Hero CTAs (unique labels vs Quick-Decide strip & TitleDetailModal) */}
              <div className="flex flex-wrap items-center gap-2 pt-1 md:gap-2.5 md:pt-2">
                <button
                  type="button"
                  onClick={() => onOpenPlayModal(activeHero)}
                  className="sala-press inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#1D63DC] px-4 py-2.5 text-xs font-bold text-[#FFFFFF] shadow-[0_8px_24px_-8px_rgba(29,99,220,0.45)] hover:bg-[#1752B8] sm:px-5"
                >
                  <Clapperboard className="h-4 w-4" aria-hidden="true" />
                  Jugar con esta vibra
                </button>

                <button
                  type="button"
                  onClick={() => onSelectTitle(activeHero)}
                  className="sala-press inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#343A4B] bg-[#0E1015]/80 px-3.5 py-2.5 text-xs font-semibold text-[#FFFFFF] hover:border-[#1D63DC] sm:px-4"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Ver ficha
                </button>

                <button
                  type="button"
                  aria-label={
                    watchlistIds.has(activeHero.id) ? "Quitar de Por ver" : "Guardar en Por ver"
                  }
                  onClick={() => onToggleWatchlist(activeHero)}
                  className={`sala-press inline-flex min-h-[44px] items-center justify-center rounded-md border px-3 py-2.5 text-xs ${
                    watchlistIds.has(activeHero.id)
                      ? "border-[#1D63DC]/60 bg-[#1D63DC]/18 text-[#609BFF]"
                      : "border-[#222631] bg-[#0E1015]/80 text-[#B4BCCB] hover:text-[#FFFFFF]"
                  }`}
                >
                  {watchlistIds.has(activeHero.id) ? (
                    <BookmarkCheck key="hero-bm-on" className="animate-heart-pop h-4 w-4" />
                  ) : (
                    <Bookmark className="h-4 w-4" />
                  )}
                </button>

                <button
                  type="button"
                  aria-label={
                    favoriteIds.has(activeHero.id)
                      ? `Quitar ${activeHero.title} de favoritas`
                      : `Me encanta ${activeHero.title}`
                  }
                  onClick={() => onToggleFavorite(activeHero)}
                  className={`sala-press inline-flex min-h-[44px] items-center justify-center rounded-md border px-3 py-2.5 text-xs ${
                    favoriteIds.has(activeHero.id)
                      ? "border-[#1D63DC]/60 bg-[#1D63DC]/18 text-[#609BFF]"
                      : "border-[#222631] bg-[#0E1015]/80 text-[#B4BCCB] hover:text-[#FFFFFF]"
                  }`}
                >
                  <Heart
                    key={favoriteIds.has(activeHero.id) ? "hero-fav-on" : "hero-fav-off"}
                    className={`h-4 w-4 ${favoriteIds.has(activeHero.id) ? "animate-heart-pop fill-current" : ""}`}
                  />
                </button>
              </div>

              {/* Hero progress bars with generous 36px touch hit targets */}
              {heroes.length > 1 && (
                <div className="flex items-center gap-1 pt-0.5 md:pt-1" role="tablist" aria-label="Destacados">
                  {heroes.map((item, idx) => {
                    const isActive = idx === safeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        aria-label={`Ver destacado ${idx + 1}: ${item.title}`}
                        onClick={() => {
                          setHeroDirection(idx >= safeIndex ? 1 : -1);
                          setHeroIndex(idx);
                        }}
                        className="flex min-h-[36px] items-center py-3 px-0.5"
                      >
                        <span
                          className={`relative block h-1 overflow-hidden rounded-full transition-all duration-300 ease-[var(--ease-out-console)] ${
                            isActive
                              ? "w-10 bg-[#343A4B]"
                              : "w-4 bg-[#343A4B] hover:bg-[#8E98AE]"
                          }`}
                        >
                          {isActive && (
                            <span
                              key={`prog-${activeHero.id}-${safeIndex}`}
                              style={{ animationPlayState: heroPaused ? "paused" : "running" }}
                              className="animate-hero-progress block h-full w-full rounded-full bg-[#609BFF]"
                            />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      ) : homeError && !activeHero ? (
        <section
          aria-label="Error al cargar portada"
          role="alert"
          className="rounded-2xl border border-[#EF4444]/40 bg-[#0E1015] p-6 text-center sm:p-10"
        >
          <h2 className="font-editorial text-xl font-bold text-[#FFFFFF] sm:text-2xl">
            No pudimos cargar el catálogo
          </h2>
          <p className="mx-auto mt-2 max-w-md text-xs text-[#B4BCCB] sm:text-sm">
            {homeError}
          </p>
          {onRetryHome && (
            <button
              type="button"
              onClick={onRetryHome}
              className="sala-press mt-4 inline-flex min-h-[42px] items-center justify-center rounded-md bg-[#1D63DC] px-5 py-2 text-xs font-bold text-[#FFFFFF] hover:bg-[#1752B8]"
            >
              Reintentar
            </button>
          )}
        </section>
      ) : (feed?.rows?.length ?? 0) === 0 ? (
        <section
          aria-label="Sin títulos disponibles"
          className="rounded-2xl border border-[#222631] bg-[#0E1015] p-6 text-center sm:p-10"
        >
          <h2 className="font-editorial text-xl font-bold text-[#FFFFFF] sm:text-2xl">
            No hay títulos para mostrar con estos filtros
          </h2>
          {selectedPlatforms.length >= regionPlatforms.length ? (
            <>
              <p className="mx-auto mt-2 max-w-md text-xs text-[#8E98AE] sm:text-sm">
                No encontramos títulos para esta combinación de vibra y formato con todas tus plataformas activas.
              </p>
              {onResetDiscoveryFilters && (activeMood !== "any" || mediaTypeFilter !== "all") && (
                <button
                  type="button"
                  onClick={onResetDiscoveryFilters}
                  className="sala-press mt-4 inline-flex min-h-[42px] items-center justify-center rounded-md bg-[#1D63DC] px-5 py-2 text-xs font-bold text-[#FFFFFF] hover:bg-[#1752B8]"
                >
                  Ver todo el catálogo
                </button>
              )}
            </>
          ) : (
            <>
              <p className="mx-auto mt-2 max-w-md text-xs text-[#8E98AE] sm:text-sm">
                Prueba activar más plataformas o cambiar la vibra y el formato para explorar el catálogo.
              </p>
              {onSelectAllPlatforms && (
                <button
                  type="button"
                  onClick={onSelectAllPlatforms}
                  className="sala-press mt-4 inline-flex min-h-[42px] items-center justify-center rounded-md bg-[#1D63DC] px-5 py-2 text-xs font-bold text-[#FFFFFF] hover:bg-[#1752B8]"
                >
                  Activar todas las plataformas
                </button>
              )}
            </>
          )}
        </section>
      ) : null}

      {/* 2. UNIFIED EDITORIAL QUICK-DECIDE BAR */}
      <section
        aria-label="Accesos rápidos"
        className="grid grid-cols-1 divide-y divide-[#222631] overflow-hidden rounded-xl border border-[#222631] bg-[#0E1015] md:grid-cols-2 md:divide-x md:divide-y-0 lg:grid-cols-4"
      >
        <button
          type="button"
          disabled={localLoading || soloLoading}
          onClick={() => (onStartSoloGame ? onStartSoloGame() : onOpenPlayModal(null))}
          className="sala-press group flex min-h-[64px] items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-[#13161D] disabled:opacity-60"
        >
          <span className="flex min-w-0 items-center gap-3">
            {localLoading ? (
              <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[#609BFF]" aria-hidden="true" />
            ) : (
              <User className="h-5 w-5 shrink-0 text-[#609BFF]" aria-hidden="true" />
            )}
            <span className="min-w-0">
              <span className="block text-sm font-bold text-[#FFFFFF]">Jugar Solo</span>
              <span className="block truncate text-xs text-[#8E98AE]">
                Mazo de 8 cartas para ti · ~45 s
              </span>
            </span>
          </span>
          <ChevronRight
            className="h-4 w-4 shrink-0 text-[#8E98AE] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#609BFF]"
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          onClick={() => onOpenPlayModal(null)}
          className="sala-press group flex min-h-[64px] items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-[#13161D]"
        >
          <span className="flex min-w-0 items-center gap-3">
            <Users className="h-5 w-5 shrink-0 text-[#609BFF]" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block text-sm font-bold text-[#FFFFFF]">Jugar en Sala</span>
              <span className="block truncate text-xs text-[#8E98AE]">
                Pareja o grupo · local o en vivo
              </span>
            </span>
          </span>
          <ChevronRight
            className="h-4 w-4 shrink-0 text-[#8E98AE] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#609BFF]"
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          disabled={soloLoading || localLoading}
          onClick={onSoloPick}
          className="sala-press group flex min-h-[64px] items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-[#13161D] disabled:opacity-60"
        >
          <span className="flex min-w-0 items-center gap-3">
            <Dices
              className={`h-5 w-5 shrink-0 text-[#FFFFFF] ${soloLoading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span className="min-w-0">
              <span className="block text-sm font-bold text-[#FFFFFF]">Elige por mí</span>
              <span className="block truncate text-xs text-[#8E98AE]">
                {activeMood !== "any"
                  ? `1 recomendación · vibra ${HOME_MOOD_LABELS[activeMood].toLowerCase()}`
                  : "1 recomendación al instante"}
              </span>
            </span>
          </span>
          <ChevronRight
            className="h-4 w-4 shrink-0 text-[#8E98AE] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#FFFFFF]"
            aria-hidden="true"
          />
        </button>

        {joinOpen ? (
          <form
            onSubmit={handleJoinSubmit}
            className="animate-panel-reveal flex min-h-[64px] items-center gap-2 bg-[#13161D] px-3.5 py-2.5"
          >
            <div className="relative flex min-w-0 flex-1 items-center">
              <input
                type="text"
                value={joinCode}
                autoFocus
                maxLength={6}
                aria-label="Código de sala"
                placeholder="ABC123"
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setJoinOpen(false);
                    setJoinCode("");
                  }
                }}
                className="font-code min-w-0 flex-1 rounded-md border border-[#343A4B] bg-[#050507] py-2 pr-10 pl-3 text-xs font-semibold tracking-widest text-[#FFFFFF] uppercase placeholder:text-[#8E98AE]"
              />
              <span
                aria-hidden="true"
                className="font-num pointer-events-none absolute right-2.5 text-[10px] text-[#8E98AE]"
              >
                {joinCode.length}/6
              </span>
            </div>
            <button
              type="submit"
              disabled={!joinCode.trim()}
              className="sala-press inline-flex min-h-[38px] shrink-0 items-center rounded-md bg-[#1D63DC] px-3.5 py-2 text-xs font-bold text-[#FFFFFF] hover:bg-[#1752B8] disabled:opacity-45"
            >
              Entrar
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setJoinOpen(true)}
            className="sala-press group flex min-h-[64px] items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-[#13161D]"
          >
            <span className="flex min-w-0 items-center gap-3">
              <Ticket className="h-5 w-5 shrink-0 text-[#B4BCCB]" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-sm font-bold text-[#FFFFFF]">Unirme con código</span>
                <span className="block truncate text-xs text-[#8E98AE]">
                  Entra a una sala en vivo
                </span>
              </span>
            </span>
            <ChevronRight
              className="h-4 w-4 shrink-0 text-[#8E98AE] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#FFFFFF]"
              aria-hidden="true"
            />
          </button>
        )}
      </section>

      {/* 3. LIGHTWEIGHT EDITORIAL DISCOVERY BAR */}
      <section
        aria-label="Explorar por vibra y formato"
        className="relative flex flex-col gap-3 border-b border-[#222631] pb-4 lg:flex-row lg:items-center lg:justify-between"
      >
        {/* Vibe chips */}
        <div className="relative min-w-0">
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 pr-6 lg:pr-0">
            {ALL_MOODS.map((mood) => {
              const active = activeMood === mood;
              return (
                <button
                  key={mood}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChangeMood?.(mood)}
                  className={`sala-press inline-flex min-h-[34px] shrink-0 items-center rounded-full border px-3.5 py-1 text-xs font-semibold ${
                    active
                      ? "border-[#1D63DC] bg-[#1D63DC] text-[#FFFFFF] shadow-[0_6px_16px_-6px_rgba(29,99,220,0.45)]"
                      : "border-[#222631] bg-[#0E1015] text-[#B4BCCB] hover:border-[#343A4B] hover:text-[#FFFFFF]"
                  }`}
                >
                  {HOME_MOOD_LABELS[mood]}
                </button>
              );
            })}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#050507] to-transparent lg:hidden"
          />
        </div>

        {/* Media type toggle + Platforms popover */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Formato"
            className="inline-flex rounded-lg border border-[#222631] bg-[#0E1015] p-0.5"
          >
            {MEDIA_TYPE_OPTIONS.map((opt) => {
              const active = mediaTypeFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChangeMediaType?.(opt.id)}
                  className={`sala-press min-h-[30px] rounded-md px-3 py-1 text-xs font-medium ${
                    active
                      ? "bg-[#191D27] text-[#FFFFFF] ring-1 ring-white/[0.08]"
                      : "text-[#8E98AE] hover:text-[#B4BCCB]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div ref={platformsWrapRef} className="relative">
            <button
              type="button"
              aria-expanded={platformsOpen}
              onClick={() => setPlatformsOpen((prev) => !prev)}
              className={`sala-press inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                platformsOpen
                  ? "border-[#1D63DC]/60 bg-[#1D63DC]/18 text-[#609BFF]"
                  : "border-[#222631] bg-[#0E1015] text-[#B4BCCB] hover:border-[#343A4B] hover:text-[#FFFFFF]"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mis plataformas ({selectedPlatforms.length})</span>
            </button>

            {platformsOpen && (
              <div
                role="dialog"
                aria-label="Mis plataformas"
                className="animate-popover-right sala-glass absolute left-0 z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-[#343A4B] bg-[#0E1015]/95 p-3.5 shadow-2xl ring-1 ring-white/[0.08] sm:right-0 sm:left-auto"
              >
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#FFFFFF]">
                    Activas en tu portada
                  </span>
                  {onSelectAllPlatforms && (
                    <button
                      type="button"
                      onClick={onSelectAllPlatforms}
                      className="text-[11px] font-semibold text-[#609BFF] hover:underline"
                    >
                      Todas
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {regionPlatforms.map((plat) => {
                    const checked = activePlatformSet.has(plat);
                    return (
                      <button
                        key={plat}
                        type="button"
                        aria-pressed={checked}
                        translate="no"
                        onClick={() => onTogglePlatform?.(plat)}
                        className={`sala-press flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-[11px] font-medium ${
                          checked
                            ? "border-[#1D63DC]/60 bg-[#1D63DC]/18 text-[#FFFFFF]"
                            : "border-[#222631] bg-[#050507] text-[#8E98AE] hover:text-[#B4BCCB]"
                        }`}
                      >
                        <PlatformIcon platform={plat} size="sm" />
                        <span className="max-w-full truncate">{PLATFORM_LABELS[plat]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Razor-thin refresh indicator along bottom hairline (zero layout shift) */}
        {isRefreshing && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -bottom-px h-[2px] overflow-hidden"
          >
            <div className="animate-progress-glide h-full w-2/5 rounded-full bg-gradient-to-r from-transparent via-[#609BFF] to-transparent" />
          </div>
        )}
      </section>

      {/* 4. OPEN FAVORITES STRIP (ONLY WHEN USER HAS 0 FAVORITES) */}
      {favoriteIds.size === 0 && (
        <section
          aria-label="Tus favoritas"
          className="space-y-3 border-b border-[#222631] pb-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Heart className="h-4 w-4 shrink-0 text-[#609BFF]" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-bold text-[#FFFFFF]">Tus favoritas (opcional)</h3>
                <p className="text-xs text-[#8E98AE]">
                  Toca hasta 12 títulos que disfrutes para afinar tu portada y las partidas.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenDnaDrawer}
              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#609BFF] hover:underline"
            >
              Ver mis favoritas
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {dnaStarterPicks.length > 0 && (
            <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
              {dnaStarterPicks.map((item) => (
                <button
                  key={`starter-${item.id}`}
                  type="button"
                  onClick={() => onToggleFavorite(item)}
                  className="group w-[112px] shrink-0 text-left"
                >
                  <div className="relative overflow-hidden rounded-lg border border-[#222631] transition-all group-hover:border-[#609BFF]">
                    <Poster item={item} />
                    <span className="absolute right-1.5 bottom-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/75 text-[#FFFFFF] transition-colors group-hover:bg-[#1D63DC]">
                      <Heart className="h-3 w-3" aria-hidden="true" />
                    </span>
                  </div>
                  <p className="mt-1.5 truncate text-[11px] font-semibold text-[#B4BCCB] group-hover:text-[#FFFFFF]">
                    {item.title}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 5. CONDITIONAL "POR VER JUNTOS" ROW */}
      {watchlist.length > 0 && (
        <PosterCarouselRow
          rowKey="watchlist"
          title="Por ver juntos"
          subtitle="Tu lista guardada para próximas noches"
          items={watchlist}
          favoriteIds={favoriteIds}
          watchlistIds={watchlistIds}
          watchedIds={watchedIds}
          onSelectTitle={onSelectTitle}
          onToggleFavorite={onToggleFavorite}
          onToggleWatchlist={onToggleWatchlist}
          action={
            <button
              type="button"
              onClick={() =>
                onOpenPlayModalWithList
                  ? onOpenPlayModalWithList(watchlist)
                  : onOpenPlayModal(watchlist[0])
              }
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#1D63DC]/60 bg-[#1D63DC]/18 px-3 py-1.5 text-xs font-semibold text-[#609BFF] transition-colors hover:bg-[#1D63DC]/28"
            >
              <ListVideo className="h-3.5 w-3.5" aria-hidden="true" />
              Armar Sala con tu lista
            </button>
          }
        />
      )}

      {/* 6. CURATED & PERSONALIZED CAROUSEL ROWS */}
      <div
        className={`space-y-9 transition-opacity duration-200 ${
          isRefreshing ? "opacity-60" : "opacity-100"
        }`}
      >
        {(feed?.rows ?? []).map((row) => (
          <PosterCarouselRow
            key={row.id}
            rowKey={row.id}
            title={row.title}
            subtitle={row.subtitle}
            items={row.items}
            favoriteIds={favoriteIds}
            watchlistIds={watchlistIds}
            watchedIds={watchedIds}
            onSelectTitle={onSelectTitle}
            onToggleFavorite={onToggleFavorite}
            onToggleWatchlist={onToggleWatchlist}
          />
        ))}
      </div>
    </div>
  );
}
