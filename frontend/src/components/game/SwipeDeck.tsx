import { EyeOff, Film, Flame, Heart, Loader2, RotateCcw, Star, Users, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PLATFORM_LABELS, type TitleItem } from "../../types";
import type { GameMemberPublic, GameMode, SwipeAction } from "../../types/game";
import { PlatformIcon } from "../PlatformIcon";
import { Poster } from "../Poster";

interface SwipeDeckProps {
  mode: GameMode;
  deck: TitleItem[];
  deckReasons?: Record<string, string>;
  mySwipes: Record<string, SwipeAction>;
  usedSuperYes: boolean;
  isRescue?: boolean;
  members?: GameMemberPublic[];
  isHost?: boolean;
  loading?: boolean;
  playerLabel?: string;
  canUndo?: boolean;
  onUndo?: () => void;
  onSwipe: (titleId: string, action: SwipeAction) => void;
  onSkipRescue?: () => void;
  onAdvancePhase?: () => void;
}

export function SwipeDeck({
  mode,
  deck,
  deckReasons,
  mySwipes,
  usedSuperYes,
  isRescue = false,
  members = [],
  isHost = false,
  loading = false,
  playerLabel,
  canUndo = false,
  onUndo,
  onSwipe,
  onSkipRescue,
  onAdvancePhase,
}: SwipeDeckProps) {
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [overviewExpanded, setOverviewExpanded] = useState(false);
  const startXRef = useRef<number | null>(null);
  const dragXRef = useRef(0);

  const remaining = deck.filter((item) => !(item.id in mySwipes));
  const current = remaining[0] ?? null;
  const swipedCount = deck.length - remaining.length;
  const anyDone = !current || members.some((m) => m.swiped_count >= deck.length);
  const anyLagging = members.some((m) => m.swiped_count < deck.length);
  const canHostAdvance = Boolean(
    isHost && onAdvancePhase && members.length > 1 && anyDone && anyLagging
  );

  useEffect(() => {
    setOverviewExpanded(false);
  }, [current?.id]);

  useEffect(() => {
    if (!current || loading) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        onSwipe(current.id, "no");
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onSwipe(current.id, "yes");
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        onSwipe(current.id, "seen");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [current, loading, onSwipe]);

  const resetDrag = () => {
    startXRef.current = null;
    dragXRef.current = 0;
    setIsDragging(false);
    setDragX(0);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    startXRef.current = e.clientX;
    dragXRef.current = 0;
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startXRef.current === null) return;
    const nextX = Math.max(-140, Math.min(140, e.clientX - startXRef.current));
    dragXRef.current = nextX;
    setDragX(nextX);
  };

  const handlePointerUp = () => {
    if (startXRef.current === null || !current) return;
    const finalX = dragXRef.current;
    resetDrag();
    if (finalX > 75) {
      onSwipe(current.id, "yes");
    } else if (finalX < -75) {
      onSwipe(current.id, "no");
    }
  };

  const handlePointerCancel = () => {
    resetDrag();
  };

  if (!current) {
    return (
      <div className="mx-auto max-w-md space-y-5 py-12 text-center">
        <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#609BFF]" />
        <div className="space-y-1.5">
          <h2 className="font-editorial text-2xl font-semibold text-[#FFFFFF]">
            ¡Terminaste tus cartas!
          </h2>
          <p className="text-sm text-[#B4BCCB]">
            Esperando a que los demás terminen para revelar coincidencias…
          </p>
        </div>
        {members.length > 0 && (
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            {members.map((m) => (
              <span
                key={m.id}
                className={`font-num inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                  m.swiped_count >= deck.length
                    ? "bg-[#1D63DC]/18 text-[#609BFF]"
                    : "bg-[#0E1015] text-[#8E98AE]"
                }`}
              >
                <span>{m.name}</span>
                <span>
                  {m.swiped_count}/{deck.length}
                </span>
              </span>
            ))}
          </div>
        )}
        {canHostAdvance && (
          <div className="pt-2">
            <button
              type="button"
              disabled={loading}
              onClick={onAdvancePhase}
              className="inline-flex min-h-[38px] items-center justify-center rounded-md border border-[#343A4B] bg-[#0E1015] px-4 py-2 text-xs font-semibold text-[#FFFFFF] transition-colors hover:border-[#609BFF] hover:text-[#609BFF] disabled:opacity-50"
            >
              Cerrar fase con los listos
            </button>
          </div>
        )}
      </div>
    );
  }

  const dragIntent = dragX > 35 ? "yes" : dragX < -35 ? "no" : null;
  const currentReason = deckReasons?.[current.id];
  const isLongOverview = (current.overview?.length ?? 0) > 170;

  return (
    <section className="mx-auto max-w-md space-y-4">
      {isRescue && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[#1D63DC]/50 bg-[#1D63DC]/15 px-4 py-2.5 text-xs">
          <div className="min-w-0">
            <p className="font-semibold text-[#609BFF]">Ronda de rescate adaptativa</p>
            <p className="text-[#B4BCCB]">
              {mode === "solo"
                ? "6 cartas nuevas calibradas según lo que acabas de descartar."
                : "6 cartas nuevas calculadas justo en el punto medio de lo que acaban de elegir."}
            </p>
          </div>
          {onSkipRescue && (
            <button
              type="button"
              onClick={onSkipRescue}
              className="shrink-0 rounded-md bg-[#0E1015] px-3 py-1.5 font-semibold text-[#FFFFFF] hover:text-[#609BFF]"
            >
              Ir a Final de 3
            </button>
          )}
        </div>
      )}

      <div className="flex items-center justify-between text-xs text-[#8E98AE]">
        <span className="font-semibold text-[#FFFFFF]">
          {playerLabel ? `Turno de ${playerLabel}` : isRescue ? "Rescate" : "Tu mazo de hoy"}
        </span>
        <div className="flex items-center gap-2.5">
          {canUndo && onUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#B4BCCB] transition-colors hover:bg-[#191D27] hover:text-[#FFFFFF]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Deshacer
            </button>
          )}
          <span className="font-num">
            Carta {Math.min(swipedCount + 1, deck.length)} de {deck.length}
          </span>
        </div>
      </div>

      <div className="h-1 w-full overflow-hidden rounded-full bg-[#161A23]">
        <div
          className="h-full bg-[#1D63DC] transition-all duration-200"
          style={{ width: `${((swipedCount + 1) / Math.max(1, deck.length)) * 100}%` }}
        />
      </div>

      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        style={{
          transform: `translateX(${dragX}px) rotate(${dragX * 0.04}deg)`,
          transition: isDragging ? "none" : "transform 180ms ease-out",
          touchAction: "pan-y",
        }}
        className="relative overflow-hidden rounded-xl border border-[#222631] bg-[#0E1015] select-none"
      >
        {dragIntent && (
          <div
            className={`pointer-events-none absolute top-4 z-10 rounded-md px-3 py-1 text-xs font-bold tracking-wide uppercase ${
              dragIntent === "yes"
                ? "left-4 bg-[#1D63DC] text-[#FFFFFF]"
                : "right-4 bg-[#EF4444] text-[#FFFFFF]"
            }`}
          >
            {dragIntent === "yes" ? "Sí" : "No"}
          </div>
        )}

        <div className="grid grid-cols-[120px_1fr] gap-4 p-4 sm:grid-cols-[144px_1fr]">
          <div className="w-[120px] shrink-0 sm:w-[144px]">
            <Poster item={current} />
          </div>

          <div className="flex min-w-0 flex-col justify-between gap-2">
            <div>
              <h3 className="font-editorial text-xl leading-snug font-semibold text-[#FFFFFF]">
                {current.title}
              </h3>
              <p className="font-num mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#B4BCCB]">
                <span>{current.year}</span>
                <span>·</span>
                <span>{current.media_type === "movie" ? "Película" : "Serie"}</span>
                <span>·</span>
                <span>
                  {current.runtime_minutes} {current.media_type === "tv" ? "min/ep" : "min"}
                </span>
                <span className="inline-flex items-center gap-0.5 font-semibold text-[#609BFF]">
                  <Star className="h-3 w-3 fill-[#609BFF]" />
                  {current.rating.toFixed(1)}
                </span>
              </p>
              <p className="mt-1.5 text-xs text-[#8E98AE]">{current.genres.slice(0, 3).join(", ")}</p>
              {current.director && (
                <p className="mt-0.5 truncate text-[11px] text-[#B4BCCB]">
                  Dir. {current.director}
                </p>
              )}
            </div>

            {current.platforms_mx.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {current.platforms_mx.slice(0, 4).map((plat) => (
                  <span
                    key={plat}
                    translate="no"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#FFFFFF]"
                  >
                    <PlatformIcon platform={plat} size="xs" />
                    {PLATFORM_LABELS[plat]}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2 border-t border-[#222631] px-4 py-3">
          <p
            onClick={() => {
              if (isLongOverview) setOverviewExpanded((v) => !v);
            }}
            className={`text-xs leading-relaxed text-[#B4BCCB] ${
              overviewExpanded ? "" : "line-clamp-3"
            } ${isLongOverview ? "cursor-pointer" : ""}`}
          >
            {current.overview || "Sinopsis no disponible."}
          </p>
          {currentReason && (
            <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#609BFF]">
              <Film className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{currentReason}</span>
            </p>
          )}
        </div>
      </div>

      <div
        className={`grid gap-2.5 ${mode === "couple" || mode === "solo" ? "grid-cols-4" : "grid-cols-3"}`}
      >
        <button
          type="button"
          onClick={() => onSwipe(current.id, "no")}
          aria-label={`No me late ${current.title}`}
          className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-lg border border-[#222631] bg-[#0E1015] px-2 py-2 text-xs font-semibold text-[#B4BCCB] transition-colors hover:border-[#EF4444]/60 hover:text-[#EF4444] active:scale-[0.97]"
        >
          <X className="h-4 w-4" />
          <span>No</span>
        </button>

        <button
          type="button"
          onClick={() => onSwipe(current.id, "seen")}
          aria-label={`Ya vi ${current.title}`}
          className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-lg border border-[#222631] bg-[#0E1015] px-2 py-2 text-xs font-medium text-[#8E98AE] transition-colors hover:border-[#343A4B] hover:text-[#FFFFFF] active:scale-[0.97]"
        >
          <EyeOff className="h-4 w-4" />
          <span>Ya la vi</span>
        </button>

        <button
          type="button"
          onClick={() => onSwipe(current.id, "yes")}
          aria-label={`Sí quiero ver ${current.title}`}
          className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-lg bg-[#1D63DC] px-2 py-2 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#1752B8] active:scale-[0.97]"
        >
          <Heart className="h-4 w-4" />
          <span>Sí</span>
        </button>

        {(mode === "couple" || mode === "solo") && (
          <button
            type="button"
            disabled={usedSuperYes}
            onClick={() => onSwipe(current.id, "super_yes")}
            aria-label={`Súper Sí para ${current.title}`}
            className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-lg border border-[#1D63DC]/60 bg-[#1D63DC]/18 px-2 py-2 text-xs font-semibold text-[#609BFF] transition-colors hover:bg-[#1D63DC]/28 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Flame className="h-4 w-4" />
            <span>{usedSuperYes ? "Usado" : "Súper Sí"}</span>
          </button>
        )}
      </div>

      {members.length > 1 && (
        <div className="space-y-2 pt-1 text-center">
          <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-[#8E98AE]">
            <Users className="h-3 w-3 text-[#609BFF]" aria-hidden="true" />
            {members.map((m) => (
              <span key={m.id} className="font-num">
                {m.name}: {m.swiped_count}/{deck.length}
              </span>
            ))}
          </div>
          {canHostAdvance && (
            <button
              type="button"
              disabled={loading}
              onClick={onAdvancePhase}
              className="inline-flex min-h-[34px] items-center justify-center rounded-md border border-[#343A4B] bg-[#0E1015] px-3 py-1.5 text-[11px] font-semibold text-[#B4BCCB] transition-colors hover:border-[#609BFF] hover:text-[#609BFF] disabled:opacity-50"
            >
              Cerrar fase con los listos
            </button>
          )}
        </div>
      )}
    </section>
  );
}
