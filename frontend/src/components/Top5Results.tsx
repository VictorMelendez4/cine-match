import { Check, Dices, EyeOff, Share2, Star, ThumbsDown, ThumbsUp } from "lucide-react";
import { useState, type CSSProperties } from "react";
import {
  MOOD_LABELS,
  PLATFORM_LABELS,
  getPlatformsForRegion,
  type PlatformId,
  type RecommendResponse,
  type RoomVoteTally,
  type VoteValue,
} from "../types";
import { PlatformIcon } from "./PlatformIcon";
import { Poster } from "./Poster";

interface Top5ResultsProps {
  data: RecommendResponse;
  selectedPlatforms?: PlatformId[];
  votes?: Record<string, { up: number; down: number } | RoomVoteTally>;
  myVotes?: Record<string, VoteValue>;
  rouletteWinnerId?: string | null;
  dismissing?: boolean;
  onDismiss?: (titleId: string) => void;
  onVote?: (titleId: string, direction: "up" | "down") => void;
  onSpinRoulette?: () => void;
}

export function Top5Results({
  data,
  selectedPlatforms,
  votes = {},
  myVotes = {},
  rouletteWinnerId = null,
  dismissing = false,
  onDismiss,
  onVote,
  onSpinRoulette,
}: Top5ResultsProps) {
  const [sharedCopied, setSharedCopied] = useState(false);

  if (data.recommendations.length === 0) {
    return (
      <div className="border-y border-[#312822] py-12 text-center">
        <p className="text-base font-bold text-[#F5EFE6]">
          No encontramos títulos que cumplan todos los filtros del grupo.
        </p>
        <p className="mt-1.5 text-xs text-[#B9AA99]">
          Prueba ampliar la duración máxima, quitar géneros evitados o activar más plataformas.
        </p>
      </div>
    );
  }

  const handleCopyWhatsApp = async () => {
    const winner =
      (rouletteWinnerId &&
        data.recommendations.find((r) => r.item.id === rouletteWinnerId)) ||
      data.recommendations[0];
    const lines = [
      `🎬 Tanda (${data.region || "MX"}) — ¿Qué vemos hoy?`,
      winner ? `⭐ Ganadora: ${winner.item.title} (${winner.group_score}%)` : "",
      ...data.recommendations.map((rec, idx) => {
        const plats = rec.item.platforms_mx.map((p) => PLATFORM_LABELS[p]).join(", ");
        return `${idx + 1}. ${rec.item.title} (${rec.group_score}%) · ${plats}`;
      }),
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setSharedCopied(true);
      window.setTimeout(() => setSharedCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <section className="animate-console-settle pt-1">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b border-[#282420] pb-5">
        <div className="space-y-1.5">
          <h2 className="font-editorial text-3xl leading-[1.08] font-semibold tracking-[-0.025em] text-[#F3EFE8] sm:text-4xl">
            Top {data.recommendations.length} para el grupo
          </h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#968D81]">
            <span className="font-num">
              {data.total_candidates_evaluated} opciones evaluadas
            </span>
            {data.effective_max_runtime && (
              <span className="font-num text-[#E5A93B]">
                Límite grupal: {data.effective_max_runtime} min
              </span>
            )}
            {data.group_mood && data.group_mood !== "any" && (
              <span className="text-[#E89B3C]">Vibra: {MOOD_LABELS[data.group_mood]}</span>
            )}
            {selectedPlatforms && selectedPlatforms.length > 0 && (
              <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>Plataformas:</span>
                {selectedPlatforms
                  .filter((plat) => getPlatformsForRegion(data.region ?? "MX").includes(plat))
                  .map((plat) => (
                  <span
                    key={plat}
                    translate="no"
                    className="inline-flex items-center gap-1.5 font-medium text-[#F5EFE6]"
                  >
                    <PlatformIcon platform={plat} size="sm" />
                    {PLATFORM_LABELS[plat]}
                  </span>
                ))}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onSpinRoulette && (
            <button
              type="button"
              onClick={onSpinRoulette}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#26201B] px-3 py-1.5 text-xs font-semibold text-[#E89B3C] transition-[background-color,transform] duration-150 hover:bg-[#312822] active:scale-[0.97]"
            >
              <Dices className="h-3.5 w-3.5" />
              Ruleta de desempate
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyWhatsApp}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#1A1512] px-3 py-1.5 text-xs font-semibold text-[#F5EFE6] transition-[background-color,color,transform] duration-100 ease-out hover:bg-[#26201B] hover:text-[#E89B3C] active:scale-[0.97]"
          >
            {sharedCopied ? (
              <Check className="h-3.5 w-3.5 text-[#E89B3C]" aria-hidden="true" />
            ) : (
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span aria-live="polite">
              {sharedCopied ? "Copiado para WhatsApp" : "Copiar para WhatsApp"}
            </span>
          </button>
        </div>
      </div>

      <ol className="grid grid-cols-1 border-b border-[#312822] xl:grid-cols-2 xl:gap-x-10">
        {data.recommendations.map((rec, idx) => {
          const { item } = rec;
          const isTopPick = idx === 0;
          const isRouletteWinner = rouletteWinnerId === item.id;
          const rankLabel = String(idx + 1).padStart(2, "0");
          const tally = votes[item.id] ?? { up: 0, down: 0 };
          const myVote = myVotes[item.id] ?? "none";

          const actionStrip = (onVote || onDismiss) && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {onVote && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={`Votar a favor de ${item.title}`}
                    aria-pressed={myVote === "up"}
                    onClick={() => onVote(item.id, "up")}
                    className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-[background-color,color,transform] duration-150 active:scale-95 ${
                      myVote === "up"
                        ? "bg-[#E89B3C]/20 text-[#E89B3C] ring-1 ring-[#E89B3C]/60"
                        : "bg-[#26201B]/70 text-[#B9AA99] hover:text-[#F5EFE6]"
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" />
                    <span className="font-num">{tally.up}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Votar en contra de ${item.title}`}
                    aria-pressed={myVote === "down"}
                    onClick={() => onVote(item.id, "down")}
                    className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-[background-color,color,transform] duration-150 active:scale-95 ${
                      myVote === "down"
                        ? "bg-[#E06352]/20 text-[#E06352] ring-1 ring-[#E06352]/60"
                        : "bg-[#26201B]/70 text-[#B9AA99] hover:text-[#E06352]"
                    }`}
                  >
                    <ThumbsDown className="h-3.5 w-3.5" />
                    <span className="font-num">{tally.down}</span>
                  </button>
                </div>
              )}

              {onDismiss && (
                <button
                  type="button"
                  disabled={dismissing}
                  onClick={() => onDismiss(item.id)}
                  className="inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-[#9B8C7D] transition-colors hover:bg-[#26201B] hover:text-[#F5EFE6] disabled:opacity-50"
                >
                  <EyeOff className="h-3.5 w-3.5" />
                  Ya la vimos
                </button>
              )}
            </div>
          );

          if (isTopPick) {
            return (
              <li
                key={item.id}
                style={{ "--deal-delay": `${idx * 65}ms` } as CSSProperties}
                className={`animate-card-deal border-t-2 border-t-[#E5A93B] px-5 py-8 sm:px-8 lg:px-10 lg:py-10 xl:col-span-2 ${
                  isRouletteWinner
                    ? "animate-roulette-flash bg-[#211A11] ring-1 ring-inset ring-[#E5A93B]"
                    : "premiere-stage"
                }`}
              >
                <article className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(340px,0.85fr)] lg:items-start lg:gap-12">
                  <div className="flex items-start gap-5 sm:gap-7">
                    <div className="w-24 shrink-0 sm:w-36 lg:w-44">
                      <Poster item={item} />
                    </div>

                    <div className="min-w-0 flex-1 space-y-3.5">
                      <div className="flex items-start gap-4">
                        <span
                          aria-hidden="true"
                          className="font-editorial font-num shrink-0 text-4xl leading-none font-semibold tracking-tight text-[#E5A93B] sm:text-5xl lg:text-6xl"
                        >
                          {rankLabel}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                            <h3 className="font-editorial text-2xl leading-[1.12] font-semibold tracking-[-0.02em] text-[#F3EFE8] sm:text-3xl lg:text-[2.125rem]">
                              {item.title}
                            </h3>
                            <span className="text-xs font-semibold text-[#E5A93B]">
                              {isRouletteWinner ? "Elegida por ruleta" : "Mejor consenso"}
                            </span>
                          </div>

                          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#C2B9AC]">
                            <span className="font-num whitespace-nowrap">{item.year}</span>
                            <span className="whitespace-nowrap">
                              {item.media_type === "movie" ? "Película" : "Serie"}
                            </span>
                            <span className="font-num whitespace-nowrap">
                              {item.runtime_minutes} {item.media_type === "tv" ? "min/ep" : "min"}
                            </span>
                            <span className="font-num inline-flex items-center gap-1 whitespace-nowrap text-[#F3EFE8]">
                              <Star
                                className="h-3 w-3 fill-[#E5A93B] text-[#E5A93B]"
                                aria-hidden="true"
                              />
                              {item.rating.toFixed(1)}
                            </span>
                          </p>
                          <p className="mt-1 text-xs text-[#968D81]">
                            <span>{item.genres.join(", ")}</span>
                            {item.director ? (
                              <span className="ml-2 text-[#C2B9AC]">Dir. {item.director}</span>
                            ) : null}
                          </p>
                        </div>
                      </div>

                      <p className="max-w-[64ch] text-pretty text-[13px] leading-relaxed text-[#C2B9AC]">
                        {item.overview}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                        {item.platforms_mx.map((plat) => (
                          <span
                            key={plat}
                            translate="no"
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F3EFE8]"
                          >
                            <PlatformIcon platform={plat} size="sm" />
                            {PLATFORM_LABELS[plat]}
                          </span>
                        ))}
                      </div>

                      {actionStrip}
                    </div>
                  </div>

                  <div className="space-y-5 lg:border-l lg:border-[#282420] lg:pl-9">
                    <div className="flex items-baseline justify-between gap-4">
                      <div>
                        <span className="font-editorial font-num block text-4xl leading-none font-semibold text-[#E5A93B] sm:text-5xl">
                          {rec.group_score}%
                        </span>
                        <span className="font-num mt-1 block text-xs text-[#C2B9AC]">
                          Mínimo individual {rec.min_person_score}%
                        </span>
                      </div>
                      <span className="text-xs font-medium text-[#968D81]">
                        Por integrante
                      </span>
                    </div>

                    <ul className="grid grid-cols-1 gap-x-6 gap-y-3.5 border-t border-[#282420] pt-4 sm:grid-cols-2 lg:grid-cols-1">
                      {rec.explanations.map((exp, expIdx) => (
                        <li key={`${exp.participant_name}-${expIdx}`}>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#F3EFE8]">
                              {exp.participant_name}
                            </span>
                            <span className="font-num font-semibold text-[#E5A93B]">
                              {exp.match_score}%
                            </span>
                          </div>
                          <p className="mt-0.5 text-pretty text-xs leading-snug text-[#968D81]">
                            {exp.reason}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                </article>
              </li>
            );
          }

          return (
            <li
              key={item.id}
              style={{ "--deal-delay": `${idx * 65}ms` } as CSSProperties}
              className={`animate-card-deal border-t border-[#312822] px-2 py-6 sm:px-4 xl:px-4 ${
                isRouletteWinner ? "animate-roulette-flash bg-[#241B12] ring-1 ring-inset ring-[#E89B3C]" : ""
              }`}
            >
              <article className="grid grid-cols-[5rem_1fr] gap-x-3.5 gap-y-3 sm:grid-cols-[auto_1fr] sm:gap-x-5 sm:gap-y-3">
                <div className="col-start-1 row-start-1 w-20 shrink-0 sm:row-span-2 sm:w-24">
                  <Poster item={item} />
                </div>

                <div className="col-start-2 row-start-1 flex min-w-0 flex-col gap-1.5 sm:grid sm:grid-cols-[auto_1fr_auto] sm:items-start sm:gap-x-4">
                  <div className="flex items-baseline justify-between gap-2 sm:contents">
                    <span
                      aria-hidden="true"
                      className="font-editorial font-num shrink-0 text-2xl leading-none font-semibold tracking-tight text-[#9B8C7D] sm:col-start-1 sm:row-start-1 sm:text-5xl"
                    >
                      {rankLabel}
                    </span>

                    <div className="shrink-0 text-right sm:col-start-3 sm:row-start-1">
                      <span className="font-editorial font-num block text-lg font-semibold text-[#E89B3C] sm:text-2xl">
                        {rec.group_score}%
                      </span>
                      <span className="font-num block text-[11px] text-[#B9AA99]">
                        Mín. {rec.min_person_score}%
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0 sm:col-start-2 sm:row-start-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <h3 className="font-editorial text-lg leading-snug font-semibold tracking-[-0.015em] text-[#F5EFE6] sm:text-xl">
                        {item.title}
                      </h3>
                      {isRouletteWinner && (
                        <span className="text-[11px] font-semibold text-[#E89B3C]">
                          Elegida por ruleta
                        </span>
                      )}
                    </div>

                    <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[#B9AA99]">
                      <span className="font-num whitespace-nowrap">{item.year}</span>
                      <span className="whitespace-nowrap">
                        {item.media_type === "movie" ? "Película" : "Serie"}
                      </span>
                      <span className="font-num whitespace-nowrap">
                        {item.runtime_minutes} {item.media_type === "tv" ? "min/ep" : "min"}
                      </span>
                      <span className="font-num inline-flex items-center gap-1 whitespace-nowrap text-[#F5EFE6]">
                        <Star
                          className="h-3 w-3 fill-[#E89B3C] text-[#E89B3C]"
                          aria-hidden="true"
                        />
                        {item.rating.toFixed(1)}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-[#9B8C7D]">
                      <span>{item.genres.join(", ")}</span>
                      {item.director ? (
                        <span className="ml-2 text-[#B9AA99]">Dir. {item.director}</span>
                      ) : null}
                    </p>
                  </div>
                </div>

                <div className="col-span-2 row-start-2 space-y-3 sm:col-span-1 sm:col-start-2 sm:row-start-2">
                  <p className="max-w-[68ch] text-pretty text-xs leading-relaxed text-[#B9AA99]">
                    {item.overview}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {item.platforms_mx.map((plat) => (
                      <span
                        key={plat}
                        translate="no"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F5EFE6]"
                      >
                        <PlatformIcon platform={plat} size="sm" />
                        {PLATFORM_LABELS[plat]}
                      </span>
                    ))}
                  </div>

                  {actionStrip}

                  <ul className="grid grid-cols-1 gap-x-6 gap-y-3 border-t border-[#312822] pt-3 sm:grid-cols-2">
                    {rec.explanations.map((exp, expIdx) => (
                      <li key={`${exp.participant_name}-${expIdx}`}>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#F5EFE6]">
                            {exp.participant_name}
                          </span>
                          <span className="font-num font-semibold text-[#E89B3C]">
                            {exp.match_score}%
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs leading-snug text-[#B9AA99]">{exp.reason}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
