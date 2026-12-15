import { ArrowLeft, Check, Loader2, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchCatalogMeta, fetchRecommendations, searchTitles } from "./api/client";
import { MemberCard } from "./components/MemberCard";
import { PlatformSelector } from "./components/PlatformSelector";
import { Top5Results } from "./components/Top5Results";
import type {
  MediaTypeFilter,
  ParticipantDraft,
  PlatformId,
  RecommendResponse,
} from "./types";

const DEFAULT_GENRES = [
  "Acción",
  "Animación",
  "Aventura",
  "Ciencia ficción",
  "Comedia",
  "Crimen",
  "Drama",
  "Familia",
  "Fantasía",
  "Historia",
  "Misterio",
  "Música",
  "Romance",
  "Terror",
  "Thriller",
];

function createEmptyMember(index: number): ParticipantDraft {
  return {
    id: `member-${Date.now()}-${index}`,
    name: `Persona ${index + 1}`,
    favorites: [],
    avoidedGenres: [],
    maxRuntimeMinutes: null,
  };
}

export default function App() {
  const [members, setMembers] = useState<ParticipantDraft[]>([
    createEmptyMember(0),
    createEmptyMember(1),
  ]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformId[]>([
    "netflix",
    "prime",
    "max",
    "disney",
    "apple_tv",
  ]);
  const [mediaTypeFilter, setMediaTypeFilter] = useState<MediaTypeFilter>("all");
  const [availableGenres, setAvailableGenres] = useState<string[]>(DEFAULT_GENRES);
  const [view, setView] = useState<"session" | "results">("session");
  const [results, setResults] = useState<RecommendResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchCatalogMeta()
      .then((meta) => {
        if (active && meta.genres.length > 0) {
          setAvailableGenres(meta.genres);
        }
      })
      .catch(() => {
        // Keep defaults if catalog metadata is temporarily unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const handleTogglePlatform = (platform: PlatformId) => {
    setSelectedPlatforms((prev) => {
      if (prev.includes(platform)) {
        return prev.length > 1 ? prev.filter((p) => p !== platform) : prev;
      }
      return [...prev, platform];
    });
  };

  const handleAddMember = () => {
    if (members.length >= 5) return;
    const nextIndex = members.length;
    setMembers((prev) => [...prev, createEmptyMember(nextIndex)]);
    setActiveIndex(nextIndex);
    setView("session");
  };

  const handleRemoveMember = (id: string) => {
    if (members.length <= 2) return;
    setMembers((prev) => {
      const next = prev.filter((m) => m.id !== id);
      setActiveIndex((curr) => Math.max(0, Math.min(curr, next.length - 1)));
      return next;
    });
  };

  const handleUpdateMember = (updated: ParticipantDraft) => {
    setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    setError(null);
  };

  const handleLoadExample = async () => {
    setError(null);
    try {
      const { results: catalog } = await searchTitles("", "all", 24);
      const byId = new Map(catalog.map((t) => [t.id, t]));
      const pick = (ids: string[]) =>
        ids.map((id) => byId.get(id)).filter((t): t is NonNullable<typeof t> => Boolean(t));

      const p1 = pick(["movie:27205", "movie:329865"]);
      const p2 = pick(["movie:324857", "movie:354912"]);
      const p3 = pick(["movie:496243", "movie:546554"]);

      if (p1.length >= 2 && p2.length >= 2 && p3.length >= 2) {
        setMembers([
          {
            id: "ex-1",
            name: "Ana",
            favorites: p1,
            avoidedGenres: ["Terror"],
            maxRuntimeMinutes: 150,
          },
          {
            id: "ex-2",
            name: "Diego",
            favorites: p2,
            avoidedGenres: ["Terror"],
            maxRuntimeMinutes: 150,
          },
          {
            id: "ex-3",
            name: "Sofía",
            favorites: p3,
            avoidedGenres: [],
            maxRuntimeMinutes: null,
          },
        ]);
        setActiveIndex(0);
        setView("session");
      }
    } catch {
      setError("No se pudo conectar con el catálogo para cargar el ejemplo.");
    }
  };

  const readyCount = members.filter(
    (m) => m.name.trim().length > 0 && m.favorites.length >= 2 && m.favorites.length <= 3
  ).length;
  const firstIncomplete = members.find(
    (m) => m.name.trim().length === 0 || m.favorites.length < 2
  );
  const isReady = readyCount === members.length;

  const handleRecommend = async () => {
    setError(null);
    if (!isReady) {
      const missingIndex = members.findIndex(
        (m) => m.name.trim().length === 0 || m.favorites.length < 2
      );
      if (missingIndex >= 0) {
        setActiveIndex(missingIndex);
      }
      setError("Cada integrante necesita nombre y al menos 2 títulos elegidos.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetchRecommendations({
        participants: members.map((m) => ({
          name: m.name.trim(),
          favorite_title_ids: m.favorites.map((f) => f.id),
          avoided_genres: m.avoidedGenres,
          max_runtime_minutes: m.maxRuntimeMinutes,
        })),
        selected_platforms: selectedPlatforms,
        media_type_filter: mediaTypeFilter,
      });
      setResults(response);
      setView("results");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron obtener recomendaciones.");
    } finally {
      setLoading(false);
    }
  };

  const safeActiveIndex = Math.min(activeIndex, members.length - 1);
  const activeMember = members[safeActiveIndex];

  return (
    <div className="flex min-h-screen flex-col bg-[#14181C] text-[#F4F6F8]">
      {/* Grounded top navigation bar */}
      <header className="sticky top-0 z-30 border-b border-[#2C3440] bg-[#14181C]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
          {view === "results" ? (
            <button
              type="button"
              onClick={() => setView("session")}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#F4F6F8] transition hover:text-[#00E054]"
            >
              <ArrowLeft className="h-4 w-4" />
              Editar sesión
            </button>
          ) : (
            <div className="flex items-center gap-2.5">
              <span className="flex items-center gap-1" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-[#FF8000]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#00E054]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#40BCF4]" />
              </span>
              <h1 className="text-base font-bold tracking-tight text-[#F4F6F8]">
                CineMatch <span className="font-normal text-[#99AABB]">MX</span>
              </h1>
            </div>
          )}

          <div className="flex items-center gap-3">
            {view === "results" && (
              <h1 className="sr-only">CineMatch MX — Resultados del grupo</h1>
            )}
            <button
              type="button"
              onClick={handleLoadExample}
              className="text-xs font-medium text-[#99AABB] transition hover:text-[#F4F6F8]"
            >
              Ejemplo
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 pb-8">
        <PlatformSelector
          selectedPlatforms={selectedPlatforms}
          onTogglePlatform={handleTogglePlatform}
        />

        {view === "session" ? (
          <>
            {/* Horizontal participant tab strip */}
            <nav
              aria-label="Integrantes de la sesión"
              className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-[#2C3440] pt-1"
            >
              {members.map((m, idx) => {
                const isActive = idx === safeActiveIndex;
                const memberDone = m.name.trim().length > 0 && m.favorites.length >= 2;
                const displayName = m.name.trim() || `Persona ${idx + 1}`;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveIndex(idx)}
                    className={`-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold whitespace-nowrap transition ${
                      isActive
                        ? "border-[#00E054] text-[#F4F6F8]"
                        : "border-transparent text-[#667788] hover:text-[#99AABB]"
                    }`}
                  >
                    <span>{displayName}</span>
                    {memberDone ? (
                      <Check className="h-3.5 w-3.5 text-[#00E054]" />
                    ) : (
                      <span className="text-[11px] font-normal text-[#667788]">
                        {m.favorites.length}/3
                      </span>
                    )}
                  </button>
                );
              })}

              {members.length < 5 && (
                <button
                  type="button"
                  onClick={handleAddMember}
                  aria-label="Agregar persona"
                  className="-mb-px inline-flex shrink-0 items-center gap-1 border-b-2 border-transparent px-3 py-2.5 text-xs font-medium whitespace-nowrap text-[#99AABB] transition hover:text-[#F4F6F8]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Persona
                </button>
              )}
            </nav>

            {error && (
              <div
                role="alert"
                className="mt-4 border-l-2 border-[#F05252] bg-[#1C2228] px-3 py-2 text-xs font-medium text-[#F4F6F8]"
              >
                {error}
              </div>
            )}

            <MemberCard
              member={activeMember}
              index={safeActiveIndex}
              availableGenres={availableGenres}
              canRemove={members.length > 2}
              mediaTypeFilter={mediaTypeFilter}
              onChangeMediaType={setMediaTypeFilter}
              onUpdate={handleUpdateMember}
              onRemove={() => handleRemoveMember(activeMember.id)}
            />
          </>
        ) : (
          <div className="space-y-6 pt-2">
            {results && <Top5Results data={results} />}
            <div className="border-t border-[#2C3440] pt-4">
              <button
                type="button"
                onClick={() => setView("session")}
                className="rounded-[4px] border border-[#2C3440] px-4 py-2 text-xs font-semibold text-[#F4F6F8] transition hover:border-[#455468] hover:bg-[#1C2228]"
              >
                Ajustar gustos
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Grounded sticky bottom bar in session mode */}
      {view === "session" && (
        <footer className="sticky bottom-0 z-20 border-t border-[#2C3440] bg-[#14181C]/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
            <p className="min-w-0 truncate text-xs text-[#99AABB]">
              {isReady
                ? `${readyCount} de ${members.length} listos`
                : `Falta elegir títulos para ${
                    firstIncomplete?.name.trim() || "un integrante"
                  }`}
            </p>
            <button
              type="button"
              disabled={loading}
              onClick={handleRecommend}
              className={`inline-flex shrink-0 items-center gap-2 rounded-[4px] px-4 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                isReady
                  ? "bg-[#00C030] text-[#07160B] hover:bg-[#00D639]"
                  : "border border-[#2C3440] bg-[#1C2228] text-[#F4F6F8] hover:border-[#455468]"
              }`}
            >
              {loading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Buscando coincidencias...
                </>
              ) : (
                "Ver Top 5"
              )}
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}
