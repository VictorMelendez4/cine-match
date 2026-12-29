import {
  Bookmark,
  BookmarkCheck,
  Check,
  ExternalLink,
  Eye,
  Film,
  Heart,
  Play,
  RefreshCw,
  Star,
  Users,
  X,
} from "lucide-react";
import { useRef } from "react";
import { useDialogA11y } from "../../hooks/useDialogA11y";
import { MOOD_LABELS, PLATFORM_LABELS, type MoodId, type TitleItem } from "../../types";
import { getPlatformSearchUrl, getTrailerSearchUrl } from "../../utils/watchLinks";
import { PlatformIcon } from "../PlatformIcon";
import { Poster } from "../Poster";

interface TitleDetailModalProps {
  item: TitleItem;
  isFavorite: boolean;
  isSaved: boolean;
  isWatched?: boolean;
  soloReason?: string | null;
  soloLoading?: boolean;
  onToggleFavorite: (item: TitleItem) => void;
  onToggleWatchlist: (item: TitleItem) => void;
  onSetWatched?: (item: TitleItem, seen: boolean) => void;
  onStartSalaWithVibe: (item: TitleItem) => void;
  onAnotherSoloPick?: () => void;
  onClose: () => void;
}

const GENRE_MOOD_FALLBACK: Array<{ match: RegExp; mood: MoodId }> = [
  { match: /comedia|animación|familia|música|romance/i, mood: "light" },
  { match: /suspense|thriller|terror|crimen|misterio/i, mood: "tense" },
  { match: /ciencia ficción|documental|drama|historia/i, mood: "thoughtful" },
  { match: /acción|aventura|fantasía|bélica/i, mood: "epic" },
];

function deriveVibeLabels(item: TitleItem): string[] {
  const fromTags = (item.mood_tags ?? [])
    .filter((tag): tag is MoodId => tag !== "any" && tag in MOOD_LABELS)
    .slice(0, 3);
  if (fromTags.length > 0) {
    return fromTags.map((tag) => MOOD_LABELS[tag]);
  }

  const derived: MoodId[] = [];
  const genreText = item.genres.join(" ");
  for (const rule of GENRE_MOOD_FALLBACK) {
    if (rule.match.test(genreText) && !derived.includes(rule.mood)) {
      derived.push(rule.mood);
    }
    if (derived.length >= 2) break;
  }
  if (item.year > 0 && item.year <= 2008 && derived.length < 3 && !derived.includes("nostalgic")) {
    derived.push("nostalgic");
  }
  return derived.map((tag) => MOOD_LABELS[tag]);
}

