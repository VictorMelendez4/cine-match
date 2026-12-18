import { Check, Copy, LogOut, QrCode, X } from "lucide-react";
import { useState } from "react";
import type { RoomPublicState } from "../types";
import { QrCodeSvg } from "./QrCodeSvg";

interface RoomBarProps {
  room: RoomPublicState | null;
  myMemberId: string | null;
  pendingCode: string;
  wsConnected: boolean;
  loading: boolean;
  error: string | null;
  onCreateRoom: (hostName: string) => void;
  onJoinRoom: (code: string, name: string) => void;
  onLeaveRoom: () => void;
  onClosePanel: () => void;
}

export function RoomBar({
  room,
  myMemberId,
  pendingCode,
  wsConnected,
  loading,
  error,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onClosePanel,
}: RoomBarProps) {
  const [hostName, setHostName] = useState("");
  const [joinCode, setJoinCode] = useState(pendingCode);
  const [joinName, setJoinName] = useState("");
  const [showQr, setShowQr] = useState(true);
  const [copied, setCopied] = useState(false);

  const shareUrl = room
    ? `${window.location.origin}${window.location.pathname}?sala=${encodeURIComponent(room.code)}`
    : "";

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored when clipboard API is blocked
    }
  };

  if (!room) {
    return (
      <section
        aria-label="Sala multidispositivo"
        className="animate-panel-reveal border-b border-[#312822] bg-[#1A1512]/70 py-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-[#F5EFE6]">
              Cada quien desde su celular (sin cuentas)
            </h2>
            <p className="text-xs text-[#B9AA99]">
              Crea una sala efímera con código QR para que tus amigos elijan sus gustos en privado.
            </p>
          </div>
          <button
            type="button"
            onClick={onClosePanel}
            aria-label="Cerrar panel de sala"
            className="flex min-h-[28px] min-w-[28px] items-center justify-center rounded-md text-[#9B8C7D] transition-colors hover:text-[#F5EFE6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-8">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onCreateRoom(hostName);
            }}
            className="flex flex-wrap items-center gap-2 border-b border-[#312822] pb-3 lg:border-r lg:border-b-0 lg:pr-8 lg:pb-0"
          >
            <input
              type="text"
              name="room-host-name"
              autoComplete="off"
              value={hostName}
              onChange={(e) => setHostName(e.target.value)}
              placeholder="Tu nombre (anfitrión)"
              aria-label="Tu nombre para crear sala"
              maxLength={40}
              className="min-w-[160px] flex-1 border-b border-[#312822] bg-transparent py-1.5 text-sm text-[#F5EFE6] placeholder:text-[#9B8C7D] focus:border-[#E89B3C] focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading}
              className="min-h-[34px] rounded-md bg-[#E89B3C] px-4 py-1.5 text-xs font-bold text-[#1A1208] transition-[background-color,transform] duration-100 ease-out hover:bg-[#F2AE52] active:scale-[0.97] disabled:opacity-60"
            >
              Crear sala
            </button>
          </form>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!joinCode.trim()) return;
              onJoinRoom(joinCode, joinName);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              name="room-join-code"
              autoComplete="off"
              spellCheck={false}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="Código (ej. A4K9P2)"
              aria-label="Código de sala"
              maxLength={6}
              className="font-code w-44 border-b border-[#312822] bg-transparent py-1.5 text-sm uppercase text-[#F5EFE6] placeholder:text-[#9B8C7D] focus:border-[#E89B3C] focus:outline-none"
            />
            <input
              type="text"
              name="room-join-name"
              autoComplete="off"
              value={joinName}
              onChange={(e) => setJoinName(e.target.value)}
              placeholder="Tu nombre"
              aria-label="Tu nombre para unirte"
              maxLength={40}
              className="min-w-[130px] flex-1 border-b border-[#312822] bg-transparent py-1.5 text-sm text-[#F5EFE6] placeholder:text-[#9B8C7D] focus:border-[#E89B3C] focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || joinCode.trim().length !== 6}
              className="min-h-[34px] rounded-md border border-[#4A3D34] bg-[#26201B] px-4 py-1.5 text-xs font-semibold text-[#F5EFE6] transition-[border-color,transform] duration-100 ease-out hover:border-[#E89B3C] active:scale-[0.97] disabled:opacity-50"
            >
              Unirme
            </button>
          </form>
        </div>

        {error && (
          <p role="alert" className="mt-3 text-xs font-medium text-[#E06352]">
            {error}
          </p>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Sala en vivo activa"
      className="animate-panel-reveal border-b border-[#312822] bg-[#1A1512]/70 py-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[#B9AA99]">Sala</span>
            <span
              translate="no"
              className="font-code rounded bg-[#26201B] px-2 py-0.5 text-sm font-bold tracking-widest text-[#E89B3C]"
            >
              {room.code}
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-[#B9AA99]">
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${wsConnected ? "animate-live-pulse bg-[#E89B3C]" : "bg-[#9B8C7D]"}`}
            />
            {wsConnected ? "En vivo" : "Sincronizando"}
          </span>
          <span className="font-num text-xs text-[#9B8C7D]">
            {room.members.length}/5 integrantes
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md bg-[#26201B] px-3 py-1 text-xs font-semibold text-[#F5EFE6] transition-colors hover:text-[#E89B3C]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#E89B3C]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Enlace copiado" : "Copiar enlace"}
          </button>
          <button
            type="button"
            onClick={() => setShowQr((prev) => !prev)}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md bg-[#26201B] px-3 py-1 text-xs font-semibold text-[#F5EFE6] transition-colors hover:text-[#E89B3C]"
          >
            <QrCode className="h-3.5 w-3.5" />
            {showQr ? "Ocultar QR" : "Mostrar QR"}
          </button>
          <button
            type="button"
            onClick={onLeaveRoom}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-[#9B8C7D] transition-colors hover:text-[#E06352]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Salir
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[#312822]/70 pt-3 text-xs">
        {room.members.map((m) => {
          const isMe = m.id === myMemberId;
          const done = m.favorite_titles.length >= 2;
          return (
            <span
              key={m.id}
              className={`inline-flex items-center gap-1.5 ${
                isMe ? "font-bold text-[#F5EFE6]" : "text-[#B9AA99]"
              }`}
            >
              <span>
                {m.name}
                {isMe ? " (tú)" : ""}
              </span>
              {done ? (
                <Check className="h-3.5 w-3.5 text-[#E89B3C]" />
              ) : (
                <span className="font-num text-[11px] text-[#9B8C7D]">
                  {m.favorite_titles.length}/3
                </span>
              )}
            </span>
          );
        })}
      </div>

      {showQr && shareUrl && (
        <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-[#312822]/70 pt-4">
          <QrCodeSvg value={shareUrl} size={120} />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-semibold text-[#F5EFE6]">
              Escanea o comparte este código para que otros entren desde su teléfono:
            </p>
            <p className="font-code break-all text-xs text-[#E89B3C]">{shareUrl}</p>
            <p className="text-[11px] text-[#9B8C7D]">
              La sala expira automáticamente tras 2 horas de inactividad y no requiere cuentas.
            </p>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 text-xs font-medium text-[#E06352]">
          {error}
        </p>
      )}
    </section>
  );
}
