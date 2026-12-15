import { Clock, Trash2, User } from "lucide-react";
import type { ParticipantDraft, TitleItem } from "../types";
import { TitleSearch } from "./TitleSearch";

interface MemberCardProps {
  member: ParticipantDraft;
  index: number;
  availableGenres: string[];
  canRemove: boolean;
  onUpdate: (updated: ParticipantDraft) => void;
  onRemove: () => void;
}

const RUNTIME_OPTIONS: { label: string; value: number | null }[] = [
  { label: "Sin límite", value: null },
  { label: "Máx 60 min (Series/Cortas)", value: 60 },
  { label: "Máx 105 min", value: 105 },
  { label: "Máx 125 min", value: 125 },
  { label: "Máx 150 min", value: 150 },
];

export function MemberCard({
  member,
  index,
  availableGenres,
  canRemove,
  onUpdate,
  onRemove,
}: MemberCardProps) {
  const handleAddTitle = (title: TitleItem) => {
    if (member.favorites.length >= 3) return;
    if (member.favorites.some((f) => f.id === title.id)) return;
    onUpdate({ ...member, favorites: [...member.favorites, title] });
  };

  const handleRemoveTitle = (titleId: string) => {
    onUpdate({
      ...member,
      favorites: member.favorites.filter((f) => f.id !== titleId),
    });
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

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/70 p-4 shadow-lg">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-1 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-xs font-bold text-amber-400">
              <User className="h-3.5 w-3.5" />
            </span>
            <input
              type="text"
              value={member.name}
              onChange={(e) => onUpdate({ ...member, name: e.target.value })}
              placeholder={`Persona ${index + 1}`}
              maxLength={40}
              className="w-full rounded-lg border border-transparent bg-slate-950/60 px-2.5 py-1 text-sm font-semibold text-slate-100 focus:border-amber-500 focus:outline-none"
            />
          </div>
          {canRemove && (
            <button
              type="button"
              aria-label={`Eliminar a ${member.name || `Persona ${index + 1}`}`}
              onClick={onRemove}
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-red-500/10 hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-medium text-slate-300">
              Títulos favoritos ({member.favorites.length}/3)
            </label>
            <span
              className={`text-[11px] ${
                member.favorites.length >= 2 ? "text-emerald-400" : "text-amber-400"
              }`}
            >
              {member.favorites.length >= 2 ? "Listo" : "Mínimo 2"}
            </span>
          </div>
          <TitleSearch
            selectedTitles={member.favorites}
            onAddTitle={handleAddTitle}
            onRemoveTitle={handleRemoveTitle}
          />
        </div>

        <div>
          <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            Duración máxima
          </label>
          <select
            value={member.maxRuntimeMinutes ?? ""}
            onChange={(e) =>
              onUpdate({
                ...member,
                maxRuntimeMinutes: e.target.value ? Number(e.target.value) : null,
              })
            }
            className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
          >
            {RUNTIME_OPTIONS.map((opt) => (
              <option key={opt.label} value={opt.value ?? ""}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-300">
            Géneros a evitar
          </label>
          <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto pr-1">
            {availableGenres.map((genre) => {
              const avoided = member.avoidedGenres.includes(genre);
              return (
                <button
                  key={genre}
                  type="button"
                  onClick={() => toggleAvoidGenre(genre)}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                    avoided
                      ? "border-rose-500/50 bg-rose-500/20 text-rose-200 line-through"
                      : "border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                  }`}
                >
                  {genre}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </article>
  );
}
