import { Ban, Check, Dices, Loader2, Lock, Star } from "lucide-react";
import { PLATFORM_LABELS, type TitleItem } from "../../types";
import type { GameMemberPublic, GamePhase } from "../../types/game";
import { PlatformIcon } from "../PlatformIcon";
import { Poster } from "../Poster";

interface FinalStageProps {
  phase: Extract<GamePhase, "veto" | "final_vote" | "roulette">;
  finalists: TitleItem[];
  tiedIds?: string[];
  members?: GameMemberPublic[];
  mySubmitted?: boolean;
  isHost?: boolean;
  isSolo?: boolean;
  playerLabel?: string;
  loading?: boolean;
  onVeto?: (titleId: string | null) => void;
  onVote?: (titleId: string) => void;
  onSpinRoulette?: () => void;
  onTriggerRoulette?: () => void;
  onAdvancePhase?: () => void;
}

export function FinalStage({
  phase,
  finalists,
  tiedIds = [],
  members = [],
  mySubmitted = false,
  isHost = false,
  isSolo = false,
  playerLabel,
  loading = false,
  onVeto,
  onVote,
  onSpinRoulette,
  onTriggerRoulette,
  onAdvancePhase,
}: FinalStageProps) {
  if (phase === "roulette") {
    const tiedItems = finalists.filter((f) => tiedIds.includes(f.id));
    return (
      <section className="mx-auto max-w-xl space-y-6 rounded-xl border border-[#1D63DC]/50 bg-[#0E1015] p-6 text-center">
        <div className="inline-flex items-center gap-2 rounded-full bg-[#1D63DC]/18 px-3 py-1 text-xs font-semibold text-[#609BFF]">
          <Dices className="h-3.5 w-3.5" />
          {isSolo ? "Modo Solo · Ruleta" : "¡Empate en la final!"}
        </div>
        <h2 className="font-editorial text-2xl font-semibold text-[#FFFFFF] sm:text-3xl">
          {isSolo ? "La ruleta elige por ti" : "La ruleta decide entre las empatadas"}
        </h2>
        <div
          className={`grid gap-3 ${tiedItems.length === 3 ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-3"}`}
        >
          {tiedItems.map((item) => (
            <div key={item.id} className="space-y-2 text-left">
              <Poster item={item} compact />
              <p className="truncate text-xs font-semibold text-[#FFFFFF]">{item.title}</p>
            </div>
          ))}
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={onSpinRoulette}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-[#1D63DC] px-6 py-2.5 text-sm font-semibold text-[#FFFFFF] hover:bg-[#1752B8] active:scale-[0.98] disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Dices className="h-4 w-4" />}
          {isSolo ? "Girar ruleta" : "Girar ruleta de desempate"}
        </button>
      </section>
    );
  }

  const isVeto = phase === "veto";
  const actedCount = members.filter((m) => (isVeto ? m.has_vetoed : m.has_voted)).length;
  const canHostAdvance = Boolean(
    isHost && onAdvancePhase && members.length > 1 && actedCount >= 1 && actedCount < members.length
  );

  return (
    <section className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#222631] pb-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#609BFF]">
            {isVeto ? <Ban className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            {isVeto
              ? "Ronda de veto secreto (Amigos)"
              : isSolo
                ? `Tu Final de ${finalists.length} · Modo Solo`
                : `Final de ${finalists.length} · Voto secreto`}
          </span>
          <h2 className="font-editorial mt-1 text-2xl font-semibold text-[#FFFFFF] sm:text-3xl">
            {isSolo && !isVeto
              ? "Elige tu ganadora de hoy"
              : playerLabel
                ? `${playerLabel}: ${isVeto ? "¿vetas alguna?" : "elige tu ganadora"}`
                : isVeto
                  ? "Puedes vetar 1 finalista antes de votar"
                  : "Vota en secreto por la ganadora"}
          </h2>
          <p className="mt-1 text-xs text-[#8E98AE]">
            {isVeto
              ? "La opción con más vetos queda fuera. Nadie verá tu veto hasta el final."
              : isSolo
                ? "Tus mejores opciones del mazo. Elige una o deja que decida la ruleta."
                : "Nadie ve los votos hasta que todos voten."}
          </p>
        </div>

        {members.length > 0 && (
          <div className="flex flex-col items-end gap-2">
            <div className="flex flex-wrap gap-1.5">
              {members.map((m) => {
                const done = isVeto ? m.has_vetoed : m.has_voted;
                return (
                  <span
                    key={m.id}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                      done ? "bg-[#1D63DC]/18 text-[#609BFF]" : "bg-[#0E1015] text-[#8E98AE]"
                    }`}
                  >
                    {done && <Check className="h-3 w-3" />}
                    {m.name}
                  </span>
                );
              })}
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
      </div>

      {mySubmitted ? (
        <div className="rounded-xl border border-[#222631] bg-[#0E1015] py-10 text-center">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#609BFF]" />
          <p className="mt-3 text-sm font-semibold text-[#FFFFFF]">
            {isVeto ? "Veto guardado en secreto" : "Voto secreto registrado"}
          </p>
          <p className="mt-1 text-xs text-[#8E98AE]">
            Esperando al resto del grupo para revelar…
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {finalists.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-xl border border-[#222631] bg-[#0E1015] p-3.5"
              >
                <div className="space-y-2.5">
                  <div className="mx-auto w-24 sm:w-36">
                    <Poster item={item} />
                  </div>
                  <div>
                    <h3 className="font-editorial text-lg font-semibold text-[#FFFFFF]">
                      {item.title}
                    </h3>
                    <p className="font-num mt-0.5 flex items-center gap-2 text-xs text-[#B4BCCB]">
                      <span>{item.year}</span>
                      <span>·</span>
                      <span>
                        {item.runtime_minutes} {item.media_type === "tv" ? "min/ep" : "min"}
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-[#609BFF]">
                        <Star className="h-3 w-3 fill-[#609BFF]" />
                        {item.rating.toFixed(1)}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-[#8E98AE]">{item.genres.slice(0, 3).join(", ")}</p>
                  </div>
                  {item.platforms_mx.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {item.platforms_mx.slice(0, 3).map((plat) => (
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

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => (isVeto ? onVeto?.(item.id) : onVote?.(item.id))}
                  className={`mt-4 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors active:scale-[0.98] disabled:opacity-50 ${
                    isVeto
                      ? "border border-[#EF4444]/50 bg-[#EF4444]/10 text-[#EF4444] hover:bg-[#EF4444]/20"
                      : "bg-[#1D63DC] text-[#FFFFFF] hover:bg-[#1752B8]"
                  }`}
                >
                  {isVeto ? (
                    <>
                      <Ban className="h-3.5 w-3.5" />
                      Vetar esta
                    </>
                  ) : (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      {isSolo ? "Elegir esta" : "Votar por esta"}
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>

          {isSolo && !isVeto && finalists.length >= 2 && onTriggerRoulette && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={loading}
                onClick={onTriggerRoulette}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-[#343A4B] bg-[#0E1015] px-4 py-2 text-xs font-semibold text-[#B4BCCB] transition-colors hover:border-[#1D63DC] hover:text-[#FFFFFF]"
              >
                <Dices className="h-4 w-4 text-[#609BFF]" />
                ¿Indeciso? Que decida la ruleta
              </button>
            </div>
          )}

          {isVeto && onVeto && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={loading}
                onClick={() => onVeto(null)}
                className="min-h-[38px] rounded-md border border-[#222631] bg-[#0E1015] px-4 py-2 text-xs font-medium text-[#B4BCCB] hover:text-[#FFFFFF]"
              >
                No vetar ninguna (pasar)
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
