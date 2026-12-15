import { PLATFORM_DOT_COLORS, PLATFORM_LABELS, type PlatformId } from "../types";

interface PlatformSelectorProps {
  selectedPlatforms: PlatformId[];
  onTogglePlatform: (platform: PlatformId) => void;
}

const ALL_PLATFORMS: PlatformId[] = ["netflix", "prime", "max", "disney", "apple_tv"];

export function PlatformSelector({
  selectedPlatforms,
  onTogglePlatform,
}: PlatformSelectorProps) {
  return (
    <section
      aria-label="Plataformas en México"
      className="border-b border-[#2C3440] py-2.5"
    >
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        <span className="shrink-0 pr-1 text-xs font-medium text-[#99AABB]">MX:</span>
        {ALL_PLATFORMS.map((plat) => {
          const active = selectedPlatforms.includes(plat);
          return (
            <button
              key={plat}
              type="button"
              onClick={() => onTogglePlatform(plat)}
              aria-pressed={active}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-[4px] border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition ${
                active
                  ? "border-[#455468] bg-[#1C2228] text-[#F4F6F8]"
                  : "border-[#2C3440] bg-transparent text-[#667788] opacity-55 hover:opacity-85"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${PLATFORM_DOT_COLORS[plat]} ${
                  active ? "opacity-100" : "opacity-50"
                }`}
              />
              {PLATFORM_LABELS[plat]}
            </button>
          );
        })}
      </div>
    </section>
  );
}
