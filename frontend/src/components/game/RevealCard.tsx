import {
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  ExternalLink,
  Film,
  Play,
  RotateCcw,
  Share2,
  Star,
  Ticket,
} from "lucide-react";
import { useEffect, useState } from "react";
import { PLATFORM_LABELS, type TitleItem } from "../../types";
import type { GameMode, GameRevealPayload } from "../../types/game";
import { trackEvent } from "../../utils/analytics";
import { copyTextWithFallback } from "../../utils/clipboard";
import {
  getWonByLabel,
  buildShareSummaryText,
  shareNightCard,
} from "../../utils/shareNightCard";
import { getPlatformSearchUrl, getTrailerSearchUrl } from "../../utils/watchLinks";
import { PlatformIcon } from "../PlatformIcon";
import { Poster } from "../Poster";

interface RevealCardProps {
  reveal: GameRevealPayload;
  mode?: GameMode;
  nightNumber?: number;
  playerNames?: string[];
  skipClimax?: boolean;
  finalists?: TitleItem[];
  deckReasons?: Record<string, string>;
  savedToWatchlist: boolean;
  isInWatchlist?: (id: string) => boolean;
  onToggleWatchlist: (item: TitleItem) => void;
  onPlayAgain: () => void;
  onExit?: () => void;
}

const CLIMAX_CAPTIONS: Record<number, string> = {
  3: "Cruzando las elecciones…",
  2: "Abriendo los sobres secretos…",
  1: "¡Ya tenemos ganadora!",
};

const SOLO_CLIMAX_CAPTIONS: Record<number, string> = {
  3: "Preparando tu noche…",
  2: "Afina las palomitas…",
  1: "¡Tu elegida de hoy!",
};

