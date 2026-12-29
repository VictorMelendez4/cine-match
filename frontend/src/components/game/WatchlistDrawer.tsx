import { Bookmark, Cloud, ExternalLink, Film, Heart, History, LogOut, RotateCcw, Trash2, X } from "lucide-react";
import { useRef } from "react";
import { useDialogA11y } from "../../hooks/useDialogA11y";
import { PLATFORM_LABELS, type TitleItem } from "../../types";
import type { NightHistoryEntry } from "../../types/game";
import { getPlatformSearchUrl } from "../../utils/watchLinks";
import { Poster } from "../Poster";

interface WatchlistDrawerProps {
  myFavorites: TitleItem[];
  watchlist: TitleItem[];
  history: NightHistoryEntry[];
  watchedCount: number;
  onEditFavorites: () => void;
  onRemoveWatchlist: (item: TitleItem) => void;
  onClearWatched: () => void;
  authConfigured?: boolean;
  userEmail?: string | null;
  syncStatus?: "local" | "syncing" | "synced" | "error";
  onOpenAuth?: () => void;
  onSignOut?: () => void;
  onClose: () => void;
}

function computeDnaTraits(favorites: TitleItem[]): string[] {
  if (favorites.length === 0) return [];
  const genreCounts = new Map<string, number>();
  let totalRuntime = 0;
  let totalYear = 0;
  for (const item of favorites) {
    totalRuntime += item.runtime_minutes;
    totalYear += item.year;
    for (const g of item.genres) {
      genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
    }
  }
  const topGenres = Array.from(genreCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([g]) => g);

  const avgRuntime = Math.round(totalRuntime / favorites.length);
  const avgYear = Math.round(totalYear / favorites.length);
  const paceLabel = avgRuntime <= 105 ? "Ritmo ágil" : avgRuntime <= 135 ? "Duración estándar" : "Épicas largas";
  const eraLabel = avgYear <= 2005 ? "Alma clásica" : avgYear <= 2016 ? "Cine moderno" : "Estrenos recientes";

  return [...topGenres, paceLabel, eraLabel].slice(0, 3);
}

