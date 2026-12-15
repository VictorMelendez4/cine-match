import { Check, Loader2, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { searchTitles } from "../api/client";
import type { MediaTypeFilter, TitleItem } from "../types";
import { Poster } from "./Poster";

interface TitleSearchProps {
  selectedTitles: TitleItem[];
  onToggleTitle: (title: TitleItem) => void;
  mediaTypeFilter: MediaTypeFilter;
  onChangeMediaType: (value: MediaTypeFilter) => void;
  maxSelections?: number;
}

export function TitleSearch({
  selectedTitles,
  onToggleTitle,
  mediaTypeFilter,
  onChangeMediaType,
  maxSelections = 3,
}: TitleSearchProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TitleItem[]>([]);
  const [loading, setLoading] = useState(false);

  const selectedIds = new Set(selectedTitles.map((t) => t.id));
  const isFull = selectedTitles.length >= maxSelections;

  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await searchTitles(query, mediaTypeFilter, 24);
        if (!cancelled) {
          setResults(res.results);
        }
      } catch {
        if (!cancelled) {
          setResults([]);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, query ? 180 : 0);

    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query, mediaTypeFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="relative flex flex-1 items-center border-b border-[#2C3440] focus-within:border-[#00E054]">
          <Search className="pointer-events-none h-4 w-4 shrink-0 text-[#667788]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar película o serie..."
            aria-label="Buscar película o serie"
            className="w-full bg-transparent py-2 pr-7 pl-2.5 text-sm text-[#F4F6F8] placeholder:text-[#667788] focus:outline-none"
          />
          {loading ? (
            <Loader2 className="absolute right-1 h-4 w-4 animate-spin text-[#00E054]" />
          ) : (
            query && (
              <button
                type="button"
                aria-label="Limpiar búsqueda"
                onClick={() => setQuery("")}
                className="absolute right-0.5 rounded p-1 text-[#667788] hover:text-[#F4F6F8]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )
          )}
        </div>

        <div className="flex items-center gap-4 border-b border-[#2C3440] text-xs">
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
                className={`-mb-px border-b-2 pb-2 font-medium transition ${
                  active
                    ? "border-[#00E054] text-[#F4F6F8]"
                    : "border-transparent text-[#667788] hover:text-[#99AABB]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {results.length === 0 && !loading ? (
        <p className="py-6 text-center text-xs text-[#667788]">
          No encontramos títulos para esa búsqueda.
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 md:grid-cols-6">
          {results.map((item) => {
            const isSelected = selectedIds.has(item.id);
            const disabled = isFull && !isSelected;
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => onToggleTitle(item)}
                aria-pressed={isSelected}
                className={`group text-left transition focus:outline-none ${
                  disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer"
                }`}
              >
                <div
                  className={`relative rounded-[3px] transition ${
                    isSelected
                      ? "ring-2 ring-[#00E054]"
                      : "group-hover:ring-1 group-hover:ring-[#99AABB]/60"
                  }`}
                >
                  <Poster item={item} />
                  {isSelected && (
                    <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#00E054] text-[#07160B] shadow">
                      <Check className="h-3 w-3 stroke-[3]" />
                    </span>
                  )}
                </div>
                <p
                  className={`mt-1.5 truncate text-[12px] font-medium ${
                    isSelected ? "text-[#00E054]" : "text-[#F4F6F8]"
                  }`}
                >
                  {item.title}
                </p>
                <p className="text-[11px] text-[#667788]">{item.year}</p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
