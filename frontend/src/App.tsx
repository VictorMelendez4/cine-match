import { ArrowLeft, Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { BrandMark } from "./components/BrandMark";
import { ParticipantTabs } from "./components/ParticipantTabs";
import { ParticipantWorkspace } from "./components/ParticipantWorkspace";
import { PlatformSelector } from "./components/PlatformSelector";
import { RegionMenu } from "./components/RegionMenu";
import { RoomBar } from "./components/RoomBar";
import { TitleSearch } from "./components/TitleSearch";
import { Top5Results } from "./components/Top5Results";
import { useGroupSession } from "./hooks/useGroupSession";
import { useRoomSession } from "./hooks/useRoomSession";
import {
  getPlatformsForRegion,
  type MediaTypeFilter,
  type MoodId,
  type ParticipantDraft,
  type PlatformId,
  type RecommendResponse,
  type RegionCode,
  type TitleItem,
} from "./types";

export default function App() {
  const local = useGroupSession();
  const roomCtrl = useRoomSession();

  const inRoom = Boolean(roomCtrl.room && roomCtrl.myMember);
  const activeRegion: RegionCode = roomCtrl.room ? roomCtrl.room.region : local.region;
  const activePlatforms: PlatformId[] = roomCtrl.room
    ? roomCtrl.room.selected_platforms
    : local.selectedPlatforms;
  const activeMediaFilter: MediaTypeFilter = roomCtrl.room
    ? roomCtrl.room.media_type_filter
    : local.mediaTypeFilter;
  const activeMood: MoodId = roomCtrl.room ? roomCtrl.room.group_mood : local.groupMood;

  const myRoomDraft: ParticipantDraft | null = roomCtrl.myMember
    ? {
        id: roomCtrl.myMember.id,
        name: roomCtrl.myMember.name,
        favorites: roomCtrl.myMember.favorite_titles,
        avoidedGenres: roomCtrl.myMember.avoided_genres,
        maxRuntimeMinutes: roomCtrl.myMember.max_runtime_minutes,
      }
    : null;

  const currentMember = inRoom && myRoomDraft ? myRoomDraft : local.activeMember;
  const activeResults = inRoom ? roomCtrl.room?.results ?? null : local.results;
  const showingResults = local.view === "results" && activeResults !== null;

  const prevRoomResultsRef = useRef<RecommendResponse | null>(null);
  const { setView } = local;
  const switchView = useCallback(
    (nextView: "session" | "results") => {
      const reducedMotion =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const docWithTransition = document as Document & {
        startViewTransition?: (cb: () => void) => unknown;
      };
      if (!reducedMotion && typeof docWithTransition.startViewTransition === "function") {
        docWithTransition.startViewTransition(() => {
          flushSync(() => setView(nextView));
        });
        return;
      }
      setView(nextView);
    },
    [setView]
  );

  useEffect(() => {
    const nextResults = roomCtrl.room?.results ?? null;
    if (inRoom && nextResults && nextResults !== prevRoomResultsRef.current) {
      switchView("results");
    }
    prevRoomResultsRef.current = nextResults;
  }, [inRoom, roomCtrl.room?.results, switchView]);

  const handleRegionChange = (nextRegion: RegionCode) => {
    local.setRegion(nextRegion);
    if (inRoom) {
      const allowed = new Set(getPlatformsForRegion(nextRegion));
      const filteredPlatforms = activePlatforms.filter((p) => allowed.has(p));
      const nextPlatforms =
        filteredPlatforms.length > 0
          ? filteredPlatforms
          : (["netflix", "prime", "max", "disney"] as PlatformId[]).filter((p) =>
              allowed.has(p)
            );
      void roomCtrl.syncSettings({
        region: nextRegion,
        selectedPlatforms: nextPlatforms,
        mediaTypeFilter: activeMediaFilter,
        groupMood: activeMood,
      });
    }
  };

  const handleTogglePlatform = (plat: PlatformId) => {
    if (inRoom) {
      const next = activePlatforms.includes(plat)
        ? activePlatforms.length > 1
          ? activePlatforms.filter((p) => p !== plat)
          : activePlatforms
        : [...activePlatforms, plat];
      void roomCtrl.syncSettings({
        region: activeRegion,
        selectedPlatforms: next,
        mediaTypeFilter: activeMediaFilter,
        groupMood: activeMood,
      });
      return;
    }
    local.togglePlatform(plat);
  };

  const handleChangeMood = (nextMood: MoodId) => {
    local.setGroupMood(nextMood);
    if (inRoom) {
      void roomCtrl.syncSettings({
        region: activeRegion,
        selectedPlatforms: activePlatforms,
        mediaTypeFilter: activeMediaFilter,
        groupMood: nextMood,
      });
    }
  };

  const handleChangeMediaType = (nextType: MediaTypeFilter) => {
    local.setMediaTypeFilter(nextType);
    if (inRoom) {
      void roomCtrl.syncSettings({
        region: activeRegion,
        selectedPlatforms: activePlatforms,
        mediaTypeFilter: nextType,
        groupMood: activeMood,
      });
    }
  };

  const handleUpdateCurrentMember = (updated: ParticipantDraft) => {
    if (inRoom) {
      roomCtrl.syncMyProfile({
        name: updated.name,
        favorites: updated.favorites,
        avoidedGenres: updated.avoidedGenres,
        maxRuntimeMinutes: updated.maxRuntimeMinutes,
        ready: updated.favorites.length >= 2,
      });
      return;
    }
    local.updateMember(updated);
  };

  const handleToggleFavorite = (title: TitleItem) => {
    const exists = currentMember.favorites.some((f) => f.id === title.id);
    if (exists) {
      handleUpdateCurrentMember({
        ...currentMember,
        favorites: currentMember.favorites.filter((f) => f.id !== title.id),
      });
      return;
    }
    if (currentMember.favorites.length >= 3) return;
    handleUpdateCurrentMember({
      ...currentMember,
      favorites: [...currentMember.favorites, title],
    });
  };

  const handleRecommendClick = async () => {
    if (inRoom) {
      const ok = await roomCtrl.triggerRecommend();
      if (ok) {
        switchView("results");
      }
      return;
    }
    await local.submitRecommendations();
  };

  const roomMembersReady = roomCtrl.room
    ? roomCtrl.room.members.filter((m) => m.favorite_titles.length >= 2).length
    : 0;
  const roomTotalMembers = roomCtrl.room ? roomCtrl.room.members.length : 0;
  const roomIsReady = inRoom && roomTotalMembers >= 2 && roomMembersReady === roomTotalMembers;
  const effectiveReady = inRoom ? roomIsReady : local.isReady;
  const effectiveLoading = inRoom ? roomCtrl.roomLoading : local.loading;
  const effectiveError = inRoom ? roomCtrl.roomError : local.error;

  const statusText = inRoom
    ? roomTotalMembers < 2
      ? "Comparte el QR o código para que se una al menos 1 persona más"
      : roomIsReady
        ? `${roomMembersReady} de ${roomTotalMembers} listos en sala`
        : `${roomMembersReady} de ${roomTotalMembers} con 2+ títulos elegidos`
    : local.isReady
      ? `${local.readyCount} de ${local.members.length} listos`
      : `Falta elegir títulos para ${local.firstIncomplete?.name.trim() || "un integrante"}`;

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-[#0D0C0B] text-[#F3EFE8]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-[#E5A93B] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-[#141009]"
      >
        Ir al contenido principal
      </a>
      <header className="sticky top-0 z-30 border-b border-[#282420] bg-[#0D0C0B] pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex w-full max-w-[1680px] items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 sm:py-3 lg:px-10 xl:px-12">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <BrandMark />
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              {showingResults ? (
                <span
                  translate="no"
                  className="font-editorial text-[1.25rem] leading-none font-semibold tracking-[-0.025em] text-[#F3EFE8] sm:text-[1.35rem]"
                >
                  Tanda
                </span>
              ) : (
                <h1
                  translate="no"
                  className="font-editorial text-[1.25rem] leading-none font-semibold tracking-[-0.025em] text-[#F3EFE8] sm:text-[1.35rem]"
                >
                  Tanda
                </h1>
              )}
              <span className="hidden h-4 w-px bg-[#282420] sm:inline-block" aria-hidden="true" />
              <RegionMenu value={activeRegion} onChange={handleRegionChange} />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => roomCtrl.setRoomPanelOpen((prev) => !prev)}
              className={`min-h-[32px] shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-[background-color,color,border-color,transform] duration-100 ease-out active:scale-[0.97] sm:px-3 ${
                inRoom
                  ? "border-[#E5A93B]/60 bg-[#E5A93B]/15 text-[#E5A93B]"
                  : "border-[#282420] bg-[#161412] text-[#F3EFE8] hover:border-[#3D3730] hover:bg-[#23201C] hover:text-[#E5A93B]"
              }`}
            >
              {inRoom ? `Sala ${roomCtrl.room?.code}` : "Sala en vivo"}
            </button>

            {showingResults ? (
              <>
                <h1 className="sr-only">Tanda — Resultados del grupo</h1>
                <button
                  type="button"
                  onClick={() => switchView("session")}
                  className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#282420] bg-[#161412] px-2.5 py-1.5 text-xs font-semibold text-[#F3EFE8] transition-[background-color,color,border-color,transform] duration-100 ease-out hover:border-[#3D3730] hover:bg-[#23201C] hover:text-[#E5A93B] active:scale-[0.97] sm:gap-2 sm:px-3"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Editar<span className="hidden sm:inline"> sesión</span>
                  </span>
                </button>
              </>
            ) : (
              !inRoom && (
                <button
                  type="button"
                  onClick={local.loadExample}
                  className="min-h-[32px] shrink-0 whitespace-nowrap rounded-md border border-[#282420] bg-transparent px-2.5 py-1.5 text-xs font-medium text-[#C2B9AC] transition-[background-color,color,border-color,transform] duration-100 ease-out hover:border-[#3D3730] hover:bg-[#161412] hover:text-[#F3EFE8] active:scale-[0.97] sm:px-3"
                >
                  Ejemplo
                </button>
              )
            )}
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-[1680px] flex-1 px-4 pb-10 sm:px-6 lg:px-10 xl:px-12"
      >
        {(roomCtrl.roomPanelOpen || inRoom) && (
          <RoomBar
            room={roomCtrl.room}
            myMemberId={roomCtrl.memberId}
            pendingCode={roomCtrl.pendingJoinCode}
            wsConnected={roomCtrl.wsConnected}
            loading={roomCtrl.roomLoading}
            error={roomCtrl.roomError}
            onCreateRoom={(hostName) =>
              void roomCtrl.startRoom({
                hostName: hostName || currentMember.name,
                region: activeRegion,
                selectedPlatforms: activePlatforms,
                mediaTypeFilter: activeMediaFilter,
                groupMood: activeMood,
              })
            }
            onJoinRoom={(code, name) => void roomCtrl.enterRoom(code, name)}
            onLeaveRoom={() => {
              void roomCtrl.exitRoom();
              switchView("session");
            }}
            onClosePanel={() => roomCtrl.setRoomPanelOpen(false)}
          />
        )}

        {!showingResults ? (
          <>
            <section className="flex flex-col gap-2 border-b border-[#282420] pt-6 pb-5 sm:flex-row sm:items-end sm:justify-between">
              <div className="space-y-1">
                <h2 className="font-editorial text-3xl leading-[1.06] font-semibold tracking-[-0.025em] text-[#F3EFE8] sm:text-4xl">
                  ¿Qué vemos hoy?
                </h2>
                <p className="max-w-[58ch] text-xs leading-relaxed text-[#968D81] sm:text-[13px]">
                  Cada integrante elige 2 o 3 títulos que disfrute; cruzamos sus gustos para armar la
                  cartelera justa del grupo.
                </p>
              </div>
              <p className="font-num shrink-0 text-xs font-medium text-[#C2B9AC]">
                {inRoom ? `${roomTotalMembers} en sala` : `${local.members.length} integrantes`} ·{" "}
                <span className="text-[#E5A93B]">{activePlatforms.length} plataformas</span>
              </p>
            </section>

            <PlatformSelector
              region={activeRegion}
              selectedPlatforms={activePlatforms}
              groupMood={activeMood}
              onTogglePlatform={handleTogglePlatform}
              onChangeMood={handleChangeMood}
            />

            <div className="grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-10 xl:grid-cols-[380px_minmax(0,1fr)] xl:gap-12">
              <aside className="overscroll-contain lg:sticky lg:top-[61px] lg:max-h-[calc(100vh-140px)] lg:overflow-y-auto lg:border-r lg:border-[#282420] lg:py-6 lg:pr-9 xl:pr-11">
                {!inRoom && (
                  <ParticipantTabs
                    members={local.members}
                    activeIndex={local.activeIndex}
                    onSelect={local.setActiveIndex}
                    onAdd={local.addMember}
                  />
                )}

                {effectiveError && (
                  <div
                    role="alert"
                    className="mt-4 flex items-center gap-2.5 rounded-lg bg-[#E06352]/10 px-4 py-2.5 text-xs font-medium text-[#F5EFE6]"
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full bg-[#E06352]"
                      aria-hidden="true"
                    />
                    <span>{effectiveError}</span>
                  </div>
                )}

                <ParticipantWorkspace
                  member={currentMember}
                  index={inRoom ? 0 : local.activeIndex}
                  availableGenres={local.availableGenres}
                  canRemove={!inRoom && local.members.length > 2}
                  onUpdate={handleUpdateCurrentMember}
                  onToggleTitle={handleToggleFavorite}
                  onRemove={() => local.removeMember(currentMember.id)}
                />
              </aside>

              <div className="min-w-0 py-5 lg:py-6">
                <TitleSearch
                  selectedTitles={currentMember.favorites}
                  onToggleTitle={handleToggleFavorite}
                  mediaTypeFilter={activeMediaFilter}
                  onChangeMediaType={handleChangeMediaType}
                  region={activeRegion}
                />
              </div>
            </div>
          </>
        ) : (
          <div className="space-y-6 pt-5">
            {activeResults && (
              <Top5Results
                data={activeResults}
                selectedPlatforms={activePlatforms}
                votes={inRoom ? roomCtrl.room?.votes : local.localVotes}
                myVotes={inRoom ? roomCtrl.myVotes : undefined}
                rouletteWinnerId={
                  inRoom ? roomCtrl.room?.roulette_winner_id : local.rouletteWinnerId
                }
                dismissing={effectiveLoading}
                onDismiss={(tid) =>
                  inRoom ? void roomCtrl.dismissTitle(tid) : void local.dismissLocalTitle(tid)
                }
                onVote={(tid, dir) =>
                  inRoom ? void roomCtrl.voteTitle(tid, dir) : local.voteLocal(tid, dir)
                }
                onSpinRoulette={() =>
                  inRoom ? void roomCtrl.spinRoulette() : local.spinLocalRoulette()
                }
              />
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => switchView("session")}
                className="min-h-[36px] rounded-md bg-[#1A1512] px-4 py-2 text-xs font-semibold text-[#F5EFE6] transition-[background-color,color,transform] duration-100 ease-out hover:bg-[#26201B] hover:text-[#E89B3C] active:scale-[0.97]"
              >
                Ajustar gustos
              </button>
              {inRoom && (
                <button
                  type="button"
                  onClick={() => void roomCtrl.triggerRecommend()}
                  className="min-h-[36px] rounded-md bg-[#26201B] px-4 py-2 text-xs font-semibold text-[#E89B3C] transition-[background-color,transform] duration-100 ease-out hover:bg-[#312822] active:scale-[0.97]"
                >
                  Recalcular para la sala
                </button>
              )}
            </div>
          </div>
        )}
      </main>

      {!showingResults && (
        <footer className="sticky bottom-0 z-20 border-t border-[#282420] bg-[#0D0C0B] pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto flex w-full max-w-[1680px] items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-10 xl:px-12">
            <div className="flex min-w-0 items-center gap-3">
              {!inRoom && (
                <div className="hidden items-center gap-1.5 sm:flex" aria-hidden="true">
                  {local.members.map((m, idx) => {
                    const done = m.name.trim().length > 0 && m.favorites.length >= 2;
                    return (
                      <span
                        key={m.id}
                        className={`font-num inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors duration-150 ${
                          done
                            ? "bg-[#E5A93B]/15 text-[#E5A93B]"
                            : "bg-[#161412] text-[#968D81]"
                        }`}
                      >
                        <span className="max-w-[72px] truncate">
                          {m.name.trim() || `P${idx + 1}`}
                        </span>
                        <span>{done ? "✓" : `${m.favorites.length}/2`}</span>
                      </span>
                    );
                  })}
                </div>
              )}
              <p
                aria-live="polite"
                className="min-w-0 truncate text-xs font-medium text-[#C2B9AC]"
              >
                {statusText}
              </p>
            </div>

            <button
              type="button"
              disabled={effectiveLoading}
              onClick={() => void handleRecommendClick()}
              className={`inline-flex min-h-[38px] shrink-0 items-center gap-2 rounded-md px-5 py-2 text-xs font-semibold transition-[background-color,border-color,transform] duration-100 ease-out active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 ${
                effectiveReady
                  ? "bg-[#E5A93B] text-[#141009] hover:bg-[#F0BA54]"
                  : "border border-[#3D3730] bg-[#161412] text-[#F3EFE8] hover:border-[#E5A93B]/60"
              }`}
            >
              {effectiveLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Buscando coincidencias…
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
