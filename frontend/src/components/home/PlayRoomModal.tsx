import {
  ChevronDown,
  Film,
  Flame,
  Loader2,
  Plus,
  QrCode,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { useRef, useState } from "react";
import { useDialogA11y } from "../../hooks/useDialogA11y";
import {
  ALL_MOODS,
  MOOD_LABELS,
  PLATFORM_LABELS,
  REGION_LABELS,
  getPlatformsForRegion,
  type MediaTypeFilter,
  type MoodId,
  type PlatformId,
  type RegionCode,
  type TitleItem,
} from "../../types";
import { GAME_MODE_META, type GameMode } from "../../types/game";
import type { LocalPlayerSetup } from "../game/LocalGameFlow";
import { PlatformIcon } from "../PlatformIcon";
import { Poster } from "../Poster";

interface PlayRoomModalProps {
  mode: GameMode;
  region: RegionCode;
  selectedPlatforms: PlatformId[];
  mediaTypeFilter: MediaTypeFilter;
  groupMood: MoodId;
  maxRuntimeMinutes: number | null;
  seedTitle: TitleItem | null;
  pinnedTitles?: TitleItem[];
  inviteMode?: boolean;
  manualJoin?: boolean;
  myName: string;
  joinCodeInput: string;
  localPlayers: LocalPlayerSetup[];
  roomLoading: boolean;
  localLoading: boolean;
  errorMessage?: string | null;
  onSelectMode: (mode: GameMode) => void;
  onTogglePlatform: (plat: PlatformId) => void;
  onChangeMood: (mood: MoodId) => void;
  onChangeMediaType: (mt: MediaTypeFilter) => void;
  onChangeMaxRuntime: (minutes: number | null) => void;
  onChangeMyName: (name: string) => void;
  onChangeJoinCode: (code: string) => void;
  onCreateRoom: () => void;
  onJoinRoom: () => void;
  onUpdateLocalPlayers: (updater: (prev: LocalPlayerSetup[]) => LocalPlayerSetup[]) => void;
  onPickLocalFavorites: (playerIdx: number) => void;
  onPickLocalProposal: (playerIdx: number) => void;
  onStartLocalGame: () => void;
  onClearSeed: () => void;
  onClearPinned?: () => void;
  onClearError?: () => void;
  onClose: () => void;
}

export function PlayRoomModal({
  mode,
  region,
  selectedPlatforms,
  mediaTypeFilter,
  groupMood,
  maxRuntimeMinutes,
  seedTitle,
  pinnedTitles = [],
  inviteMode = false,
  manualJoin = false,
  myName,
  joinCodeInput,
  localPlayers,
  roomLoading,
  localLoading,
  errorMessage = null,
  onSelectMode,
  onTogglePlatform,
  onChangeMood,
  onChangeMediaType,
  onChangeMaxRuntime,
  onChangeMyName,
  onChangeJoinCode,
  onCreateRoom,
  onJoinRoom,
  onUpdateLocalPlayers,
  onPickLocalFavorites,
  onPickLocalProposal,
  onStartLocalGame,
  onClearSeed,
  onClearPinned,
  onClearError,
  onClose,
}: PlayRoomModalProps) {
  const [deviceTab, setDeviceTab] = useState<"multi" | "single">("multi");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showCreateFlow, setShowCreateFlow] = useState(!inviteMode);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y(dialogRef, onClose);

  const regionPlatforms = getPlatformsForRegion(region);
  const activeModeMeta = GAME_MODE_META[mode];
  const isSolo = mode === "solo";
  const visibleLocalPlayers =
    isSolo ? localPlayers.slice(0, 1) : mode === "couple" ? localPlayers.slice(0, 2) : localPlayers;
  const isDedicatedInvite = inviteMode && !showCreateFlow;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Jugar en Sala"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="animate-panel-reveal flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-[#222631] bg-[#0B0C10] sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#222631] px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <h2 className="font-editorial text-xl font-bold text-[#FFFFFF] sm:text-2xl">
              {isDedicatedInvite ? "Unirme a una sala" : "Jugar en Sala"}
            </h2>
            <p className="mt-0.5 text-xs text-[#8E98AE]">
              {isDedicatedInvite
                ? manualJoin
                  ? "Escribe tu nombre y entra con el código."
                  : "Invitación a sala en vivo · Escribe tu nombre y entra."
                : "Elige modo y empiecen a deslizar el mismo mazo."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#B4BCCB] hover:bg-[#161A23] hover:text-[#FFFFFF]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-5">
          {errorMessage && (
            <div
              role="alert"
              className="flex items-center gap-2.5 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/15 px-3.5 py-2.5 text-xs font-medium text-[#FFFFFF]"
            >
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#EF4444]" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {isDedicatedInvite ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!roomLoading && joinCodeInput.trim()) onJoinRoom();
              }}
              className="space-y-4"
            >
              <div className="rounded-xl border border-[#1D63DC]/50 bg-[#0E1422] px-4 py-3 text-xs text-[#B4BCCB]">
                {manualJoin ? "Entrar a sala en vivo" : "Invitación a sala en vivo"}{" "}
                {joinCodeInput.trim() && (
                  <strong className="font-code ml-1 text-sm tracking-wider text-[#FFFFFF]">
                    {joinCodeInput.trim().toUpperCase()}
                  </strong>
                )}
              </div>

              <div>
                <label
                  htmlFor="invite-code-input"
                  className="block text-xs font-medium text-[#B4BCCB]"
                >
                  Código de sala
                </label>
                <input
                  id="invite-code-input"
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => onChangeJoinCode(e.target.value.toUpperCase())}
                  placeholder="ABC123"
                  maxLength={8}
                  className="font-code mt-1.5 w-full rounded-lg border border-[#222631] bg-[#0E1015] px-3 py-2.5 text-sm font-semibold tracking-wider text-[#FFFFFF] uppercase placeholder:text-[#8E98AE] focus:border-[#609BFF] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="modal-name-input" className="block text-xs font-medium text-[#B4BCCB]">
                  Tu nombre
                </label>
                <input
                  id="modal-name-input"
                  type="text"
                  value={myName}
                  onChange={(e) => onChangeMyName(e.target.value)}
                  placeholder="Ej. Ana"
                  maxLength={40}
                  className="mt-1.5 w-full rounded-lg border border-[#222631] bg-[#0E1015] px-3 py-2.5 text-sm text-[#FFFFFF] placeholder:text-[#8E98AE] focus:border-[#609BFF] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={roomLoading || !joinCodeInput.trim()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#1D63DC] px-4 py-2.5 text-sm font-bold text-[#FFFFFF] transition-colors hover:bg-[#1752B8] disabled:opacity-50"
              >
                {roomLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                Entrar a la sala
              </button>

              <div className="border-t border-[#222631] pt-3 text-center">
                <button
                  type="button"
                  onClick={() => {
                    onClearError?.();
                    setShowCreateFlow(true);
                  }}
                  className="text-xs font-medium text-[#B4BCCB] hover:text-[#609BFF] hover:underline"
                >
                  ¿Prefieres crear una sala nueva?
                </button>
              </div>
            </form>
          ) : (
          <>
          {/* Optional Watchlist Deck Banner ("Armar Sala con tu lista") */}
          {pinnedTitles.length > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#1D63DC]/50 bg-[#0E1422] p-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#609BFF]">
                  Mazo con tu lista Por ver juntos ({pinnedTitles.length}{" "}
                  {pinnedTitles.length === 1 ? "título" : "títulos"})
                </p>
                <p className="truncate text-xs text-[#B4BCCB]">
                  {pinnedTitles
                    .slice(0, 3)
                    .map((t) => t.title)
                    .join(" · ")}
                </p>
              </div>
              {onClearPinned && (
                <button
                  type="button"
                  onClick={onClearPinned}
                  aria-label="Quitar lista Por ver juntos"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#8E98AE] hover:text-[#FFFFFF]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Optional Seed Vibe Banner ("Armar Sala con esta vibra") */}
          {seedTitle && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#1D63DC]/50 bg-[#0E1422] p-2.5">
              <div className="flex min-w-0 items-center gap-3">
                <div className="w-9 shrink-0">
                  <Poster item={seedTitle} compact />
                </div>
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#609BFF]">
                    <Film className="h-3 w-3" aria-hidden="true" />
                    Mazo inspirado en esta vibra
                  </p>
                  <p className="truncate text-xs font-semibold text-[#FFFFFF]">{seedTitle.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClearSeed}
                aria-label="Quitar película semilla"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#8E98AE] hover:text-[#FFFFFF]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Compact Mobile-First 4-Mode Selector */}
          <section aria-label="Modo de juego" className="space-y-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(["solo", "couple", "friends", "family"] as GameMode[]).map((m) => {
                const meta = GAME_MODE_META[m];
                const active = mode === m;
                const Icon =
                  m === "solo"
                    ? User
                    : m === "couple"
                      ? Flame
                      : m === "friends"
                        ? Users
                        : Shield;
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      onClearError?.();
                      onSelectMode(m);
                    }}
                    className={`flex min-h-[64px] flex-col items-start justify-between rounded-xl border p-2.5 text-left transition-colors sm:p-3 ${
                      active
                        ? "border-[#1D63DC] bg-[#0E1422]"
                        : "border-[#222631] bg-[#0E1015] hover:border-[#343A4B]"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <Icon
                        className={`h-3.5 w-3.5 shrink-0 ${active ? "text-[#609BFF]" : "text-[#8E98AE]"}`}
                      />
                      <span className="font-num text-[10px] text-[#8E98AE]">{meta.duration}</span>
                    </div>
                    <span className="font-editorial mt-1.5 text-sm font-bold text-[#FFFFFF] sm:text-base">
                      {meta.label}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[#B4BCCB]">
              <strong className="text-[#609BFF]">{activeModeMeta.deckSize} cartas</strong> ·{" "}
              {activeModeMeta.perk}
            </p>
          </section>

          {/* Mobile-First Collapsible Settings: Platforms Grid + Wrapping Vibe + Media Type */}
          <div className="rounded-xl border border-[#222631] bg-[#0E1015]">
            <button
              type="button"
              onClick={() => setFiltersOpen((p) => !p)}
              aria-expanded={filtersOpen}
              className="flex min-h-[44px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs"
            >
              <span className="inline-flex min-w-0 items-center gap-2 font-semibold text-[#FFFFFF]">
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#609BFF]" />
                <span className="truncate">
                  Ajustes: {selectedPlatforms.length} plat. · {MOOD_LABELS[groupMood]}
                  {maxRuntimeMinutes ? ` · < ${maxRuntimeMinutes} min` : ""}
                </span>
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-[#8E98AE] transition-transform ${
                  filtersOpen ? "rotate-180 text-[#609BFF]" : ""
                }`}
              />
            </button>

            {filtersOpen && (
              <div className="animate-panel-reveal space-y-4 border-t border-[#222631] px-3.5 py-3.5">
                {/* Platforms: Clean 3-column wrapping grid, ZERO horizontal clipping */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#B4BCCB]">
                      Plataformas ({REGION_LABELS[region]})
                    </span>
                    <span className="font-num text-[#8E98AE]">
                      {selectedPlatforms.length} de {regionPlatforms.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {regionPlatforms.map((plat) => {
                      const active = selectedPlatforms.includes(plat);
                      return (
                        <button
                          key={plat}
                          type="button"
                          aria-pressed={active}
                          onClick={() => onTogglePlatform(plat)}
                          className={`flex min-h-[40px] items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[11px] font-semibold transition-colors ${
                            active
                              ? "border-[#1D63DC] bg-[#0E1422] text-[#FFFFFF]"
                              : "border-[#222631] bg-[#13161D] text-[#8E98AE] hover:text-[#B4BCCB]"
                          }`}
                        >
                          <PlatformIcon platform={plat} size="xs" />
                          <span className="truncate" translate="no">
                            {PLATFORM_LABELS[plat]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Vibe: Clean wrapping pills, ZERO mid-word clipping */}
                <div className="space-y-2">
                  <span className="block text-[11px] font-semibold text-[#B4BCCB]">
                    Vibra de hoy
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_MOODS.map((m) => {
                      const active = groupMood === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={active}
                          onClick={() => onChangeMood(m)}
                          className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? "border-[#1D63DC] bg-[#1D63DC]/20 font-semibold text-[#FFFFFF]"
                              : "border-[#222631] bg-[#13161D] text-[#B4BCCB] hover:text-[#FFFFFF]"
                          }`}
                        >
                          {MOOD_LABELS[m]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Media Type: Full-width 38px touch targets */}
                <div className="space-y-2">
                  <span className="block text-[11px] font-semibold text-[#B4BCCB]">Formato</span>
                  <div
                    role="group"
                    aria-label="Tipo de título"
                    className="grid grid-cols-3 gap-1.5 text-xs"
                  >
                    {(
                      [
                        { id: "all", label: "Todo" },
                        { id: "movie", label: "Películas" },
                        { id: "tv", label: "Series" },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={mediaTypeFilter === t.id}
                        onClick={() => onChangeMediaType(t.id)}
                        className={`min-h-[38px] rounded-lg border px-3 py-1.5 font-semibold transition-colors ${
                          mediaTypeFilter === t.id
                            ? "border-[#1D63DC] bg-[#1D63DC] text-[#FFFFFF]"
                            : "border-[#222631] bg-[#13161D] text-[#B4BCCB] hover:text-[#FFFFFF]"
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Time-Boxed Runtime Quick-Lock */}
                <div className="space-y-2">
                  <span className="block text-[11px] font-semibold text-[#B4BCCB]">
                    Duración máxima
                  </span>
                  <div
                    role="group"
                    aria-label="Duración máxima"
                    className="grid grid-cols-3 gap-1.5 text-xs"
                  >
                    {(
                      [
                        { value: null, label: "Sin límite" },
                        { value: 105, label: "< 105 min" },
                        { value: 135, label: "< 135 min" },
                      ] as const
                    ).map((opt) => {
                      const active = maxRuntimeMinutes === opt.value;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          aria-pressed={active}
                          onClick={() => onChangeMaxRuntime(opt.value)}
                          className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 font-semibold transition-colors ${
                            active
                              ? "border-[#1D63DC] bg-[#1D63DC] text-[#FFFFFF]"
                              : "border-[#222631] bg-[#13161D] text-[#B4BCCB] hover:text-[#FFFFFF]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {isSolo ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#222631] bg-[#0E1015] p-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#FFFFFF]">Mazo personalizado para ti</p>
                  <p className="text-[11px] text-[#8E98AE]">
                    Desliza {activeModeMeta.deckSize} cartas a tu ritmo, con 1 Súper Sí y rescate adaptativo.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onPickLocalFavorites(0)}
                  className={`min-h-[34px] shrink-0 rounded-md px-3 py-1.5 text-[11px] font-semibold ${
                    (visibleLocalPlayers[0]?.favorites.length ?? 0) > 0
                      ? "bg-[#1D63DC]/18 text-[#609BFF]"
                      : "bg-[#161A23] text-[#B4BCCB] hover:text-[#FFFFFF]"
                  }`}
                >
                  Favoritas ({visibleLocalPlayers[0]?.favorites.length ?? 0})
                  {!seedTitle &&
                    pinnedTitles.length === 0 &&
                    (visibleLocalPlayers[0]?.favorites.length ?? 0) === 0 && (
                      <span className="ml-1 text-[#8E98AE]">· mín. 1</span>
                    )}
                </button>
              </div>

              <button
                type="button"
                disabled={localLoading}
                onClick={onStartLocalGame}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#1D63DC] px-4 py-2.5 text-xs font-bold text-[#FFFFFF] transition-colors hover:bg-[#1752B8] disabled:opacity-50"
              >
                {localLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                Empezar mazo solo ({activeModeMeta.deckSize} cartas)
              </button>
            </div>
          ) : (
            <>
          {/* Device Mode Tabs: Unmistakable active pill */}
          <div
            role="tablist"
            aria-label="Modo de dispositivo"
            className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#222631] bg-[#0E1015] p-1 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={deviceTab === "multi"}
              onClick={() => {
                onClearError?.();
                setDeviceTab("multi");
              }}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors ${
                deviceTab === "multi"
                  ? "bg-[#1D63DC]/20 text-[#FFFFFF] ring-1 ring-[#1D63DC]/60"
                  : "text-[#8E98AE] hover:text-[#B4BCCB]"
              }`}
            >
              <QrCode className={`h-3.5 w-3.5 ${deviceTab === "multi" ? "text-[#609BFF]" : ""}`} />
              Cada quien su celular
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={deviceTab === "single"}
              onClick={() => {
                onClearError?.();
                setDeviceTab("single");
              }}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors ${
                deviceTab === "single"
                  ? "bg-[#1D63DC]/20 text-[#FFFFFF] ring-1 ring-[#1D63DC]/60"
                  : "text-[#8E98AE] hover:text-[#B4BCCB]"
              }`}
            >
              <Smartphone
                className={`h-3.5 w-3.5 ${deviceTab === "single" ? "text-[#609BFF]" : ""}`}
              />
              Un solo celular
            </button>
          </div>

          {deviceTab === "multi" ? (
            <div className="space-y-3.5">
              <div>
                <label htmlFor="modal-name-input" className="block text-xs font-medium text-[#B4BCCB]">
                  Tu nombre
                </label>
                <input
                  id="modal-name-input"
                  type="text"
                  value={myName}
                  onChange={(e) => onChangeMyName(e.target.value)}
                  placeholder="Ej. Ana"
                  maxLength={40}
                  className="mt-1.5 w-full rounded-lg border border-[#222631] bg-[#0E1015] px-3 py-2.5 text-sm text-[#FFFFFF] placeholder:text-[#8E98AE] focus:border-[#609BFF] focus:outline-none"
                />
              </div>

              <button
                type="button"
                disabled={roomLoading}
                onClick={onCreateRoom}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#1D63DC] px-4 py-2.5 text-xs font-bold text-[#FFFFFF] transition-colors hover:bg-[#1752B8] disabled:opacity-50"
              >
                {roomLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                Crear sala ({activeModeMeta.label})
              </button>

              <div className="border-t border-[#222631] pt-3.5">
                <p className="text-xs font-medium text-[#B4BCCB]">¿Ya tienen código?</p>
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={joinCodeInput}
                    onChange={(e) => onChangeJoinCode(e.target.value.toUpperCase())}
                    placeholder="Ej. A4K9P2"
                    maxLength={8}
                    aria-label="Código de sala"
                    className="font-num w-full rounded-lg border border-[#222631] bg-[#0E1015] px-3 py-2 text-sm tracking-wider text-[#FFFFFF] uppercase placeholder:text-[#8E98AE] focus:border-[#609BFF] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={roomLoading || !joinCodeInput.trim()}
                    onClick={onJoinRoom}
                    className="min-h-[42px] shrink-0 rounded-lg border border-[#343A4B] bg-[#13161D] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:border-[#609BFF] disabled:opacity-45"
                  >
                    Entrar
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="divide-y divide-[#222631] rounded-xl border border-[#222631] bg-[#0E1015]">
              {visibleLocalPlayers.map((player, idx) => (
                <div
                  key={player.id}
                  className="flex flex-wrap items-center gap-2 p-2.5"
                >
                  <input
                    type="text"
                    value={player.name}
                    onChange={(e) =>
                      onUpdateLocalPlayers((prev) =>
                        prev.map((p, i) => (i === idx ? { ...p, name: e.target.value } : p))
                      )
                    }
                    aria-label={`Nombre de jugador ${idx + 1}`}
                    maxLength={40}
                    className="min-w-[110px] flex-1 bg-transparent px-1.5 py-1 text-sm font-medium text-[#FFFFFF] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => onPickLocalFavorites(idx)}
                    className={`min-h-[32px] rounded-md px-2.5 py-1 text-[11px] font-medium ${
                      player.favorites.length > 0
                        ? "bg-[#1D63DC]/18 text-[#609BFF]"
                        : "bg-[#161A23] text-[#B4BCCB] hover:text-[#FFFFFF]"
                    }`}
                  >
                    Favoritas ({player.favorites.length})
                    {!seedTitle && pinnedTitles.length === 0 && player.favorites.length === 0 && (
                      <span className="ml-1 text-[#8E98AE]">· mín. 1</span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onPickLocalProposal(idx)}
                    className={`min-h-[32px] rounded-md px-2.5 py-1 text-[11px] font-medium ${
                      player.proposal
                        ? "bg-[#191D27] text-[#609BFF]"
                        : "bg-[#161A23] text-[#B4BCCB] hover:text-[#FFFFFF]"
                    }`}
                  >
                    {player.proposal ? "Propuesta ✓" : "+ Proponer"}
                  </button>
                  {mode !== "couple" && idx > 0 && localPlayers.length > 2 && (
                    <button
                      type="button"
                      aria-label={`Quitar ${player.name}`}
                      onClick={() =>
                        onUpdateLocalPlayers((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-md text-[#8E98AE] hover:text-[#EF4444]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
              </div>

              {mode !== "couple" && localPlayers.length < 5 && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateLocalPlayers((prev) => [
                      ...prev,
                      {
                        id: `p-${Date.now()}`,
                        name: `Persona ${prev.length + 1}`,
                        favorites: [],
                        proposal: null,
                      },
                    ])
                  }
                  className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-[#B4BCCB] hover:text-[#609BFF]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar persona
                </button>
              )}

              <button
                type="button"
                disabled={localLoading}
                onClick={onStartLocalGame}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#1D63DC] px-4 py-2.5 text-xs font-bold text-[#FFFFFF] transition-colors hover:bg-[#1752B8] disabled:opacity-50"
              >
                {localLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                Empezar en este celular ({activeModeMeta.deckSize} cartas)
              </button>
            </div>
          )}
            </>
          )}
          </>
          )}
        </div>
      </div>
    </div>
  );
}
