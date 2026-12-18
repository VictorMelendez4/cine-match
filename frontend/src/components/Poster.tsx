import { memo, useEffect, useRef, useState } from "react";
import type { TitleItem } from "../types";
import { isSafePosterUrl } from "../utils/urlSafety";

interface PosterProps {
  item: Pick<TitleItem, "id" | "title" | "year" | "poster_url" | "media_type">;
  className?: string;
  compact?: boolean;
}

const POSTER_PALETTES = [
  { bg: "#261C16", accent: "#E89B3C" },
  { bg: "#2B1B18", accent: "#E06352" },
  { bg: "#1B2028", accent: "#8FA8D8" },
  { bg: "#21241A", accent: "#C5B37B" },
  { bg: "#271B22", accent: "#D998B4" },
  { bg: "#192322", accent: "#7AB8B2" },
];

function getPaletteIndex(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return hash % POSTER_PALETTES.length;
}

export const Poster = memo(function Poster({
  item,
  className = "",
  compact = false,
}: PosterProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const safeUrl = isSafePosterUrl(item.poster_url) ? item.poster_url : "";

  useEffect(() => {
    setFailed(false);
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [safeUrl]);

  const showImage = Boolean(safeUrl) && !failed;
  const palette = POSTER_PALETTES[getPaletteIndex(item.id)];

  return (
    <div
      className={`relative aspect-[2/3] w-full overflow-hidden rounded-[6px] bg-[#161412] ${
        showImage ? "ring-1 ring-inset ring-white/10" : "border border-[#282420]"
      } ${className}`}
    >
      {showImage ? (
        <>
          {!loaded && <div aria-hidden="true" className="poster-shimmer absolute inset-0" />}
          <img
            ref={imgRef}
            src={safeUrl}
            alt={item.title}
            width={200}
            height={300}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
            onError={() => {
              setFailed(true);
              setLoaded(true);
            }}
            className={`h-full w-full object-cover transition-[opacity,transform] duration-200 ease-out group-hover:scale-[1.02] ${
              loaded ? "scale-100 opacity-100" : "scale-[1.015] opacity-0"
            }`}
          />
        </>
      ) : (
        <div
          style={{ backgroundColor: palette.bg }}
          className="flex h-full w-full flex-col justify-between p-2.5 text-left"
        >
          <span
            style={{ color: palette.accent }}
            className={`font-num ${
              compact ? "text-[9px]" : "text-[10px]"
            } font-semibold tracking-wider uppercase`}
          >
            {item.media_type === "movie" ? "Película" : "Serie"}
          </span>
          <p
            className={`line-clamp-3 leading-tight font-bold text-[#F5EFE6] ${
              compact ? "text-[10px]" : "text-xs"
            }`}
          >
            {item.title}
          </p>
          <div className="border-t border-[#F5EFE6]/15 pt-1">
            <span
              className={`font-num ${
                compact ? "text-[9px]" : "text-[10px]"
              } text-[#B9AA99]`}
            >
              {item.year}
            </span>
          </div>
        </div>
      )}
    </div>
  );
});
