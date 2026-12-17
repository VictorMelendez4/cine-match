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
    <div className="flex min-h-screen flex-col bg-[#13100E] text-[#F5EFE6]">
      <header className="sticky top-0 z-30 border-b border-[#312822] bg-[#13100E]">
        <div className="mx-auto flex w-full max-w-[1680px] items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-10 xl:px-12">
          <div className="flex items-center gap-2.5">
            <BrandMark />
            <div className="flex items-center gap-2">
              {showingResults ? (
                <span className="font-editorial text-xl font-semibold tracking-[-0.02em] text-[#F5EFE6]">
                  Tanda
                </span>
              ) : (
                <h1 className="font-editorial text-xl font-semibold tracking-[-0.02em] text-[#F5EFE6]">
                  Tanda
                </h1>
              )}
              <RegionMenu value={activeRegion} onChange={handleRegionChange} />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => roomCtrl.setRoomPanelOpen((prev) => !prev)}
              className={`min-h-[32px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                inRoom
                  ? "bg-[#E89B3C]/15 text-[#E89B3C] ring-1 ring-[#E89B3C]/50"
                  : "bg-[#1A1512] text-[#F5EFE6] hover:bg-[#26201B] hover:text-[#E89B3C]"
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
                  className="inline-flex min-h-[32px] items-center gap-2 rounded-lg bg-[#1A1512] px-3 py-1.5 text-xs font-semibold text-[#F5EFE6] transition-colors duration-150 hover:bg-[#26201B] hover:text-[#E89B3C]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Editar sesión
                </button>
              </>
            ) : (
              !inRoom && (
                <button
                  type="button"
                  onClick={local.loadExample}
                  className="min-h-[32px] rounded-lg bg-[#1A1512] px-3 py-1.5 text-xs font-semibold text-[#B9AA99] transition-colors duration-150 hover:bg-[#26201B] hover:text-[#F5EFE6]"
                >
                  Ejemplo
                </button>
              )
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1680px] flex-1 px-4 pb-10 sm:px-6 lg:px-10 xl:px-12">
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
            <PlatformSelector
              region={activeRegion}
              selectedPlatforms={activePlatforms}
              groupMood={activeMood}
              onTogglePlatform={handleTogglePlatform}
              onChangeMood={handleChangeMood}
            />

            <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start lg:gap-8 xl:grid-cols-[360px_minmax(0,1fr)] xl:gap-10">
              <aside className="lg:sticky lg:top-[61px] lg:max-h-[calc(100vh-185px)] lg:overflow-y-auto lg:border-r lg:border-[#312822] lg:py-4 lg:pr-8 xl:pr-10">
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
                className="min-h-[36px] rounded-lg bg-[#1A1512] px-4 py-2 text-xs font-semibold text-[#F5EFE6] transition-colors duration-150 hover:bg-[#26201B] hover:text-[#E89B3C]"
              >
                Ajustar gustos
              </button>
              {inRoom && (
                <button
                  type="button"
                  onClick={() => void roomCtrl.triggerRecommend()}
                  className="min-h-[36px] rounded-lg bg-[#26201B] px-4 py-2 text-xs font-semibold text-[#E89B3C] transition-colors duration-150 hover:bg-[#312822]"
                >
                  Recalcular para la sala
                </button>
              )}
            </div>
          </div>
        )}
      </main>

      {!showingResults && (
        <footer className="sticky bottom-0 z-20 border-t border-[#312822] bg-[#13100E]">
          <div className="mx-auto flex w-full max-w-[1680px] items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-10 xl:px-12">
            <div className="flex min-w-0 items-center gap-2.5">
              {!inRoom && (
                <div className="hidden items-center gap-1 sm:flex" aria-hidden="true">
                  {local.members.map((m) => {
                    const done = m.name.trim().length > 0 && m.favorites.length >= 2;
                    return (
                      <span
                        key={m.id}
                        className={`h-1 w-4 rounded-sm transition-colors duration-150 ${
                          done ? "bg-[#E89B3C]" : "bg-[#312822]"
                        }`}
                      />
                    );
                  })}
                </div>
              )}
              <p className="min-w-0 truncate text-xs font-medium text-[#B9AA99]">{statusText}</p>
            </div>

            <button
              type="button"
              disabled={effectiveLoading}
              onClick={() => void handleRecommendClick()}
              className={`inline-flex min-h-[36px] shrink-0 items-center gap-2 rounded-md px-5 py-2 text-xs font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60 ${
                effectiveReady
                  ? "bg-[#E89B3C] text-[#1A1208] hover:bg-[#F2AE52]"
                  : "border border-[#4A3D34] bg-[#1A1512] text-[#F5EFE6] hover:border-[#E89B3C]/60"
              }`}
            >
              {effectiveLoading ? (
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
