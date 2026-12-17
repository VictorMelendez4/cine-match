import type { PlatformId } from "../types";

interface PlatformIconProps {
  platform: PlatformId;
  size?: "xs" | "sm" | "md";
  className?: string;
}

const SIZE_CONFIG: Record<
  NonNullable<PlatformIconProps["size"]>,
  { px: number; classes: string }
> = {
  xs: { px: 14, classes: "h-3.5 w-3.5 rounded-[3px]" },
  sm: { px: 16, classes: "h-4 w-4 rounded-[4px]" },
  md: { px: 18, classes: "h-[18px] w-[18px] rounded-[4px]" },
};

export function PlatformIcon({ platform, size = "sm", className = "" }: PlatformIconProps) {
  const { px, classes } = SIZE_CONFIG[size];
  return (
    <img
      src={`/platforms/${platform}.png`}
      alt=""
      aria-hidden="true"
      width={px}
      height={px}
      decoding="async"
      className={`shrink-0 object-cover ${classes} ${className}`}
    />
  );
}
