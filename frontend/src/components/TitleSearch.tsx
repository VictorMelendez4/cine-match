import { Film, Loader2, Search, Tv, X } from "lucide-react";
import { useEffect, useState } from "react";
import { searchTitles } from "../api/client";
import type { TitleItem } from "../types";

interface TitleSearchProps {
  selectedTitles: TitleItem[];
  onAddTitle: (title: TitleItem) => void;
  onRemoveTitle: (titleId: string) => void;
  maxSelections?: number;
}

export function TitleSearch({
  selectedTitles,
  onAddTitle,
  onRemoveTitle,
  maxSelections = 3,
}: TitleSearchProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TitleItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const isFull = selectedTitles.length >= maxSelections;

  useEffect(() => {
    if (!isOpen || isFull) return;
    const handle = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await searchTitles(query);
        const chosenIds = new Set(selectedTitles.map((t) => t.id));
        setResults(res.results.filter((item) => !chosenIds.has(item.id)));
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 200);
    return () => clearTimeout(handle);
  }, [query, isOpen, isFull, selectedTitles]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {selectedTitles.map((item) => (
          <span
            key={item.id}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-200"
          >
            {item.media_type === "movie" ? (
              <Film className="h-3 w-3 shrink-0" />
            ) : (
              <Tv className="h-3 w-3 shrink-0" />
            )}
            <span className="max-w-[170px] truncate">{item.title}</span>
            <button
              type="button"
              aria-label={`Quitar ${item.title}`}
              onClick={() => onRemoveTitle(item.id)}
              className="rounded p-0.5 text-amber-300/70 hover:bg-amber-500/20 hover:text-amber-100"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>

      {!isFull && (
        <div className="relative">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onFocus={() => setIsOpen(true)}
              onBlur={() => setTimeout(() => setIsOpen(false), 180)}
              onChange={(e) => {
                setQuery(e.target.value);
                setIsOpen(true);
              }}
              placeholder="Busca 2–3 títulos que amas (ej. Inception, Coco, Dark)..."
              className="w-full rounded-xl border border-slate-700/80 bg-slate-950 py-2 pr-8 pl-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
            {loading && (
              <Loader2 className="absolute right-3 h-3.5 w-3.5 animate-spin text-amber-400" />
            )}
          </div>

          {isOpen && results.length > 0 && (
            <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-1 shadow-2xl">
              {results.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onAddTitle(item);
                      setQuery("");
                      setIsOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-slate-800"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate font-medium text-slate-100">{item.title}</p>
                      <p className="truncate text-[11px] text-slate-400">
                        {item.year} · {item.genres.slice(0, 2).join(", ")} · {item.runtime_minutes} min
                      </p>
                    </div>
                    <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                      {item.media_type === "movie" ? "Película" : "Serie"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
