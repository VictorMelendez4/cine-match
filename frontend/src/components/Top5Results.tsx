import { PLATFORM_LABELS, type RecommendResponse } from "../types";
import { Poster } from "./Poster";

interface Top5ResultsProps {
  data: RecommendResponse;
}

export function Top5Results({ data }: Top5ResultsProps) {
  if (data.recommendations.length === 0) {
    return (
      <div className="border-t border-[#2C3440] py-10 text-center">
        <p className="text-sm font-semibold text-[#F4F6F8]">
          No encontramos títulos que cumplan todos los filtros del grupo.
        </p>
        <p className="mt-1 text-xs text-[#99AABB]">
          Prueba ampliar la duración máxima, quitar géneros evitados o activar más plataformas.
        </p>
      </div>
    );
  }

  return (
    <section className="space-y-2 pt-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3">
        <h2 className="font-editorial text-xl font-bold text-[#F4F6F8] sm:text-2xl">
          Top {data.recommendations.length} para el grupo
        </h2>
        {data.effective_max_runtime && (
          <span className="text-xs text-[#99AABB]">
            Límite grupal: {data.effective_max_runtime} min
          </span>
        )}
      </div>

      <ol className="divide-y divide-[#2C3440] border-t border-[#2C3440]">
        {data.recommendations.map((rec, idx) => {
          const { item } = rec;
          const isTopPick = idx === 0;
          const rankLabel = String(idx + 1).padStart(2, "0");

          return (
            <li key={item.id} className="py-5">
              <article className="flex items-start gap-4 sm:gap-5">
                <div className={isTopPick ? "w-24 shrink-0 sm:w-32" : "w-20 shrink-0 sm:w-24"}>
                  <Poster item={item} />
                </div>

                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2">
                        <span
                          className={`font-editorial text-sm font-bold tabular-nums ${
                            isTopPick ? "text-[#FF8000]" : "text-[#667788]"
                          }`}
                        >
                          {rankLabel}
                        </span>
                        <h3
                          className={`font-editorial leading-snug font-bold text-[#F4F6F8] ${
                            isTopPick ? "text-lg sm:text-2xl" : "text-base sm:text-lg"
                          }`}
                        >
                          {item.title}
                        </h3>
                      </div>

                      <p className="mt-1 text-xs text-[#99AABB]">
                        {item.year} · {item.media_type === "movie" ? "Película" : "Serie"} ·{" "}
                        {item.runtime_minutes} min · ★ {item.rating.toFixed(1)}
                      </p>
                      <p className="mt-0.5 text-xs text-[#667788]">{item.genres.join(" · ")}</p>
                    </div>

                    <div className="shrink-0 text-right">
                      <span className="text-base font-bold tabular-nums text-[#00E054]">
                        {rec.group_score}%
                      </span>
                    </div>
                  </div>

                  {/* Subtle match meter */}
                  <div className="h-1 w-full overflow-hidden rounded-full bg-[#2C3440]">
                    <div
                      className="h-full bg-[#00E054]"
                      style={{ width: `${Math.min(100, Math.max(0, rec.group_score))}%` }}
                    />
                  </div>

                  <p className="text-xs leading-relaxed text-[#99AABB]">{item.overview}</p>

                  {/* MX Platforms */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.platforms_mx.map((plat) => (
                      <span
                        key={plat}
                        className="rounded-[4px] border border-[#2C3440] bg-[#1C2228] px-2 py-0.5 text-xs font-medium text-[#F4F6F8]"
                      >
                        {PLATFORM_LABELS[plat]}
                      </span>
                    ))}
                  </div>

                  {/* Hairline per-person explanations */}
                  <ul className="divide-y divide-[#2C3440]/70 border-t border-[#2C3440] pt-1">
                    {rec.explanations.map((exp) => (
                      <li key={exp.participant_name} className="py-2 first:pt-2 last:pb-0">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#F4F6F8]">
                            {exp.participant_name}
                          </span>
                          <span className="font-semibold tabular-nums text-[#00E054]">
                            {exp.match_score}%
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs leading-snug text-[#99AABB]">{exp.reason}</p>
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