export function TitleDetailModal({
  item,
  isFavorite,
  isSaved,
  isWatched = false,
  soloReason = null,
  soloLoading = false,
  onToggleFavorite,
  onToggleWatchlist,
  onSetWatched,
  onStartSalaWithVibe,
  onAnotherSoloPick,
  onClose,
}: TitleDetailModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogA11y(dialogRef, onClose);

  const primaryPlatform = item.platforms_mx[0] ?? null;
  const secondaryPlatforms = item.platforms_mx.slice(1);
  const vibeLabels = deriveVibeLabels(item);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-[2px] sm:items-center sm:p-5"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="animate-panel-reveal relative max-h-[92dvh] w-full max-w-3xl overflow-y-auto overscroll-contain rounded-t-2xl border border-[#222631] bg-[#0B0C10] pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl sm:pb-0"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar ficha"
          className="absolute top-4 right-4 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-[#13161D]/90 text-[#B4BCCB] ring-1 ring-[#222631] transition-colors hover:bg-[#191D27] hover:text-[#FFFFFF]"
        >
          <X className="h-4 w-4" />
        </button>

        {soloReason && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222631] bg-[#0E1422] px-6 py-3 pr-14 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#FFFFFF]">
              <Film className="h-3.5 w-3.5 text-[#609BFF]" aria-hidden="true" />
              {soloReason}
            </span>
            {onAnotherSoloPick && (
              <button
                type="button"
                disabled={soloLoading}
                onClick={onAnotherSoloPick}
                className="inline-flex items-center gap-1 rounded-md bg-[#13161D] px-2.5 py-1 text-[11px] font-semibold text-[#609BFF] hover:bg-[#191D27] disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${soloLoading ? "animate-spin" : ""}`} />
                Otra opción
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 p-5 sm:grid-cols-[220px_1fr] sm:gap-8 sm:p-7">
          {/* Left column: Poster + compact 3-state personal action bar */}
          <div className="flex flex-col gap-3.5">
            <div className="mx-auto w-36 shrink-0 sm:w-full">
              <Poster item={item} />
            </div>

            <div
              role="group"
              aria-label="Acciones personales"
              className={`grid ${onSetWatched ? "grid-cols-3" : "grid-cols-2"} divide-x divide-[#222631] overflow-hidden rounded-lg border border-[#222631] bg-[#0E1015]`}
            >
              <button
                type="button"
                aria-pressed={isFavorite}
                onClick={() => onToggleFavorite(item)}
                className={`flex min-h-[52px] flex-col items-center justify-center gap-1 px-1.5 py-2 text-[11px] font-medium transition-colors ${
                  isFavorite
                    ? "bg-[#1D63DC]/18 text-[#609BFF]"
                    : "text-[#B4BCCB] hover:bg-[#13161D] hover:text-[#FFFFFF]"
                }`}
              >
                <Heart
                  className={`h-3.5 w-3.5 ${isFavorite ? "fill-[#609BFF] text-[#609BFF]" : ""}`}
                  aria-hidden="true"
                />
                <span className="truncate">{isFavorite ? "Favorita" : "Me encanta"}</span>
              </button>

              <button
                type="button"
                aria-pressed={isSaved}
                onClick={() => onToggleWatchlist(item)}
                className={`flex min-h-[52px] flex-col items-center justify-center gap-1 px-1.5 py-2 text-[11px] font-medium transition-colors ${
                  isSaved
                    ? "bg-[#1D63DC]/18 text-[#609BFF]"
                    : "text-[#B4BCCB] hover:bg-[#13161D] hover:text-[#FFFFFF]"
                }`}
              >
                {isSaved ? (
                  <BookmarkCheck className="h-3.5 w-3.5 text-[#609BFF]" aria-hidden="true" />
                ) : (
                  <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="truncate">{isSaved ? "Guardada" : "Por ver"}</span>
              </button>

              {onSetWatched && (
                <button
                  type="button"
                  aria-pressed={isWatched}
                  aria-label={
                    isWatched ? "Ya la vi (quitar marca)" : "Ya la vi — marcar como ya vista"
                  }
                  onClick={() => onSetWatched(item, !isWatched)}
                  className={`flex min-h-[52px] flex-col items-center justify-center gap-1 px-1.5 py-2 text-[11px] font-medium transition-colors ${
                    isWatched
                      ? "bg-[#1D63DC]/18 text-[#609BFF]"
                      : "text-[#B4BCCB] hover:bg-[#13161D] hover:text-[#FFFFFF]"
                  }`}
                >
                  {isWatched ? (
                    <Check className="h-3.5 w-3.5 text-[#609BFF]" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span className="truncate">Ya la vi</span>
                </button>
              )}
            </div>
          </div>

          {/* Right column: Editorial header, synopsis, clean credits & watch/play CTAs */}
          <div className="flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="space-y-2 pr-8">
                {vibeLabels.length > 0 && (
                  <p className="text-[11px] font-semibold tracking-[0.08em] text-[#609BFF] uppercase">
                    {vibeLabels.join("  ·  ")}
                  </p>
                )}

                <h2 className="font-editorial text-2xl leading-tight font-bold text-[#FFFFFF] sm:text-[1.85rem]">
                  {item.title}
                </h2>

                <div className="font-num flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#B4BCCB]">
                  <span>{item.year}</span>
                  <span className="text-[#343A4B]" aria-hidden="true">
                    ·
                  </span>
                  <span>{item.media_type === "movie" ? "Película" : "Serie"}</span>
                  <span className="text-[#343A4B]" aria-hidden="true">
                    ·
                  </span>
                  <span>
                    {item.runtime_minutes} {item.media_type === "tv" ? "min/ep" : "min"}
                  </span>
                  <span className="text-[#343A4B]" aria-hidden="true">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#609BFF]">
                    <Star className="h-3 w-3 fill-[#609BFF]" aria-hidden="true" />
                    {item.rating.toFixed(1)}
                  </span>
                </div>

                {item.genres.length > 0 && (
                  <p className="text-xs text-[#8E98AE]">{item.genres.join(" · ")}</p>
                )}
              </div>

              <p className="text-pretty text-sm leading-relaxed text-[#D2D7E3]">
                {item.overview || "Sinopsis no disponible."}
              </p>

              {(item.director || (item.cast && item.cast.length > 0)) && (
                <dl className="space-y-1 border-t border-[#222631] pt-3 text-xs">
                  {item.director && (
                    <div className="flex gap-2">
                      <dt className="shrink-0 text-[#8E98AE]">Dirección</dt>
                      <dd className="text-[#E2E6F0]">{item.director}</dd>
                    </div>
                  )}
                  {item.cast && item.cast.length > 0 && (
                    <div className="flex gap-2">
                      <dt className="shrink-0 text-[#8E98AE]">Reparto</dt>
                      <dd className="text-[#B4BCCB]">{item.cast.slice(0, 3).join(", ")}</dd>
                    </div>
                  )}
                </dl>
              )}
            </div>

            {/* Watch actions + Kinori signature CTA */}
            <div className="space-y-3 border-t border-[#222631] pt-4">
              <div className="flex flex-wrap items-center gap-2.5">
                {primaryPlatform && (
                  <a
                    href={getPlatformSearchUrl(primaryPlatform, item.title)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[#FFFFFF] px-4 py-2 text-xs font-bold text-[#050507] transition-opacity hover:opacity-90"
                  >
                    <PlatformIcon platform={primaryPlatform} size="sm" />
                    <span>Ver en {PLATFORM_LABELS[primaryPlatform]}</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}

                <a
                  href={getTrailerSearchUrl(item.title, item.year)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#343A4B] bg-[#13161D] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF] transition-colors hover:border-[#609BFF]"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Tráiler
                </a>

                {secondaryPlatforms.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2.5 pl-1">
                    <span className="text-[11px] text-[#8E98AE]">También en</span>
                    {secondaryPlatforms.map((plat) => (
                      <a
                        key={plat}
                        href={getPlatformSearchUrl(plat, item.title)}
                        target="_blank"
                        rel="noopener noreferrer"
                        translate="no"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#B4BCCB] transition-colors hover:text-[#609BFF]"
                      >
                        <PlatformIcon platform={plat} size="xs" />
                        {PLATFORM_LABELS[plat]}
                      </a>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => onStartSalaWithVibe(item)}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-md bg-[#1D63DC] px-4 py-2.5 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#1752B8]"
              >
                <Users className="h-4 w-4" aria-hidden="true" />
                Armar Sala con esta vibra (Pareja / Grupo)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
