import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useState } from "react";
import type { MediaTypeFilter, ParticipantDraft, TitleItem } from "../types";
import { Poster } from "./Poster";
import { TitleSearch } from "./TitleSearch";

interface MemberCardProps {
  member: ParticipantDraft;
  index: number;
  availableGenres: string[];
  canRemove: boolean;
  mediaTypeFilter: MediaTypeFilter;
  onChangeMediaType: (value: MediaTypeFilter) => void;
  onUpdate: (updated: ParticipantDraft) => void;
  onRemove: () => void;
}

const RUNTIME_OPTIONS: { label: string; value: number | null }[] = [
  { label: "Sin límite", value: null },
  { label: "60 min", value: 60 },
  { label: "105 min", value: 105 },
  { label: "125 min", value: 125 },
  { label: "150 min", value: 150 },
];

export function MemberCard({
  member,
  index,
  availableGenres,
  canRemove,
  mediaTypeFilter,
  onChangeMediaType,
  onUpdate,
  onRemove,
}: MemberCardProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);

  const handleToggleTitle = (title: TitleItem) => {
    const exists = member.favorites.some((f) => f.id === title.id);
    if (exists) {
      onUpdate({
        ...member,
        favorites: member.favorites.filter((f) => f.id !== title.id),
      });
      return;
    }
    if (member.favorites.length >= 3) return;
    onUpdate({ ...member, favorites: [...member.favorites, title] });
  };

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
    <section className="space-y-5 pt-4">
      {/* Editable name row */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex-1">
          <label htmlFor={`name-${member.id}`} className="sr-only">
            Nombre del integrante
          </label>
          <input
            id={`name-${member.id}`}
            type="text"
            value={member.name}
            onChange={(e) => onUpdate({ ...member, name: e.target.value })}
            placeholder={`Persona ${index + 1}`}
            maxLength={40}
            className="w-full border-b border-transparent bg-transparent py-1 text-lg font-semibold text-[#F4F6F8] placeholder:text-[#667788] focus:border-[#00E054] focus:outline-none"
          />
        </div>
        {canRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="text-xs font-medium text-[#99AABB] transition hover:text-[#F05252]"
          >
            Quitar persona
          </button>
        )}
      </div>

      {/* 3 numbered 2:3 favorite slots */}
      <div className="space-y-2">
        <div className="flex items-baseline justify-between">
          <span className="text-xs font-medium text-[#99AABB]">
            Elige 2 o 3 títulos que te gusten
          </span>
          <span
            className={`text-xs font-medium ${
              member.favorites.length >= 2 ? "text-[#00E054]" : "text-[#99AABB]"
            }`}
          >
            {member.favorites.length} de 3 elegidos
          </span>
        </div>

        <div className="flex items-center gap-3">
          {[0, 1, 2].map((slotIdx) => {
            const fav = member.favorites[slotIdx];
            if (fav) {
              return (
                <div key={fav.id} className="relative w-14 shrink-0 sm:w-16">
                  <Poster item={fav} compact />
                  <button
                    type="button"
                    aria-label={`Quitar ${fav.title}`}
                    onClick={() => handleToggleTitle(fav)}
                    className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-[#2C3440] bg-[#14181C] text-[#F4F6F8] hover:border-[#F05252] hover:text-[#F05252]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            }
            return (
              <div
                key={`empty-${slotIdx}`}
                className="flex aspect-[2/3] w-14 shrink-0 items-center justify-center rounded-[3px] border border-dashed border-[#2C3440] text-xs font-semibold text-[#667788] sm:w-16"
              >
                {slotIdx + 1}
              </div>
            );
          })}
        </div>
      </div>

      {/* Progressive disclosure for optional runtime & avoided genres */}
      <div className="border-y border-[#2C3440]">
        <button
          type="button"
          onClick={() => setFiltersOpen((prev) => !prev)}
          aria-expanded={filtersOpen}
          className="flex w-full items-center justify-between py-3 text-left text-xs transition hover:text-[#F4F6F8]"
        >
          <span className="font-medium text-[#F4F6F8]">Filtros opcionales</span>
          <span className="flex items-center gap-2 text-[#99AABB]">
            <span className="truncate">
              {runtimeLabel} · {genresSummary}
            </span>
            {filtersOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0" />
            )}
          </span>
        </button>

        {filtersOpen && (
          <div className="space-y-4 border-t border-[#2C3440] py-4">
            <div className="space-y-2">
              <span className="block text-xs font-medium text-[#99AABB]">Duración máxima</span>
              <div className="flex flex-wrap gap-1.5">
                {RUNTIME_OPTIONS.map((opt) => {
                  const active = member.maxRuntimeMinutes === opt.value;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => onUpdate({ ...member, maxRuntimeMinutes: opt.value })}
                      className={`rounded-[4px] border px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? "border-[#00E054] bg-[#00E054]/15 text-[#00E054]"
                          : "border-[#2C3440] text-[#99AABB] hover:border-[#455468] hover:text-[#F4F6F8]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-[#99AABB]">Géneros a evitar</span>
              <div className="flex flex-wrap gap-1.5">
                {availableGenres.map((genre) => {
                  const avoided = member.avoidedGenres.includes(genre);
                  return (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => toggleAvoidGenre(genre)}
                      className={`rounded-[4px] border px-2.5 py-1 text-xs transition ${
                        avoided
                          ? "border-[#F05252]/70 bg-[#F05252]/10 text-[#F05252] line-through"
                          : "border-[#2C3440] text-[#99AABB] hover:border-[#455468] hover:text-[#F4F6F8]"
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

      {/* Browsable 2:3 Poster Grid Picker */}
      <TitleSearch
        selectedTitles={member.favorites}
        onToggleTitle={handleToggleTitle}
        mediaTypeFilter={mediaTypeFilter}
        onChangeMediaType={onChangeMediaType}
      />
    </section>
  );
}
