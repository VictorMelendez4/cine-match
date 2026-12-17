import { Check, Plus } from "lucide-react";
import type { ParticipantDraft } from "../types";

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
      className="flex flex-wrap items-center gap-x-1 gap-y-1 border-b border-[#312822] pt-2 lg:flex-col lg:items-stretch lg:gap-0.5 lg:pt-0 lg:pb-3"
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
            className={`-mb-px inline-flex min-h-[40px] shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors duration-150 lg:mb-0 lg:min-h-[34px] lg:w-full lg:justify-between lg:border-b-0 lg:border-l-2 lg:px-3 lg:py-1.5 ${
              isActive
                ? "border-[#E89B3C] text-[#F5EFE6] lg:bg-[#1A1512]/70"
                : "border-transparent text-[#9B8C7D] hover:text-[#F5EFE6] lg:hover:bg-[#1A1512]/40"
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                className={`font-num flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-semibold ${
                  isActive
                    ? "bg-[#E89B3C] text-[#1A1208]"
                    : memberDone
                      ? "bg-[#26201B] text-[#E89B3C]"
                      : "bg-[#1A1512] text-[#9B8C7D]"
                }`}
              >
                {idx + 1}
              </span>
              <span className="truncate">{displayName}</span>
            </span>
            {memberDone ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-[#E89B3C]" />
            ) : (
              <span className="font-num shrink-0 text-[11px] font-medium text-[#9B8C7D]">
                {m.favorites.length}/3
              </span>
            )}
          </button>
        );
      })}

      {members.length < 5 && (
        <button
          type="button"
          onClick={onAdd}
          aria-label="Agregar persona"
          className="-mb-px inline-flex min-h-[40px] shrink-0 items-center gap-1 border-b-2 border-transparent px-3 py-2 text-xs font-semibold whitespace-nowrap text-[#B9AA99] transition-colors duration-150 hover:text-[#E89B3C] lg:mb-0 lg:min-h-[34px] lg:w-full lg:justify-start lg:border-b-0 lg:border-l-2 lg:border-transparent lg:py-1.5"
        >
          <Plus className="h-3.5 w-3.5" />
          Persona
        </button>
      )}
    </nav>
  );
}
