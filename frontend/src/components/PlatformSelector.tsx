import {
  ALL_MOODS,
  MOOD_LABELS,
  PLATFORM_LABELS,
  REGION_LABELS,
  getPlatformsForRegion,
  type MoodId,
  type PlatformId,
  type RegionCode,
} from "../types";
import { PlatformIcon } from "./PlatformIcon";

interface PlatformSelectorProps {
  region: RegionCode;
  selectedPlatforms: PlatformId[];
  groupMood: MoodId;
  onTogglePlatform: (platform: PlatformId) => void;
  onChangeMood: (mood: MoodId) => void;
}

export function PlatformSelector({
  region,
  selectedPlatforms,
  groupMood,
  onTogglePlatform,
  onChangeMood,
}: PlatformSelectorProps) {
  const regionPlatforms = getPlatformsForRegion(region);

  return (
    <section aria-label="Plataformas y vibra del grupo" className="space-y-2.5 border-b border-[#312822] py-3">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 sm:gap-x-2">
        <span className="shrink-0 pr-2 text-xs font-semibold tracking-wide text-[#9B8C7D]">
          Catálogo {REGION_LABELS[region]}
        </span>
        {regionPlatforms.map((plat) => {
          const active = selectedPlatforms.includes(plat);
          return (
            <button
              key={plat}
              type="button"
              onClick={() => onTogglePlatform(plat)}
              aria-pressed={active}
              className={`inline-flex min-h-[30px] shrink-0 items-center gap-2 rounded border-b-2 px-2.5 py-1 text-xs whitespace-nowrap transition-[background-color,color,border-color,transform] duration-150 active:scale-[0.97] ${
                active
                  ? "border-[#E89B3C] bg-[#1A1512] font-semibold text-[#F5EFE6]"
                  : "border-transparent bg-transparent font-medium text-[#9B8C7D] hover:bg-[#1A1512] hover:text-[#B9AA99]"
              }`}
            >
              <PlatformIcon
                platform={plat}
                size="md"
                className={active ? "opacity-100" : "opacity-45"}
              />
              {PLATFORM_LABELS[plat]}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 border-t border-[#312822]/60 pt-2.5">
        <span className="shrink-0 pr-2 text-xs font-semibold tracking-wide text-[#9B8C7D]">
          Vibra de hoy
        </span>
        {ALL_MOODS.map((mood) => {
          const active = groupMood === mood;
          return (
            <button
              key={mood}
              type="button"
              onClick={() => onChangeMood(mood)}
              aria-pressed={active}
              className={`min-h-[28px] shrink-0 rounded px-2.5 py-1 text-xs whitespace-nowrap transition-colors duration-150 ${
                active
                  ? "bg-[#E89B3C]/15 font-semibold text-[#E89B3C] ring-1 ring-[#E89B3C]/50"
                  : "bg-transparent font-medium text-[#9B8C7D] hover:bg-[#1A1512] hover:text-[#F5EFE6]"
              }`}
            >
              {MOOD_LABELS[mood]}
            </button>
          );
        })}
      </div>
    </section>
  );
}
