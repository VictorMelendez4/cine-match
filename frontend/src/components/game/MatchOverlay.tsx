import { ArrowRight, Check, Star } from "lucide-react";
import { PLATFORM_LABELS, type TitleItem } from "../../types";
import { PlatformIcon } from "../PlatformIcon";
import { Poster } from "../Poster";

interface MatchOverlayProps {
  matchedTitle: TitleItem;
  isSolo?: boolean;
  continueLabel?: string;
  hideContinue?: boolean;
  loading?: boolean;
  onAccept: () => void;
  onContinue: () => void;
}

export function MatchOverlay({
  matchedTitle,
  isSolo = false,
  continueLabel,
  hideContinue = false,
  loading = false,
  onAccept,
  onContinue,
}: MatchOverlayProps) {
  return (
    <section className="animate-console-settle mx-auto max-w-lg space-y-4 rounded-xl border border-[#1D63DC]/60 bg-[#0D111A] p-5 text-center">
      <div className="inline-flex items-center gap-2 rounded-full bg-[#1D63DC]/18 px-3.5 py-1 text-xs font-semibold text-[#609BFF]">
        <Check className="h-3.5 w-3.5" aria-hidden="true" />
        {isSolo ? "¡Tu elegida!" : "¡Match unánime!"}
      </div>

      <div className="mx-auto w-32 sm:w-36">
        <Poster item={matchedTitle} />
      </div>

      <div className="space-y-1.5">
        <h2 className="font-editorial text-3xl font-semibold text-[#FFFFFF]">
          {matchedTitle.title}
        </h2>
        <p className="font-num flex items-center justify-center gap-2 text-xs text-[#B4BCCB]">
          <span>{matchedTitle.year}</span>
          <span>·</span>
          <span>
            {matchedTitle.runtime_minutes}{" "}
            {matchedTitle.media_type === "tv" ? "min/ep" : "min"}
          </span>
          <span>·</span>
          <span className="inline-flex items-center gap-0.5 text-[#609BFF]">
            <Star className="h-3 w-3 fill-[#609BFF]" />
            {matchedTitle.rating.toFixed(1)}
          </span>
        </p>
        <p className="text-xs text-[#8E98AE]">{matchedTitle.genres.join(", ")}</p>
      </div>

      {matchedTitle.platforms_mx.length > 0 && (
        <div className="flex flex-wrap justify-center gap-3">
          {matchedTitle.platforms_mx.map((plat) => (
            <span
              key={plat}
              translate="no"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FFFFFF]"
            >
              <PlatformIcon platform={plat} size="sm" />
              {PLATFORM_LABELS[plat]}
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
        <button
          type="button"
          disabled={loading}
          onClick={onAccept}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-md bg-[#1D63DC] px-5 py-2 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#1752B8] disabled:opacity-50"
        >
          <Check className="h-4 w-4" />
          ¡Verla hoy!
        </button>
        {!hideContinue && (
          <button
            type="button"
            disabled={loading}
            onClick={onContinue}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-md border border-[#343A4B] bg-[#0E1015] px-4 py-2 text-xs font-medium text-[#B4BCCB] transition-colors hover:text-[#FFFFFF] disabled:opacity-50"
          >
            {continueLabel ?? "Seguir a la Final de 3"}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </section>
  );
}
