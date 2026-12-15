import { Clapperboard, Loader2, Plus, Sparkles, Users, Wand2 } from "lucide-react";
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
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformId[]>([
    "netflix",
    "prime",
    "max",
    "disney",
    "apple_tv",
  ]);
  const [mediaTypeFilter, setMediaTypeFilter] = useState<MediaTypeFilter>("all");
  const [availableGenres, setAvailableGenres] = useState<string[]>(DEFAULT_GENRES);
  const [catalogMode, setCatalogMode] = useState<"demo" | "tmdb">("demo");
  const [results, setResults] = useState<RecommendResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchCatalogMeta()
      .then((meta) => {
        if (meta.genres.length > 0) setAvailableGenres(meta.genres);
        setCatalogMode(meta.mode);
      })
      .catch(() => {
        // Keep defaults if backend is still starting up
      });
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
    setMembers((prev) => [...prev, createEmptyMember(prev.length)]);
  };

  const handleRemoveMember = (id: string) => {
    if (members.length <= 2) return;
    setMembers((prev) => prev.filter((m) => m.id !== id));
  };

  const handleUpdateMember = (updated: ParticipantDraft) => {
    setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
  };

  const handleLoadExample = async () => {
    setError(null);
    try {
      const { results: catalog } = await searchTitles("", "all");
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
      }
    } catch {
      setError("Asegúrate de que el backend esté corriendo para cargar el ejemplo.");
    }
  };

  const isReady = members.every(
    (m) => m.name.trim().length > 0 && m.favorites.length >= 2 && m.favorites.length <= 3
  );

  const handleRecommend = async () => {
    setError(null);
    if (!isReady) {
      setError("Cada integrante debe tener nombre y entre 2 y 3 títulos favoritos.");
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
      setCatalogMode(response.mode);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado al recomendar.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-950 to-slate-900">
      <header className="border-b border-slate-800/80 bg-slate-950/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20">
              <Clapperboard className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-slate-100">
                CineMatch <span className="text-amber-400">MX</span>
              </h1>
              <p className="text-xs text-slate-400">
                Recomendador grupal con embeddings vectoriales · Catálogo México
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${
                catalogMode === "tmdb"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-300"
              }`}
            >
              {catalogMode === "tmdb" ? "TMDB Live (MX)" : "Modo Demo Offline (MX)"}
            </span>
            <button
              type="button"
              onClick={handleLoadExample}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-amber-500/50 hover:text-amber-300"
            >
              <Wand2 className="h-3.5 w-3.5" />
              Cargar ejemplo
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <PlatformSelector
          selectedPlatforms={selectedPlatforms}
          onTogglePlatform={handleTogglePlatform}
          mediaTypeFilter={mediaTypeFilter}
          onChangeMediaType={setMediaTypeFilter}
        />

        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
              <Users className="h-4 w-4 text-amber-400" />
              Integrantes de la sesión ({members.length}/5)
            </h2>
            {members.length < 5 && (
              <button
                type="button"
                onClick={handleAddMember}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-amber-500/60 hover:text-amber-300"
              >
                <Plus className="h-3.5 w-3.5" />
                Agregar persona
              </button>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {members.map((member, index) => (
              <MemberCard
                key={member.id}
                member={member}
                index={index}
                availableGenres={availableGenres}
                canRemove={members.length > 2}
                onUpdate={handleUpdateMember}
                onRemove={() => handleRemoveMember(member.id)}
              />
            ))}
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="flex justify-center pt-2">
          <button
            type="button"
            disabled={loading}
            onClick={handleRecommend}
            className="inline-flex items-center gap-2 rounded-2xl bg-amber-500 px-7 py-3.5 text-sm font-bold text-slate-950 shadow-xl shadow-amber-500/20 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Calculando embeddings del grupo...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Encontrar Top 5 para el Grupo
              </>
            )}
          </button>
        </div>

        {results && <Top5Results data={results} />}
      </main>
    </div>
  );
}
