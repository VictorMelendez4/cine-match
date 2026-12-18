import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ALL_REGIONS, REGION_LABELS, type RegionCode } from "../types";
import { RegionFlag } from "./RegionFlag";

interface RegionMenuProps {
  value: RegionCode;
  onChange: (region: RegionCode) => void;
}

export function RegionMenu({ value, onChange }: RegionMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        window.requestAnimationFrame(() => {
          const idx = ALL_REGIONS.indexOf(value);
          optionRefs.current[Math.max(0, idx)]?.focus();
        });
      }
    }
  };

  const handleOptionKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      optionRefs.current[(idx + 1) % ALL_REGIONS.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      optionRefs.current[(idx - 1 + ALL_REGIONS.length) % ALL_REGIONS.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      optionRefs.current[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      optionRefs.current[ALL_REGIONS.length - 1]?.focus();
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={`País del catálogo: ${REGION_LABELS[value]}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        className="inline-flex min-h-[28px] cursor-pointer items-center gap-2 rounded border border-[#312822] bg-[#1A1512] px-2.5 py-1 text-xs transition-[background-color,border-color,transform] duration-100 ease-out hover:border-[#4A3D34] hover:bg-[#26201B] active:scale-[0.97]"
      >
        <RegionFlag region={value} />
        <span className="font-medium whitespace-nowrap text-[#F5EFE6] sm:hidden">{value}</span>
        <span className="hidden font-medium whitespace-nowrap text-[#F5EFE6] sm:inline">
          {REGION_LABELS[value]}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 text-[#9B8C7D] transition-transform duration-150 ${
            open ? "rotate-180 text-[#E89B3C]" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Seleccionar país del catálogo"
          className="animate-menu-pop absolute top-full left-0 z-40 mt-1.5 w-48 overscroll-contain rounded-md border border-[#4A3D34] bg-[#1A1512] py-1 shadow-[0_12px_28px_rgba(0,0,0,0.6)]"
        >
          {ALL_REGIONS.map((code, idx) => {
            const isSelected = code === value;
            return (
              <button
                key={code}
                ref={(el) => {
                  optionRefs.current[idx] = el;
                }}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(code);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                onKeyDown={(e) => handleOptionKeyDown(e, idx)}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors duration-100 focus-visible:bg-[#26201B] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#E89B3C] ${
                  isSelected
                    ? "bg-[#26201B] text-[#F5EFE6]"
                    : "text-[#B9AA99] hover:bg-[#26201B]/70 hover:text-[#F5EFE6]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <RegionFlag region={code} />
                  <span className={isSelected ? "font-semibold" : "font-medium"}>
                    {REGION_LABELS[code]}
                  </span>
                </span>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#E89B3C]" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
