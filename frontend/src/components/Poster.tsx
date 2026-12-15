import { useState } from "react";
import type { TitleItem } from "../types";

interface PosterProps {
  item: Pick<TitleItem, "id" | "title" | "year" | "poster_url" | "media_type">;
  className?: string;
  compact?: boolean;
}

const POSTER_PALETTES = [
  { bg: "#1D2B36", accent: "#00E054" },
  { bg: "#2B221E", accent: "#FF8000" },
  { bg: "#1E2633", accent: "#40BCF4" },
  { bg: "#25292E", accent: "#C5D0DC" },
  { bg: "#282128", accent: "#E09F3E" },
  { bg: "#1B2A26", accent: "#6EE7B7" },
];

function getPaletteIndex(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return hash % POSTER_PALETTES.length;
}

export function Poster({ item, className = "", compact = false }: PosterProps) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(item.poster_url) && !failed;
  const palette = POSTER_PALETTES[getPaletteIndex(item.id)];

  return (
    <div
      className={`relative aspect-[2/3] w-full overflow-hidden rounded-[3px] border border-white/10 bg-[#1C2228] ${className}`}
    >
      {showImage ? (
        <img
          src={item.poster_url}
          alt={item.title}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div
          style={{ backgroundColor: palette.bg }}
          className="flex h-full w-full flex-col justify-between p-2 text-left"
        >
          <span
            style={{ color: palette.accent }}
            className={`${compact ? "text-[8px]" : "text-[9px]"} font-semibold uppercase tracking-wider opacity-85`}
          >
            {item.media_type === "movie" ? "Film" : "Serie"}
          </span>
          <p
            className={`font-editorial line-clamp-3 leading-tight font-bold text-[#F4F6F8] ${
              compact ? "text-[10px]" : "text-xs"
            }`}
          >
            {item.title}
          </p>
          <div className="border-t border-white/15 pt-1">
            <span className={`${compact ? "text-[9px]" : "text-[10px]"} text-[#99AABB]`}>
              {item.year}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