export function WatchlistDrawer({
  myFavorites,
  watchlist,
  history,
  watchedCount,
  onEditFavorites,
  onRemoveWatchlist,
  onClearWatched,
  authConfigured = false,
  userEmail = null,
  syncStatus = "local",
  onOpenAuth,
  onSignOut,
  onClose,
}: WatchlistDrawerProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogA11y(dialogRef, onClose);

  const dnaTraits = computeDnaTraits(myFavorites);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tus favoritas y Por ver juntos"
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="flex h-dvh w-full max-w-md flex-col border-l border-[#222631] bg-[#0B0C10]"
      >
        <div className="flex items-center justify-between border-b border-[#222631] px-5 py-4">
          <div className="flex items-center gap-2">
            <Film className="h-4 w-4 text-[#609BFF]" aria-hidden="true" />
            <h2 className="font-editorial text-xl font-bold text-[#FFFFFF]">Mi Sala</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#8E98AE] hover:bg-[#161A23] hover:text-[#FFFFFF]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {authConfigured && (
            <section className="flex items-center justify-between gap-3 border-b border-[#222631] pb-4 text-xs">
              {userEmail ? (
                <>
                  <div className="min-w-0">
                    <p className="inline-flex items-center gap-1.5 font-semibold text-[#FFFFFF]">
                      <Cloud className="h-3.5 w-3.5 shrink-0 text-[#609BFF]" aria-hidden="true" />
                      <span className="truncate">{userEmail}</span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#8E98AE]">
                      {syncStatus === "syncing"
                        ? "Sincronizando…"
                        : syncStatus === "error"
                          ? "Error de sincronización (guardado local)"
                          : "Sincronizado en la nube"}
                    </p>
                  </div>
                  {onSignOut && (
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-md border border-[#343A4B] bg-[#0E1015] px-2.5 py-1 text-[11px] font-medium text-[#B4BCCB] hover:text-[#FFFFFF]"
                    >
                      <LogOut className="h-3 w-3" aria-hidden="true" />
                      Cerrar sesión
                    </button>
                  )}
                </>
              ) : (
                <>
                  <div className="min-w-0">
                    <p className="font-semibold text-[#FFFFFF]">Guarda tu perfil</p>
                    <p className="mt-0.5 text-[11px] text-[#8E98AE]">
                      Guarda favoritas, vistas e historial en cualquier celular.
                    </p>
                  </div>
                  {onOpenAuth && (
                    <button
                      type="button"
                      onClick={onOpenAuth}
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-md bg-[#1D63DC] px-3 py-1.5 text-[11px] font-semibold text-[#FFFFFF] hover:bg-[#1752B8]"
                    >
                      <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                      Iniciar sesión
                    </button>
                  )}
                </>
              )}
            </section>
          )}

          {/* TUS FAVORITAS */}
          <section className="space-y-3 border-b border-[#222631] pb-5">
            <div className="flex items-center justify-between">
              <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-[#FFFFFF]">
                <Heart className="h-3.5 w-3.5 fill-[#609BFF] text-[#609BFF]" />
                Tus favoritas ({myFavorites.length})
              </h3>
              <button
                type="button"
                onClick={onEditFavorites}
                className="text-[11px] font-semibold text-[#609BFF] hover:underline"
              >
                {myFavorites.length > 0 ? "Editar" : "+ Agregar favoritas"}
              </button>
            </div>

            {dnaTraits.length > 0 ? (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {dnaTraits.map((trait) => (
                    <span
                      key={trait}
                      className="rounded-md bg-[#1D63DC]/18 px-2.5 py-1 text-[11px] font-semibold text-[#609BFF]"
                    >
                      {trait}
                    </span>
                  ))}
                </div>
                <p className="text-[11px] text-[#8E98AE]">
                  Basado en: {myFavorites.slice(0, 4).map((f) => f.title).join(", ")}
                  {myFavorites.length > 4 ? ` +${myFavorites.length - 4}` : ""}
                </p>
              </>
            ) : (
              <p className="text-xs text-[#8E98AE]">
                Toca &laquo;Me encanta&raquo; en cualquier película o serie de la portada para
                guardar tus favoritas y afinar tus partidas.
              </p>
            )}
          </section>

          {/* POR VER JUNTOS */}
          <section className="space-y-3">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B4BCCB]">
              <Bookmark className="h-3.5 w-3.5 text-[#609BFF]" />
              Por ver juntos ({watchlist.length})
            </h3>
            {watchlist.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#222631] p-4 text-xs text-[#8E98AE]">
                Guarda películas desde la portada o al terminar una partida para verlas otra noche.
              </p>
            ) : (
              <ul className="divide-y divide-[#222631]">
                {watchlist.map((item) => {
                  const firstPlat = item.platforms_mx[0];
                  return (
                    <li
                      key={item.id}
                      className="flex items-center gap-3 py-2.5"
                    >
                      <div className="w-11 shrink-0">
                        <Poster item={item} compact />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-[#FFFFFF]">
                          {item.title}
                        </p>
                        <p className="font-num text-[11px] text-[#8E98AE]">
                          {item.year} · {item.genres.slice(0, 2).join(", ")}
                        </p>
                        {firstPlat && (
                          <a
                            href={getPlatformSearchUrl(firstPlat, item.title)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#609BFF] hover:underline"
                          >
                            Ver en {PLATFORM_LABELS[firstPlat]}
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label={`Quitar ${item.title} de Por ver juntos`}
                        onClick={() => onRemoveWatchlist(item)}
                        className="flex h-8 w-8 items-center justify-center rounded-md text-[#8E98AE] hover:text-[#EF4444]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* NOCHES RECIENTES */}
          <section className="space-y-3 border-t border-[#222631] pt-5">
            <div className="flex items-center justify-between">
              <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B4BCCB]">
                <History className="h-3.5 w-3.5 text-[#609BFF]" />
                Noches recientes ({history.length})
              </h3>
              {watchedCount > 0 && (
                <button
                  type="button"
                  onClick={onClearWatched}
                  className="inline-flex items-center gap-1 text-[11px] text-[#8E98AE] hover:text-[#609BFF]"
                >
                  <RotateCcw className="h-3 w-3" />
                  Restaurar vistas ({watchedCount})
                </button>
              )}
            </div>

            {history.length === 0 ? (
              <p className="text-xs text-[#8E98AE]">
                Tus noches ganadoras se guardan solo en este dispositivo para no repetirlas.
              </p>
            ) : (
              <ul className="divide-y divide-[#222631]">
                {history.slice(0, 10).map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#FFFFFF]">{entry.winnerTitle}</p>
                      <p className="truncate text-[11px] text-[#8E98AE]">
                        {entry.players.join(", ")}
                      </p>
                    </div>
                    <span className="font-num shrink-0 text-[11px] text-[#8E98AE]">
                      {new Date(entry.dateIso).toLocaleDateString("es-MX", {
                        day: "numeric",
                        month: "short",
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
