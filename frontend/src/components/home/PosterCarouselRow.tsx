import {
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Eye,
  Heart,
  Star,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { TitleItem } from "../../types";
import { PlatformIcon } from "../PlatformIcon";
import { Poster } from "../Poster";

interface PosterCarouselRowProps {
  rowKey: string;
  title: string;
  subtitle: string;
  items: TitleItem[];
  favoriteIds: Set<string>;
  watchlistIds: Set<string>;
  watchedIds?: Set<string>;
  action?: ReactNode;
  onSelectTitle: (item: TitleItem) => void;
  onToggleFavorite: (item: TitleItem) => void;
  onToggleWatchlist: (item: TitleItem) => void;
}

export function PosterCarouselRow({
  rowKey,
  title,
  subtitle,
  items,
  favoriteIds,
  watchlistIds,
  watchedIds,
  action,
  onSelectTitle,
  onToggleFavorite,
  onToggleWatchlist,
}: PosterCarouselRowProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollBounds = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(maxScroll - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    updateScrollBounds();
    window.addEventListener("resize", updateScrollBounds);
    return () => window.removeEventListener("resize", updateScrollBounds);
  }, [items.length, updateScrollBounds]);

  const scrollRow = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(320, el.clientWidth * 0.75);
    el.scrollBy({ left: direction * distance, behavior: "smooth" });
  };

  return (
    <section aria-label={title} className="space-y-3.5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-editorial text-xl font-bold text-[#FFFFFF] sm:text-2xl">
            {title}
          </h3>
          <p className="mt-0.5 text-xs text-[#8E98AE]">{subtitle}</p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {action}
          {items.length > 3 && (
            <div className="hidden items-center gap-1 md:flex">
              <button
                type="button"
                disabled={!canScrollLeft}
                aria-label={`Desplazar izquierda en ${title}`}
                onClick={() => scrollRow(-1)}
                className="sala-press inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#222631] bg-[#0E1015] text-[#B4BCCB] hover:border-[#343A4B] hover:text-[#FFFFFF] disabled:cursor-default disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={!canScrollRight}
                aria-label={`Desplazar derecha en ${title}`}
                onClick={() => scrollRow(1)}
                className="sala-press inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#222631] bg-[#0E1015] text-[#B4BCCB] hover:border-[#343A4B] hover:text-[#FFFFFF] disabled:cursor-default disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="relative">
        {/* Subtle desktop edge fade masks indicating horizontal scroll */}
        {canScrollLeft && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 z-10 hidden w-12 bg-gradient-to-r from-[#050507] to-transparent md:-left-6 md:block lg:-left-10"
          />
        )}
        {canScrollRight && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-10 hidden w-12 bg-gradient-to-l from-[#050507] to-transparent md:-right-6 md:block lg:-right-10"
          />
        )}

        <div
          ref={scrollerRef}
          onScroll={updateScrollBounds}
          className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10"
        >
          {items.map((item, idx) => {
            const isFav = favoriteIds.has(item.id);
            const isSaved = watchlistIds.has(item.id);
            const isSeen = Boolean(watchedIds?.has(item.id));
            const primaryPlatform = item.platforms_mx[0] ?? null;

            return (
              <div
                key={`${rowKey}-${item.id}`}
                style={{ ["--deal-delay" as string]: `${Math.min(idx, 6) * 32}ms` }}
                className="animate-card-deal group relative w-[142px] shrink-0 snap-start sm:w-[168px]"
              >
                <button
                  type="button"
                  onClick={() => onSelectTitle(item)}
                  className="sala-press w-full text-left"
                >
                  <div className="relative overflow-hidden rounded-lg ring-1 ring-white/[0.07] transition-all duration-300 ease-[var(--ease-out-console)] group-hover:ring-white/[0.18]">
                    <div className="transition-transform duration-300 ease-[var(--ease-out-console)] group-hover:scale-[1.035]">
                      <Poster item={item} />
                    </div>

                    {/* Top-left discrete platform + seen badges */}
                    <div className="pointer-events-none absolute top-2 left-2 flex flex-col items-start gap-1">
                      {primaryPlatform && (
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-black/65 ring-1 ring-white/10 backdrop-blur-sm">
                          <PlatformIcon platform={primaryPlatform} size="xs" />
                        </span>
                      )}
                      {isSeen && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-[#B4BCCB] ring-1 ring-white/10 backdrop-blur-sm">
                          <Eye className="h-2.5 w-2.5" aria-hidden="true" />
                          Vista
                        </span>
                      )}
                    </div>

                    {/* Subtle bottom hover overlay */}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-black/90 via-black/40 to-transparent px-2.5 pt-8 pb-2 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                      <span className="truncate text-[11px] font-medium text-[#FFFFFF]">
                        {item.genres[0]}
                      </span>
                      <span className="font-num ml-1 inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-[#609BFF]">
                        <Star className="h-2.5 w-2.5 fill-[#609BFF]" />
                        {item.rating.toFixed(1)}
                      </span>
                    </div>
                  </div>

                  <p className="mt-2 truncate text-[13px] font-semibold text-[#FFFFFF] transition-colors duration-150 group-hover:text-[#609BFF]">
                    {item.title}
                  </p>
                  <p className="font-num mt-0.5 flex items-center gap-1.5 text-[11px] text-[#8E98AE]">
                    <span>{item.year}</span>
                    <span>·</span>
                    <span>
                      {item.runtime_minutes}
                      {item.media_type === "tv" ? "m/ep" : "m"}
                    </span>
                    <span>·</span>
                    <span>{item.rating.toFixed(1)}★</span>
                  </p>
                </button>

                {/* Top-right quick actions: Me encanta + Por ver */}
                <div className="absolute top-2 right-2 flex flex-col gap-1.5">
                  <button
                    type="button"
                    aria-label={
                      isFav ? `Quitar ${item.title} de favoritas` : `Me encanta ${item.title}`
                    }
                    onClick={() => onToggleFavorite(item)}
                    className={`flex h-7 w-7 items-center justify-center rounded-full backdrop-blur-sm transition-all active:scale-90 ${
                      isFav
                        ? "bg-[#1D63DC] text-[#FFFFFF] shadow-[0_4px_12px_-2px_rgba(29,99,220,0.45)]"
                        : "bg-black/60 text-[#FFFFFF]/85 opacity-90 ring-1 ring-white/10 hover:bg-black/85 hover:text-[#609BFF]"
                    }`}
                  >
                    <Heart
                      key={isFav ? "fav-on" : "fav-off"}
                      className={`h-3.5 w-3.5 ${isFav ? "animate-heart-pop fill-current" : ""}`}
                    />
                  </button>

                  <button
                    type="button"
                    aria-label={
                      isSaved
                        ? `Quitar ${item.title} de Por ver`
                        : `Guardar ${item.title} en Por ver`
                    }
                    onClick={() => onToggleWatchlist(item)}
                    className={`items-center justify-center rounded-full backdrop-blur-sm transition-all active:scale-90 ${
                      isSaved
                        ? "flex h-7 w-7 bg-[#1D63DC] text-[#FFFFFF] opacity-100 shadow-[0_4px_12px_-2px_rgba(29,99,220,0.45)]"
                        : "hidden h-7 w-7 bg-black/60 text-[#FFFFFF]/80 ring-1 ring-white/10 hover:bg-black/85 hover:text-[#FFFFFF] sm:flex sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                    }`}
                  >
                    {isSaved ? (
                      <BookmarkCheck key="saved-on" className="animate-heart-pop h-3.5 w-3.5" />
                    ) : (
                      <Bookmark className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
