import { Check, Loader2, Search, Star, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { searchTitles } from "../api/client";
import {
  PLATFORM_LABELS,
  getPlatformsForRegion,
  type MediaTypeFilter,
  type RegionCode,
  type TitleItem,
} from "../types";
import { PlatformIcon } from "./PlatformIcon";
import { Poster } from "./Poster";

interface TitleSearchProps {
  selectedTitles: TitleItem[];
  onToggleTitle: (title: TitleItem) => void;
  mediaTypeFilter: MediaTypeFilter;
  onChangeMediaType: (value: MediaTypeFilter) => void;
  region?: RegionCode;
  maxSelections?: number;
}

export function TitleSearch({
  selectedTitles,
  onToggleTitle,
  mediaTypeFilter,
  onChangeMediaType,
  region = "MX",
  maxSelections = 3,
}: TitleSearchProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TitleItem[]>([]);
  const [loading, setLoading] = useState(false);

  const selectedIds = useMemo(() => new Set(selectedTitles.map((t) => t.id)), [selectedTitles]);
  const allowedPlats = useMemo(() => getPlatformsForRegion(region), [region]);
  const isFull = selectedTitles.length >= maxSelections;

  useEffect(() => {
    const controller = new AbortController();
    const handle = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await searchTitles(query, mediaTypeFilter, 30, controller.signal, region);
        if (!controller.signal.aborted) {
          setResults(res.results);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (!controller.signal.aborted) {
          setResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, query ? 180 : 0);

    return () => {
      controller.abort();
      clearTimeout(handle);
    };
  }, [query, mediaTypeFilter, region]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex flex-1 items-center rounded-md border border-[#282420] bg-[#161412] px-3.5 transition-colors duration-150 focus-within:border-[#E5A93B]">
          <Search className="pointer-events-none h-4 w-4 shrink-0 text-[#968D81]" />
          <input
            type="text"
            name="catalog-search"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar título, director, actor o género…"
            aria-label="Buscar película o serie"
            maxLength={100}
            className="w-full bg-transparent py-2.5 pr-8 pl-2.5 text-sm text-[#F3EFE8] placeholder:text-[#968D81] focus:outline-none"
          />
          {loading ? (
            <Loader2 className="absolute right-3 h-4 w-4 animate-spin text-[#E5A93B]" />
          ) : (
            query && (
              <button
                type="button"
                aria-label="Limpiar búsqueda"
                onClick={() => setQuery("")}
                className="absolute right-2 flex min-h-[28px] min-w-[28px] items-center justify-center rounded-md p-1 text-[#968D81] transition-colors hover:text-[#F3EFE8]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )
          )}
        </div>

        <div
          role="group"
          aria-label="Tipo de título"
          className="inline-flex shrink-0 items-center gap-1 self-start rounded-md border border-[#282420] bg-[#161412] p-1 text-xs sm:self-auto"
        >
          {(
            [
              { id: "all", label: "Todo" },
              { id: "movie", label: "Películas" },
              { id: "tv", label: "Series" },
            ] as const
          ).map((tab) => {
            const active = mediaTypeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeMediaType(tab.id)}
                className={`min-h-[30px] rounded px-3 py-1 font-semibold transition-[background-color,color] duration-150 ${
                  active
                    ? "bg-[#23201C] text-[#F3EFE8]"
                    : "text-[#968D81] hover:text-[#F3EFE8]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {results.length === 0 && !loading ? (
        <div className="border-y border-[#312822] py-10 text-center">
          <p className="text-sm font-medium text-[#F5EFE6]">
            No encontramos títulos para esa búsqueda.
          </p>
          <p className="mt-1 text-xs text-[#B9AA99]">
            Prueba otro nombre o cambia entre películas y series.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {results.map((item) => {
            const isSelected = selectedIds.has(item.id);
            const disabled = isFull && !isSelected;
            const itemPlatforms = item.platforms_mx.filter((p) => allowedPlats.includes(p));
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => onToggleTitle(item)}
                aria-pressed={isSelected}
                className={`group text-left transition-[opacity,transform] duration-100 ease-out ${
                  disabled
                    ? "cursor-not-allowed opacity-35"
                    : "cursor-pointer active:scale-[0.985]"
                }`}
              >
                <div
                  className={`relative overflow-hidden rounded-[6px] transition-[box-shadow,filter] duration-150 ${
                    isSelected
                      ? "ring-2 ring-[#E5A93B] ring-offset-2 ring-offset-[#0D0C0B]"
                      : "group-hover:brightness-[1.06]"
                  }`}
                >
                  <Poster item={item} />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2.5 pt-8 pb-2 opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                  >
                    <span className="truncate text-[11px] font-medium text-[#F3EFE8]">
                      {item.genres[0] ?? (item.media_type === "tv" ? "Serie" : "Película")}
                    </span>
                    <span className="font-num ml-1.5 inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-[#E5A93B]">
                      <Star className="h-2.5 w-2.5 fill-[#E5A93B] text-[#E5A93B]" />
                      {item.rating.toFixed(1)}
                    </span>
                  </div>
                  {isSelected && (
                    <span className="animate-badge-pop absolute top-2 right-2 flex h-5 w-5 items-center justify-center rounded-full bg-[#E5A93B] text-[#141009] shadow-sm">
                      <Check className="h-3 w-3 stroke-[3]" />
                    </span>
                  )}
                </div>
                <p
                  className={`mt-2.5 truncate text-[13px] leading-snug font-semibold ${
                    isSelected ? "text-[#E5A93B]" : "text-[#F3EFE8]"
                  }`}
                >
                  {item.title}
                </p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <p className="font-num flex items-center gap-1.5 truncate text-[11px] text-[#968D81]">
                    <span>{item.year}</span>
                    <span className="text-[#3D3730]" aria-hidden="true">
                      /
                    </span>
                    <span>
                      {item.runtime_minutes} {item.media_type === "tv" ? "min/ep" : "min"}
                    </span>
                  </p>
                  {itemPlatforms.length > 0 && (
                    <span className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
                      {itemPlatforms.slice(0, 4).map((plat) => (
                        <span
                          key={plat}
                          title={PLATFORM_LABELS[plat]}
                          className="inline-flex items-center"
                        >
                          <PlatformIcon platform={plat} size="xs" />
                        </span>
                      ))}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
