import { ChevronDown, Pencil, X } from "lucide-react";
import { useState } from "react";
import type { ParticipantDraft, TitleItem } from "../types";
import { Poster } from "./Poster";

interface ParticipantWorkspaceProps {
  member: ParticipantDraft;
  index: number;
  availableGenres: string[];
  canRemove: boolean;
  onUpdate: (updated: ParticipantDraft) => void;
  onToggleTitle: (title: TitleItem) => void;
  onRemove: () => void;
}

const RUNTIME_OPTIONS: { label: string; value: number | null }[] = [
  { label: "Sin límite", value: null },
  { label: "60 min", value: 60 },
  { label: "105 min", value: 105 },
  { label: "125 min", value: 125 },
  { label: "150 min", value: 150 },
];

export function ParticipantWorkspace({
  member,
  index,
  availableGenres,
  canRemove,
  onUpdate,
  onToggleTitle,
  onRemove,
}: ParticipantWorkspaceProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);

  const toggleAvoidGenre = (genre: string) => {
    const exists = member.avoidedGenres.includes(genre);
    onUpdate({
      ...member,
      avoidedGenres: exists
        ? member.avoidedGenres.filter((g) => g !== genre)
        : [...member.avoidedGenres, genre],
    });
  };

  const runtimeLabel =
    member.maxRuntimeMinutes !== null ? `Máx ${member.maxRuntimeMinutes} min` : "Sin límite";
  const genresSummary =
    member.avoidedGenres.length > 0
      ? `Sin ${member.avoidedGenres.slice(0, 2).join(", ")}${
          member.avoidedGenres.length > 2 ? ` +${member.avoidedGenres.length - 2}` : ""
        }`
      : "Todos los géneros";

  return (
    <section className="pt-5">
      <div className="border-b border-[#282420]">
        <div className="space-y-4 border-b border-[#282420] pb-5">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <div className="relative flex flex-1 items-center">
                <label htmlFor={`name-${member.id}`} className="sr-only">
                  Nombre del integrante
                </label>
                <input
                  id={`name-${member.id}`}
                  name={`participant-name-${member.id}`}
                  type="text"
                  autoComplete="off"
                  value={member.name}
                  onChange={(e) => onUpdate({ ...member, name: e.target.value })}
                  placeholder={`Persona ${index + 1}`}
                  maxLength={40}
                  className="font-editorial w-full border-b border-[#282420] bg-transparent py-1.5 pr-8 text-2xl font-semibold tracking-[-0.02em] text-[#F3EFE8] placeholder:text-[#968D81] transition-colors duration-150 focus:border-[#E5A93B] focus:outline-none"
                />
                <Pencil
                  aria-hidden="true"
                  className="pointer-events-none absolute right-1 h-3.5 w-3.5 text-[#968D81]"
                />
              </div>
              {canRemove && (
                <button
                  type="button"
                  onClick={onRemove}
                  className="min-h-[32px] shrink-0 px-2 py-1.5 text-xs font-medium text-[#968D81] transition-colors duration-150 hover:text-[#D9584A]"
                >
                  Quitar persona
                </button>
              )}
            </div>
          </div>

          <div>
            <div className="mb-2.5 flex items-baseline justify-between gap-4">
              <span className="text-xs font-medium text-[#C2B9AC]">Tus favoritos</span>
              <span
                className={`font-num text-xs font-semibold ${
                  member.favorites.length >= 2 ? "text-[#E5A93B]" : "text-[#968D81]"
                }`}
              >
                {member.favorites.length} de 3 elegidos
              </span>
            </div>

            <div className="flex items-start gap-3 lg:grid lg:grid-cols-3">
              {[0, 1, 2].map((slotIdx) => {
                const fav = member.favorites[slotIdx];
                if (fav) {
                  return (
                    <div key={fav.id} className="animate-badge-pop w-16 shrink-0 lg:w-full">
                      <div className="relative">
                        <Poster item={fav} compact />
                        <button
                          type="button"
                          aria-label={`Quitar ${fav.title}`}
                          onClick={() => onToggleTitle(fav)}
                          className="absolute -top-2 -right-2 flex h-7 w-7 items-center justify-center rounded-full bg-[#23201C] text-[#F3EFE8] ring-1 ring-[#3D3730] transition-colors duration-150 hover:bg-[#D9584A] hover:text-[#0D0C0B] hover:ring-[#D9584A]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="mt-1.5 hidden truncate text-[11px] font-medium text-[#C2B9AC] lg:block">
                        {fav.title}
                      </p>
                    </div>
                  );
                }
                return (
                  <div
                    key={`empty-${slotIdx}`}
                    className="font-editorial font-num flex aspect-[2/3] w-16 shrink-0 items-center justify-center rounded-md border border-dashed border-[#3D3730] bg-[#161412] text-sm font-medium text-[#968D81] lg:w-full"
                  >
                    {slotIdx + 1}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setFiltersOpen((prev) => !prev)}
          aria-expanded={filtersOpen}
          className="flex min-h-[40px] w-full items-center justify-between gap-3 py-3 text-left text-xs transition-colors duration-150 hover:text-[#E89B3C]"
        >
          <span className="font-semibold text-[#F5EFE6]">Filtros opcionales</span>
          <span className="flex items-center gap-2 text-[#B9AA99]">
            <span className="truncate">
              {runtimeLabel} · {genresSummary}
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                filtersOpen ? "rotate-180 text-[#E89B3C]" : ""
              }`}
            />
          </span>
        </button>

        {filtersOpen && (
          <div className="animate-panel-reveal space-y-4 border-t border-[#312822]/60 py-4">
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[#B9AA99]">Duración máxima</span>
              <div className="flex flex-wrap gap-1.5">
                {RUNTIME_OPTIONS.map((opt) => {
                  const active = member.maxRuntimeMinutes === opt.value;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => onUpdate({ ...member, maxRuntimeMinutes: opt.value })}
                      className={`min-h-[32px] rounded-md px-3 py-1.5 text-xs transition-colors duration-150 ${
                        active
                          ? "bg-[#E89B3C]/15 font-semibold text-[#E89B3C] ring-1 ring-[#E89B3C]/60"
                          : "bg-[#1A1512] font-medium text-[#B9AA99] hover:bg-[#26201B] hover:text-[#F5EFE6]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[#B9AA99]">Géneros a evitar</span>
              <div className="flex flex-wrap gap-1.5">
                {availableGenres.map((genre) => {
                  const avoided = member.avoidedGenres.includes(genre);
                  return (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => toggleAvoidGenre(genre)}
                      className={`min-h-[32px] rounded-md px-2.5 py-1.5 text-xs transition-colors duration-150 ${
                        avoided
                          ? "bg-[#E06352]/12 font-semibold text-[#E06352] line-through ring-1 ring-[#E06352]/60"
                          : "bg-[#1A1512] text-[#B9AA99] hover:bg-[#26201B] hover:text-[#F5EFE6]"
                      }`}
                    >
                      {genre}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
