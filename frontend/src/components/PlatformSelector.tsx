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
    <section
      aria-label="Plataformas y vibra del grupo"
      className="flex flex-col gap-3 border-b border-[#282420] py-4 xl:flex-row xl:items-center xl:justify-between xl:gap-6"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="shrink-0 pr-2 text-[11px] font-semibold tracking-wide text-[#968D81]">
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
              className={`inline-flex min-h-[32px] shrink-0 items-center gap-2 rounded-md border px-2.5 py-1 text-xs whitespace-nowrap transition-[background-color,color,border-color,transform] duration-100 ease-out active:scale-[0.97] ${
                active
                  ? "border-[#3D3730] bg-[#1A1715] font-semibold text-[#F3EFE8]"
                  : "border-transparent bg-transparent font-medium text-[#968D81] hover:border-[#282420] hover:bg-[#161412] hover:text-[#C2B9AC]"
              }`}
            >
              <PlatformIcon
                platform={plat}
                size="md"
                className={active ? "opacity-100" : "opacity-40 grayscale-[30%]"}
              />
              <span translate="no">{PLATFORM_LABELS[plat]}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1 border-t border-[#282420]/70 pt-3 xl:shrink-0 xl:border-t-0 xl:border-l xl:border-[#282420] xl:pt-0 xl:pl-6">
        <span className="shrink-0 pr-2 text-[11px] font-semibold tracking-wide text-[#968D81]">
          Vibra
        </span>
        {ALL_MOODS.map((mood) => {
          const active = groupMood === mood;
          return (
            <button
              key={mood}
              type="button"
              onClick={() => onChangeMood(mood)}
              aria-pressed={active}
              className={`min-h-[30px] shrink-0 rounded-md px-2.5 py-1 text-xs whitespace-nowrap transition-[background-color,color,transform] duration-100 ease-out active:scale-[0.97] ${
                active
                  ? "bg-[#E5A93B]/15 font-semibold text-[#E5A93B] ring-1 ring-[#E5A93B]/45"
                  : "bg-transparent font-medium text-[#968D81] hover:bg-[#161412] hover:text-[#F3EFE8]"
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