function shouldRunRevealClimax(skipClimax?: boolean): boolean {
  if (skipClimax) return false;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function RevealCard({
  reveal,
  mode = "couple",
  nightNumber,
  playerNames = [],
  skipClimax = false,
  finalists = [],
  deckReasons,
  savedToWatchlist,
  isInWatchlist,
  onToggleWatchlist,
  onPlayAgain,
  onExit,
}: RevealCardProps) {
  const { winner } = reveal;
  const primaryPlatform = winner.platforms_mx[0] ?? null;
  const winnerReason = deckReasons?.[winner.id];
  const proposalAuthor = reveal.revealed_proposals[winner.id];
  const alternatives = finalists.filter((f) => f.id !== winner.id);

  const [countdown, setCountdown] = useState<number | null>(() =>
    shouldRunRevealClimax(skipClimax) ? 3 : null
  );
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
  }, []);

  useEffect(() => {
    if (countdown === null) return undefined;
    const timer = window.setTimeout(() => {
      setCountdown((prev) => (prev !== null && prev > 1 ? prev - 1 : null));
    }, 520);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  useEffect(() => {
    if (!shareFeedback) return undefined;
    const timer = window.setTimeout(() => setShareFeedback(null), 2800);
    return () => window.clearTimeout(timer);
  }, [shareFeedback]);

  useEffect(() => {
    if (!copyFeedback) return undefined;
    const timer = window.setTimeout(() => setCopyFeedback(null), 2800);
    return () => window.clearTimeout(timer);
  }, [copyFeedback]);

  const handleShareCard = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      const result = await shareNightCard({
        reveal,
        mode,
        nightNumber,
        playerNames,
      });
      if (result === "shared") {
        setShareFeedback("¡Compartida!");
        trackEvent({ event: "share_triggered", mode, channel: "card_shared" });
      } else if (result === "downloaded") {
        setShareFeedback("Tarjeta PNG guardada");
        trackEvent({ event: "share_triggered", mode, channel: "card_downloaded" });
      } else if (result === "copied") {
        setShareFeedback("Resumen copiado");
        trackEvent({ event: "share_triggered", mode, channel: "copy_summary" });
      }
    } finally {
      setSharing(false);
    }
  };

  const handleCopySummary = async () => {
    const text = buildShareSummaryText({ reveal, mode, nightNumber, playerNames });
    const ok = await copyTextWithFallback(text);
    if (ok) {
      trackEvent({ event: "share_triggered", mode, channel: "copy_summary" });
    }
    setCopyFeedback(ok ? "Copiado para WhatsApp" : "No se pudo copiar");
  };

  if (countdown !== null) {
    return (
      <section
        aria-live="polite"
        onClick={() => setCountdown(null)}
        className="mx-auto max-w-3xl cursor-pointer rounded-xl border border-[#222631] border-t-2 border-t-[#1D63DC] bg-[#0E1015] px-6 py-16 text-center premiere-stage"
      >
        <p className="text-xs font-semibold tracking-[0.16em] text-[#609BFF] uppercase">
          {nightNumber && nightNumber > 0 ? `Noche #${nightNumber} · Revelación` : "Revelación"}
        </p>
        <div
          key={countdown}
          className="font-num animate-countdown-beat my-6 text-7xl font-bold leading-none text-[#FFFFFF] sm:text-8xl"
        >
          {countdown}
        </div>
        <p className="text-sm font-medium text-[#B4BCCB]">
          {(mode === "solo" ? SOLO_CLIMAX_CAPTIONS[countdown] : CLIMAX_CAPTIONS[countdown]) ??
            "¡Ya tenemos ganadora!"}
        </p>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setCountdown(null);
          }}
          className="mt-8 inline-flex min-h-[36px] items-center rounded-md border border-[#343A4B] bg-[#0E1015] px-4 py-1.5 text-xs font-medium text-[#B4BCCB] transition-colors hover:border-[#609BFF]/60 hover:text-[#FFFFFF]"
        >
          Saltar conteo
        </button>
      </section>
    );
  }

  return (
    <section className="animate-premiere-unveil mx-auto max-w-3xl space-y-6">
      <div className="premiere-stage rounded-xl border-t-2 border-t-[#1D63DC] border-x border-b border-[#222631] p-5 sm:p-8">
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-[180px_1fr]">
          <div className="mx-auto w-40 sm:w-full">
            <Poster item={winner} />
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#609BFF]">
                  <Film className="h-3.5 w-3.5" aria-hidden="true" />
                  {getWonByLabel(reveal.won_by, mode)}
                </span>
                {nightNumber && nightNumber > 0 && (
                  <span className="font-num rounded-full border border-[#1D63DC]/60 bg-[#1D63DC]/18 px-2.5 py-0.5 text-[11px] font-semibold text-[#609BFF]">
                    Noche #{nightNumber}
                  </span>
                )}
              </div>
              <h2 className="font-editorial mt-1 text-3xl leading-tight font-semibold text-[#FFFFFF] sm:text-4xl">
                {winner.title}
              </h2>
              <p className="font-num mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[#B4BCCB]">
                <span>{winner.year}</span>
                <span>·</span>
                <span>{winner.media_type === "movie" ? "Película" : "Serie"}</span>
                <span>·</span>
                <span>
                  {winner.runtime_minutes} {winner.media_type === "tv" ? "min/ep" : "min"}
                </span>
                <span>·</span>
                <span className="inline-flex items-center gap-0.5 font-semibold text-[#609BFF]">
                  <Star className="h-3 w-3 fill-[#609BFF]" />
                  {winner.rating.toFixed(1)}
                </span>
              </p>
              <p className="mt-1 text-xs text-[#8E98AE]">{winner.genres.join(", ")}</p>
            </div>

            {typeof reveal.compatibility_pct === "number" && (
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-y border-[#222631] py-2.5">
                <div className="flex items-baseline gap-2">
                  <span className="font-num text-2xl font-bold leading-none text-[#609BFF]">
                    {reveal.compatibility_pct}%
                  </span>
                  <span className="text-xs font-semibold text-[#FFFFFF]">
                    {mode === "couple" ? "compatibles en cine" : "afinidad del grupo"}
                  </span>
                </div>
                {typeof reveal.compatibility_compared === "number" &&
                  reveal.compatibility_compared > 0 && (
                    <span className="font-num text-[11px] text-[#8E98AE]">
                      {mode === "couple" ? "Coincidieron" : "Acuerdo"} en{" "}
                      {reveal.compatibility_agreed ?? 0} de {reveal.compatibility_compared}
                    </span>
                  )}
              </div>
            )}

            {proposalAuthor && (
              <div
                role="status"
                className="animate-badge-pop flex items-center gap-2 rounded-lg border border-[#1D63DC]/50 bg-[#1D63DC]/15 px-3.5 py-2.5 text-xs font-semibold text-[#FFFFFF]"
              >
                <Ticket className="h-4 w-4 shrink-0 text-[#609BFF]" aria-hidden="true" />
                <span>Sorpresa: era la propuesta secreta de {proposalAuthor}</span>
              </div>
            )}

            <p className="text-pretty text-xs leading-relaxed text-[#B4BCCB] sm:text-sm">
              {winner.overview}
            </p>
            {winnerReason && (
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#609BFF]">
                <Film className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{winnerReason}</span>
              </p>
            )}

            {/* Primary watch actions */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {primaryPlatform && (
                <a
                  href={getPlatformSearchUrl(primaryPlatform, winner.title)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-md bg-[#1D63DC] px-4 py-2 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#1752B8]"
                >
                  <PlatformIcon platform={primaryPlatform} size="sm" />
                  <span>Ver en {PLATFORM_LABELS[primaryPlatform]}</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}

              <a
                href={getTrailerSearchUrl(winner.title, winner.year)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-[#343A4B] bg-[#0E1015] px-4 py-2 text-xs font-semibold text-[#FFFFFF] transition-colors hover:border-[#609BFF]/60 hover:text-[#609BFF]"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Ver tráiler
              </a>

              <button
                type="button"
                onClick={() => onToggleWatchlist(winner)}
                className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-medium transition-colors ${
                  savedToWatchlist
                    ? "border-[#1D63DC]/60 bg-[#1D63DC]/18 text-[#609BFF]"
                    : "border-[#222631] bg-[#0E1015] text-[#B4BCCB] hover:text-[#FFFFFF]"
                }`}
              >
                {savedToWatchlist ? (
                  <BookmarkCheck className="h-3.5 w-3.5" />
                ) : (
                  <Bookmark className="h-3.5 w-3.5" />
                )}
                {savedToWatchlist
                  ? mode === "solo"
                    ? "Guardada"
                    : "En Por ver juntos"
                  : "Guardar para otra noche"}
              </button>
            </div>

            {/* Share strip for WhatsApp / Stories */}
            <div className="flex flex-wrap items-center gap-2 border-t border-[#222631] pt-3">
              <button
                type="button"
                disabled={sharing}
                onClick={() => void handleShareCard()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#343A4B] bg-[#13161D] px-3.5 py-1.5 text-xs font-semibold text-[#FFFFFF] transition-colors hover:border-[#609BFF]/60 hover:text-[#609BFF] disabled:opacity-60"
              >
                {shareFeedback ? (
                  <Check className="h-3.5 w-3.5 text-[#609BFF]" aria-hidden="true" />
                ) : (
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{shareFeedback ?? "Compartir tarjeta"}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopySummary()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#222631] bg-[#0E1015] px-3.5 py-1.5 text-xs font-medium text-[#B4BCCB] transition-colors hover:border-[#343A4B] hover:text-[#FFFFFF]"
              >
                {copyFeedback ? (
                  <Check className="h-3.5 w-3.5 text-[#609BFF]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copyFeedback ?? "Copiar texto"}</span>
              </button>
            </div>

            {winner.platforms_mx.length > 1 && (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <span className="text-[11px] text-[#8E98AE]">También en:</span>
                {winner.platforms_mx.slice(1).map((plat) => (
                  <a
                    key={plat}
                    href={getPlatformSearchUrl(plat, winner.title)}
                    target="_blank"
                    rel="noopener noreferrer"
                    translate="no"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B4BCCB] hover:text-[#609BFF]"
                  >
                    <PlatformIcon platform={plat} size="xs" />
                    {PLATFORM_LABELS[plat]}
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Social insights — unified hairline-divided bar */}
      {reveal.insights.length > 0 && (
        <div className="divide-y divide-[#222631] border-y border-[#222631] sm:grid sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {reveal.insights.map((ins, idx) => (
            <div
              key={`${ins.kind}-${idx}`}
              style={{ ["--deal-delay" as string]: `${120 + idx * 90}ms` }}
              className="animate-card-deal px-1 py-4 sm:px-4 sm:first:pl-1 sm:last:pr-1"
            >
              <p className="text-xs font-semibold text-[#609BFF]">{ins.headline}</p>
              <p className="mt-1 text-xs leading-relaxed text-[#B4BCCB]">{ins.detail}</p>
            </div>
          ))}
        </div>
      )}

      {/* Secret vote tallies & veto reveal */}
      {mode !== "solo" && Object.keys(reveal.final_vote_tallies).length > 0 && (
        <div className="rounded-lg border border-[#222631] bg-[#0E1015] p-4">
          <p className="text-xs font-semibold text-[#FFFFFF]">Así quedaron los votos secretos</p>
          <ul className="mt-2.5 space-y-2 text-xs">
            {Object.entries(reveal.final_vote_tallies).map(([tid, voters]) => {
              const titleObj = finalists.find((f) => f.id === tid) ?? (tid === winner.id ? winner : null);
              return (
                <li key={tid} className="flex items-center justify-between gap-3 text-[#B4BCCB]">
                  <span className="font-medium text-[#FFFFFF]">{titleObj?.title ?? tid}</span>
                  <span className="font-num text-[#609BFF]">
                    {voters.length} ({voters.join(", ")})
                  </span>
                </li>
              );
            })}
          </ul>
          {reveal.vetoed_title && (
            <p className="mt-3 border-t border-[#222631] pt-2.5 text-xs text-[#EF4444]">
              Vetada antes de la final: {reveal.vetoed_title.title}
            </p>
          )}
        </div>
      )}

      {/* Runner-up & alternative finalists — open hairline-separated layout */}
      {alternatives.length > 0 && (
        <div className="space-y-3 border-t border-[#222631] pt-5 text-xs">
          <p className="font-semibold text-[#B4BCCB]">
            {mode === "solo"
              ? "¿Quieres cambiar rápido sin volver a elegir?"
              : "¿Quieren cambiar rápido sin volver a votar?"}
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {alternatives.map((other, idx) => {
              const altPlat = other.platforms_mx[0] ?? null;
              return (
                <div
                  key={other.id}
                  className="flex flex-col justify-between gap-2.5 border-b border-[#222631] pb-4 sm:border-b-0 sm:border-l sm:pb-0 sm:pl-4 sm:first:border-l-0 sm:first:pl-0"
                >
                  <div>
                    <span className="text-[10px] font-semibold tracking-wide text-[#609BFF] uppercase">
                      {idx === 0 ? "2º lugar" : "Finalista"}
                    </span>
                    <p className="mt-0.5 truncate text-sm font-semibold text-[#FFFFFF]">
                      {other.title}
                    </p>
                    <p className="font-num text-[11px] text-[#8E98AE]">
                      {other.year} · {other.runtime_minutes} min · {other.rating.toFixed(1)}★
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {altPlat && (
                      <a
                        href={getPlatformSearchUrl(altPlat, other.title)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md bg-[#13161D] px-2.5 py-1 text-[11px] font-semibold text-[#FFFFFF] hover:text-[#609BFF]"
                      >
                        <PlatformIcon platform={altPlat} size="xs" />
                        <span>Ver en {PLATFORM_LABELS[altPlat]}</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleWatchlist(other)}
                      className={`inline-flex min-h-[32px] items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] ${
                        isInWatchlist?.(other.id)
                          ? "border-[#1D63DC]/60 bg-[#1D63DC]/18 text-[#609BFF]"
                          : "border-[#222631] bg-[#0B0C10] text-[#B4BCCB] hover:border-[#609BFF]/50 hover:text-[#609BFF]"
                      }`}
                    >
                      {isInWatchlist?.(other.id) ? (
                        <>
                          <BookmarkCheck className="h-3 w-3" />
                          {mode === "solo" ? "Guardada" : "En Por ver juntos"}
                        </>
                      ) : (
                        <>
                          <Bookmark className="h-3 w-3" />
                          Guardar para otra noche
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-wrap justify-center gap-3 pt-2">
        <button
          type="button"
          onClick={onPlayAgain}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-[#343A4B] bg-[#0E1015] px-5 py-2 text-xs font-semibold text-[#FFFFFF] hover:border-[#609BFF]/60 hover:text-[#609BFF]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Jugar otra ronda
        </button>
        {onExit && (
          <button
            type="button"
            onClick={onExit}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-[#222631] bg-transparent px-4 py-2 text-xs font-medium text-[#B4BCCB] hover:text-[#FFFFFF]"
          >
            Salir
          </button>
        )}
      </div>
    </section>
  );
}
