import { Check, Loader2, Search, Star, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { searchTitles } from "../../api/searchClient";
import { useDialogA11y } from "../../hooks/useDialogA11y";
import type { RegionCode, TitleItem } from "../../types";
import { Poster } from "../Poster";

interface TitlePickerModalProps {
  title: string;
  subtitle: string;
  region: RegionCode;
  maxSelections: number;
  selected: TitleItem[];
  instantSelect?: boolean;
  onConfirm: (items: TitleItem[]) => void;
  onClose: () => void;
}

export function TitlePickerModal({
  title,
  subtitle,
  region,
  maxSelections,
  selected,
  instantSelect = false,
  onConfirm,
  onClose,
}: TitlePickerModalProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TitleItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState<TitleItem[]>(selected);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y(dialogRef, onClose);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await searchTitles(query, "all", 24, controller.signal, region, 0);
        if (!controller.signal.aborted) setResults(res.results);
      } catch {
        if (!controller.signal.aborted) setResults([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, query ? 180 : 0);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, region]);

  const draftIds = new Set(draft.map((i) => i.id));

  const toggle = (item: TitleItem) => {
    if (instantSelect) {
      onConfirm([item]);
      onClose();
      return;
    }
    if (draftIds.has(item.id)) {
      setDraft((prev) => prev.filter((i) => i.id !== item.id));
      return;
    }
    if (maxSelections === 1) {
      setDraft([item]);
      return;
    }
    if (draft.length >= maxSelections) return;
    setDraft((prev) => [...prev, item]);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 sm:items-center sm:p-4"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-xl border border-[#222631] bg-[#0B0C10] sm:rounded-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#222631] px-5 py-4">
          <div>
            <h2 className="font-editorial text-xl font-semibold text-[#FFFFFF]">{title}</h2>
            <p className="mt-0.5 text-xs text-[#8E98AE]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#8E98AE] hover:bg-[#161A23] hover:text-[#FFFFFF]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[#222631] px-5 py-3">
          <div className="relative flex items-center rounded-md border border-[#222631] bg-[#0E1015] px-3 focus-within:border-[#609BFF]">
            <Search className="h-4 w-4 shrink-0 text-[#8E98AE]" />
            <input
              type="text"
              autoFocus
              maxLength={100}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar entre +2,000 películas y series…"
              className="w-full bg-transparent py-2.5 pr-8 pl-2.5 text-sm text-[#FFFFFF] placeholder:text-[#8E98AE] focus:outline-none"
            />
            {loading && <Loader2 className="absolute right-3 h-4 w-4 animate-spin text-[#609BFF]" />}
          </div>
          {!instantSelect && draft.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {draft.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggle(item)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#1D63DC]/18 px-2.5 py-1 text-xs font-medium text-[#609BFF] ring-1 ring-[#1D63DC]/60"
                >
                  <span className="max-w-[160px] truncate">{item.title}</span>
                  <X className="h-3 w-3" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {!loading && results.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#8E98AE]">
              {query.trim()
                ? `Sin resultados para «${query.trim()}». Prueba otro título o idioma.`
                : "No hay títulos disponibles en este momento."}
            </div>
          ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {results.map((item) => {
              const isSelected = draftIds.has(item.id);
              const disabled = maxSelections > 1 && draft.length >= maxSelections && !isSelected;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggle(item)}
                  className={`group text-left transition-opacity ${
                    disabled ? "cursor-not-allowed opacity-35" : "cursor-pointer"
                  }`}
                >
                  <div
                    className={`relative overflow-hidden rounded-md ${
                      isSelected ? "ring-2 ring-[#609BFF]" : ""
                    }`}
                  >
                    <Poster item={item} compact />
                    {isSelected && (
                      <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#1D63DC] text-[#FFFFFF]">
                        <Check className="h-3 w-3 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 truncate text-xs font-semibold text-[#FFFFFF]">
                    {item.title}
                  </p>
                  <p className="font-num flex items-center gap-1.5 text-[11px] text-[#8E98AE]">
                    <span>{item.year}</span>
                    <span className="inline-flex items-center gap-0.5 text-[#609BFF]">
                      <Star className="h-2.5 w-2.5 fill-[#609BFF]" />
                      {item.rating.toFixed(1)}
                    </span>
                  </p>
                </button>
              );
            })}
          </div>
          )}
        </div>

        {!instantSelect && (
        <div className="flex items-center justify-between gap-3 border-t border-[#222631] px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <span className="font-num text-xs text-[#8E98AE]">
            {draft.length} de {maxSelections} {maxSelections === 1 ? "elegido" : "elegidos"}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[36px] rounded-md px-3.5 py-1.5 text-xs font-medium text-[#B4BCCB] hover:text-[#FFFFFF]"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                onConfirm(draft);
                onClose();
              }}
              className="min-h-[36px] rounded-md bg-[#1D63DC] px-4 py-1.5 text-xs font-semibold text-[#FFFFFF] hover:bg-[#1752B8]"
            >
              Guardar
            </button>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
