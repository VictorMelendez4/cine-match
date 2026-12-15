import { Award, Clock, Film, Sparkles, Star, Tv } from "lucide-react";
import {
  PLATFORM_COLORS,
  PLATFORM_LABELS,
  type RecommendResponse,
} from "../types";

interface Top5ResultsProps {
  data: RecommendResponse;
}

export function Top5Results({ data }: Top5ResultsProps) {
  if (data.recommendations.length === 0) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-center">
        <p className="text-sm font-semibold text-amber-200">
          No encontramos títulos que cumplan todos los filtros del grupo al mismo tiempo.
        </p>
        <p className="mt-1 text-xs text-amber-300/80">
          Intenta ampliar la duración máxima, quitar algún género evitado o activar más plataformas.
        </p>
      </div>
    );
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold text-slate-100">
            <Award className="h-5 w-5 text-amber-400" />
            Top {data.recommendations.length} para el grupo
          </h2>
          <p className="text-xs text-slate-400">
            Evaluados {data.total_candidates_evaluated} candidatos compatibles en México
            {data.effective_max_runtime
              ? ` · Límite de duración del grupo: ${data.effective_max_runtime} min`
              : ""}
          </p>
        </div>
      </div>

      <div className="space-y-4">
        {data.recommendations.map((rec, idx) => {
          const { item } = rec;
          return (
            <article
              key={item.id}
              className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80 shadow-xl transition hover:border-slate-700"
            >
              <div className="flex flex-col gap-5 p-5 md:flex-row">
                <div className="relative h-52 w-36 shrink-0 overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
                  {item.poster_url ? (
                    <img
                      src={item.poster_url}
                      alt={item.title}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-slate-600">
                      <Film className="h-10 w-10" />
                    </div>
                  )}
                  <span className="absolute top-2 left-2 rounded-lg bg-amber-500 px-2 py-0.5 text-xs font-extrabold text-slate-950 shadow">
                    #{idx + 1}
                  </span>
                </div>

                <div className="flex-1 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-bold text-slate-100">
                        {item.title}{" "}
                        <span className="text-sm font-normal text-slate-400">({item.year})</span>
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          {item.media_type === "movie" ? (
                            <Film className="h-3.5 w-3.5" />
                          ) : (
                            <Tv className="h-3.5 w-3.5" />
                          )}
                          {item.media_type === "movie" ? "Película" : "Serie"}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          {item.runtime_minutes} min
                        </span>
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          {item.rating.toFixed(1)}
                        </span>
                        <span>{item.genres.join(" · ")}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-right">
                        <p className="text-[10px] uppercase tracking-wider text-emerald-300/80">
                          Match Grupal
                        </p>
                        <p className="text-base font-extrabold text-emerald-300">
                          {rec.group_score}%
                        </p>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-300">{item.overview}</p>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-[11px] font-medium text-slate-400">
                      Disponible en MX:
                    </span>
                    {item.platforms_mx.map((plat) => (
                      <span
                        key={plat}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${PLATFORM_COLORS[plat]}`}
                      >
                        {PLATFORM_LABELS[plat]}
                      </span>
                    ))}
                  </div>

                  <div className="grid gap-2 pt-1 sm:grid-cols-2 lg:grid-cols-3">
                    {rec.explanations.map((exp) => (
                      <div
                        key={exp.participant_name}
                        className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5"
                      >
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span className="flex items-center gap-1 text-slate-200">
                            <Sparkles className="h-3 w-3 text-amber-400" />
                            {exp.participant_name}
                          </span>
                          <span className="text-amber-300">{exp.match_score}%</span>
                        </div>
                        <p className="mt-1 text-[11px] leading-snug text-slate-400">
                          {exp.reason}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
