import { Check, Plus } from "lucide-react";
import type { ParticipantDraft } from "../types";
import { isSafePosterUrl } from "../utils/urlSafety";

interface ParticipantTabsProps {
  members: ParticipantDraft[];
  activeIndex: number;
  onSelect: (index: number) => void;
  onAdd: () => void;
}

export function ParticipantTabs({
  members,
  activeIndex,
  onSelect,
  onAdd,
}: ParticipantTabsProps) {
  return (
    <nav
      aria-label="Integrantes de la sesión"
      role="tablist"
      className="flex flex-wrap items-center gap-1 border-b border-[#282420] pt-2 pb-2 lg:flex-col lg:items-stretch lg:gap-1 lg:pt-0 lg:pb-4"
    >
      {members.map((m, idx) => {
        const isActive = idx === activeIndex;
        const memberDone = m.name.trim().length > 0 && m.favorites.length >= 2;
        const displayName = m.name.trim() || `Persona ${idx + 1}`;
        return (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelect(idx)}
            className={`inline-flex min-h-[38px] shrink-0 items-center gap-2.5 rounded-md border px-3 py-2 text-xs font-semibold whitespace-nowrap transition-[background-color,color,border-color,transform] duration-100 ease-out active:scale-[0.985] lg:w-full lg:justify-between ${
              isActive
                ? "border-[#E5A93B]/60 bg-[#161412] text-[#F3EFE8]"
                : "border-transparent bg-transparent text-[#968D81] hover:border-[#282420] hover:bg-[#161412]/60 hover:text-[#F3EFE8]"
            }`}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span
                className={`font-num flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-semibold ${
                  isActive
                    ? "bg-[#E5A93B] text-[#141009]"
                    : memberDone
                      ? "bg-[#23201C] text-[#E5A93B]"
                      : "bg-[#161412] text-[#968D81]"
                }`}
              >
                {idx + 1}
              </span>
              <span className="truncate">{displayName}</span>
            </span>

            <span className="flex shrink-0 items-center gap-1.5">
              {m.favorites.length > 0 && (
                <span className="hidden items-center -space-x-1 lg:flex" aria-hidden="true">
                  {m.favorites.slice(0, 3).map((fav) =>
                    isSafePosterUrl(fav.poster_url) ? (
                      <img
                        key={fav.id}
                        src={fav.poster_url}
                        alt=""
                        width={16}
                        height={24}
                        referrerPolicy="no-referrer"
                        className="h-6 w-4 rounded-[2px] object-cover ring-1 ring-[#0D0C0B]"
                      />
                    ) : null
                  )}
                </span>
              )}
              {memberDone ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-[#E5A93B]" aria-hidden="true" />
              ) : (
                <span className="font-num shrink-0 text-[11px] font-medium text-[#968D81]">
                  {m.favorites.length}/3
                </span>
              )}
            </span>
          </button>
        );
      })}

      {members.length < 5 && (
        <button
          type="button"
          onClick={onAdd}
          aria-label="Agregar persona"
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-md border border-dashed border-[#282420] px-3 py-2 text-xs font-medium whitespace-nowrap text-[#968D81] transition-[color,border-color,background-color] duration-150 hover:border-[#3D3730] hover:bg-[#161412]/50 hover:text-[#E5A93B] lg:mt-1 lg:w-full lg:justify-start"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Persona
        </button>
      )}
    </nav>
  );
}
