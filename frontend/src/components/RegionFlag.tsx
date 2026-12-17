import type { RegionCode } from "../types";

interface RegionFlagProps {
  region: RegionCode;
  className?: string;
}

export function RegionFlag({ region, className = "" }: RegionFlagProps) {
  const baseClass = `h-3.5 w-5 shrink-0 rounded-[2px] ring-1 ring-white/15 ${className}`;

  switch (region) {
    case "MX":
      return (
        <svg viewBox="0 0 21 15" aria-hidden="true" className={baseClass}>
          <rect width="7" height="15" x="0" y="0" fill="#006847" />
          <rect width="7" height="15" x="7" y="0" fill="#F8F6F2" />
          <rect width="7" height="15" x="14" y="0" fill="#CE1126" />
          <path d="M9.2 6.2c.6-.5 2-.5 2.6 0l-.4 2.2-1.8.4-.4-2.6Z" fill="#7A542E" />
          <path d="M8.8 8.3c.9.9 2.5.9 3.4 0" stroke="#006847" strokeWidth="0.9" fill="none" />
        </svg>
      );
    case "CO":
      return (
        <svg viewBox="0 0 21 15" aria-hidden="true" className={baseClass}>
          <rect width="21" height="7.5" x="0" y="0" fill="#FCD116" />
          <rect width="21" height="3.75" x="0" y="7.5" fill="#003893" />
          <rect width="21" height="3.75" x="0" y="11.25" fill="#CE1126" />
        </svg>
      );
    case "AR":
      return (
        <svg viewBox="0 0 21 15" aria-hidden="true" className={baseClass}>
          <rect width="21" height="5" x="0" y="0" fill="#74ACDF" />
          <rect width="21" height="5" x="0" y="5" fill="#F8F6F2" />
          <rect width="21" height="5" x="0" y="10" fill="#74ACDF" />
          <polygon
            points="10.5,5.6 11.1,6.8 12.4,6.9 11.4,7.7 11.7,9 10.5,8.3 9.3,9 9.6,7.7 8.6,6.9 9.9,6.8"
            fill="#F6B40E"
          />
        </svg>
      );
    case "CL":
      return (
        <svg viewBox="0 0 21 15" aria-hidden="true" className={baseClass}>
          <rect width="21" height="7.5" x="0" y="0" fill="#F8F6F2" />
          <rect width="21" height="7.5" x="0" y="7.5" fill="#D52B1E" />
          <rect width="8.5" height="7.5" x="0" y="0" fill="#0039A6" />
          <polygon
            points="4.25,1.8 4.8,3.2 6.3,3.2 5.1,4.1 5.5,5.5 4.25,4.6 3,5.5 3.4,4.1 2.2,3.2 3.7,3.2"
            fill="#F8F6F2"
          />
        </svg>
      );
    case "PE":
      return (
        <svg viewBox="0 0 21 15" aria-hidden="true" className={baseClass}>
          <rect width="7" height="15" x="0" y="0" fill="#D91023" />
          <rect width="7" height="15" x="7" y="0" fill="#F8F6F2" />
          <rect width="7" height="15" x="14" y="0" fill="#D91023" />
        </svg>
      );
    case "ES":
      return (
        <svg viewBox="0 0 21 15" aria-hidden="true" className={baseClass}>
          <rect width="21" height="3.75" x="0" y="0" fill="#AA151B" />
          <rect width="21" height="7.5" x="0" y="3.75" fill="#F1BF00" />
          <rect width="21" height="3.75" x="0" y="11.25" fill="#AA151B" />
          <rect width="2.4" height="3.4" x="4.5" y="5.8" rx="0.5" fill="#AA151B" />
          <rect width="1.6" height="0.9" x="4.9" y="4.7" fill="#C98A16" />
        </svg>
      );
    case "US":
      return (
        <svg viewBox="0 0 21 15" aria-hidden="true" className={baseClass}>
          <rect width="21" height="15" x="0" y="0" fill="#F8F6F2" />
          <rect width="21" height="2.2" x="0" y="0" fill="#B22234" />
          <rect width="21" height="2.2" x="0" y="4.3" fill="#B22234" />
          <rect width="21" height="2.2" x="0" y="8.5" fill="#B22234" />
          <rect width="21" height="2.3" x="0" y="12.7" fill="#B22234" />
          <rect width="9.5" height="8.5" x="0" y="0" fill="#3C3B6E" />
          <path
            d="M2 2h1v1H2zm3 0h1v1H5zm3 0h1v1H8zM3.5 4h1v1h-1zm3 0h1v1h-1zM2 6h1v1H2zm3 0h1v1H5zm3 0h1v1H8z"
            fill="#F8F6F2"
          />
        </svg>
      );
  }
}
