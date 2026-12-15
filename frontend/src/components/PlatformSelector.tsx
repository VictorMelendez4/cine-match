import { Tv } from "lucide-react";
import {
  PLATFORM_COLORS,
  PLATFORM_LABELS,
  type MediaTypeFilter,
  type PlatformId,
} from "../types";

interface PlatformSelectorProps {
  selectedPlatforms: PlatformId[];
  onTogglePlatform: (platform: PlatformId) => void;
  mediaTypeFilter: MediaTypeFilter;
  onChangeMediaType: (value: MediaTypeFilter) => void;
}

const ALL_PLATFORMS: PlatformId[] = [
  "netflix",
  "prime",
  "max",
  "disney",
  "apple_tv",
];

export function PlatformSelector({
  selectedPlatforms,
  onTogglePlatform,
  mediaTypeFilter,
  onChangeMediaType,
}: PlatformSelectorProps) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-lg">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
            <Tv className="h-4 w-4 text-amber-400" />
            Plataformas en México (MX)
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Solo mostraremos títulos disponibles en al menos una plataforma seleccionada.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
          {(
            [
              { id: "all", label: "Todo" },
              { id: "movie", label: "Películas" },
              { id: "tv", label: "Series" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeMediaType(opt.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                mediaTypeFilter === opt.id
                  ? "bg-amber-500 text-slate-950 shadow"
                  : "text-slate-300 hover:bg-slate-800"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {ALL_PLATFORMS.map((plat) => {
          const active = selectedPlatforms.includes(plat);
          return (
            <button
              key={plat}
              type="button"
              onClick={() => onTogglePlatform(plat)}
              aria-pressed={active}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? PLATFORM_COLORS[plat]
                  : "border-slate-800 bg-slate-950 text-slate-500 hover:border-slate-700 hover:text-slate-300"
              }`}
            >
              {PLATFORM_LABELS[plat]}
            </button>
          );
        })}
      </div>
    </section>
  );
}
