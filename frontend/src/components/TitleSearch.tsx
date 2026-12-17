import { Check, Loader2, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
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

  const selectedIds = new Set(selectedTitles.map((t) => t.id));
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="relative flex flex-1 items-center rounded-t-lg border-b border-[#312822] bg-[#1A1512] px-3 transition-colors duration-150 focus-within:border-[#E89B3C]">
          <Search className="pointer-events-none h-4 w-4 shrink-0 text-[#9B8C7D]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar título, director, actor o género..."
            aria-label="Buscar película o serie"
            maxLength={100}
            className="w-full bg-transparent py-2.5 pr-8 pl-2.5 text-sm text-[#F5EFE6] placeholder:text-[#9B8C7D] focus:outline-none"
          />
          {loading ? (
            <Loader2 className="absolute right-3 h-4 w-4 animate-spin text-[#E89B3C]" />
          ) : (
            query && (
              <button
                type="button"
                aria-label="Limpiar búsqueda"
                onClick={() => setQuery("")}
                className="absolute right-2 flex min-h-[28px] min-w-[28px] items-center justify-center rounded-md p-1 text-[#9B8C7D] transition-colors hover:text-[#F5EFE6]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )
          )}
        </div>

        <div
          role="group"
          aria-label="Tipo de título"
          className="flex shrink-0 items-center gap-5 self-start border-b border-[#312822] text-xs sm:self-auto"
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
                className={`-mb-px min-h-[36px] border-b-2 py-2 font-semibold transition-colors duration-150 ${
                  active
                    ? "border-[#E89B3C] text-[#F5EFE6]"
                    : "border-transparent text-[#9B8C7D] hover:text-[#F5EFE6]"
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
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {results.map((item) => {
            const isSelected = selectedIds.has(item.id);
            const disabled = isFull && !isSelected;
            const allowedPlats = getPlatformsForRegion(region);
            const itemPlatforms = item.platforms_mx.filter((p) => allowedPlats.includes(p));
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => onToggleTitle(item)}
                aria-pressed={isSelected}
                className={`group text-left transition-[opacity,transform] duration-150 ease-out ${
                  disabled
                    ? "cursor-not-allowed opacity-40"
                    : "cursor-pointer hover:-translate-y-0.5 active:scale-[0.98]"
                }`}
              >
                <div
                  className={`relative rounded-lg transition-all duration-150 ${
                    isSelected
                      ? "ring-2 ring-[#E89B3C] ring-offset-2 ring-offset-[#13100E]"
                      : "group-hover:brightness-110"
                  }`}
                >
                  <Poster item={item} />
                  {isSelected && (
                    <span className="animate-badge-pop absolute top-2 right-2 flex h-5 w-5 items-center justify-center rounded-full bg-[#E89B3C] text-[#1A1208]">
                      <Check className="h-3 w-3 stroke-[3]" />
                    </span>
                  )}
                </div>
                <p
                  className={`mt-2 truncate text-[13px] leading-snug font-semibold ${
                    isSelected ? "text-[#E89B3C]" : "text-[#F5EFE6]"
                  }`}
                >
                  {item.title}
                </p>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <p className="font-num truncate text-[11px] text-[#9B8C7D]">
                    {item.year} · {item.runtime_minutes}{" "}
                    {item.media_type === "tv" ? "min/ep" : "min"}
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
