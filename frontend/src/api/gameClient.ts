import type { TitleItem } from "../types";
import type {
  GameDeckRequest,
  GameDeckResponse,
  GameFinalizeRequest,
  GameFinalizeResponse,
  GameRescueRequest,
  GameRoomCreateRequest,
  GameRoomMeResponse,
  GameRoomPublicState,
  GameRoomSessionResponse,
  GameRoomSettingsRequest,
  SwipeAction,
} from "../types/game";

export class GameHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function sanitizeValidationMessage(raw: string, fallback: string): string {
  const cleaned = raw.replace(/^Value error,\s*/i, "").trim();
  if (!cleaned) return fallback;
  if (/^List should have at most (\d+) items/i.test(cleaned)) {
    const match = cleaned.match(/at most (\d+)/i);
    return match
      ? `Demasiados títulos seleccionados (máximo ${match[1]}).`
      : "Demasiados elementos seleccionados en la solicitud.";
  }
  if (
    /^(Input should be|Field required|Extra inputs are not permitted|String should have|List should have at least|JSON decode error)/i.test(
      cleaned
    )
  ) {
    return fallback;
  }
  return cleaned;
}

async function readError(res: Response, fallback: string): Promise<GameHttpError> {
  const body = await res.json().catch(() => null);
  let msg = fallback;
  if (body && Array.isArray(body.errors) && body.errors.length > 0) {
    const first = body.errors[0] as { message?: unknown } | null;
    if (first && typeof first.message === "string" && first.message.trim().length > 0) {
      msg = sanitizeValidationMessage(first.message, fallback);
    }
  } else if (body && typeof body.detail === "string" && body.detail.trim().length > 0) {
    msg = sanitizeValidationMessage(body.detail, fallback);
  } else if (body && Array.isArray(body.detail) && body.detail.length > 0) {
    const first = body.detail[0] as { msg?: unknown } | null;
    if (first && typeof first.msg === "string" && first.msg.trim().length > 0) {
      msg = sanitizeValidationMessage(first.msg, fallback);
    }
  }
  return new GameHttpError(res.status, msg);
}

export async function fetchLocalGameDeck(payload: GameDeckRequest): Promise<GameDeckResponse> {
  const res = await fetch("/api/game/deck", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await readError(res, "No se pudo armar el mazo.");
  return res.json();
}

export async function fetchLocalRescueDeck(payload: GameRescueRequest): Promise<GameDeckResponse> {
  const res = await fetch("/api/game/rescue", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await readError(res, "No se pudo armar la ronda de rescate.");
  return res.json();
}

export async function finalizeLocalGame(
  payload: GameFinalizeRequest
): Promise<GameFinalizeResponse> {
  const res = await fetch("/api/game/finalize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await readError(res, "No se pudieron calcular las finalistas.");
  return res.json();
}

export async function createGameRoom(
  payload: GameRoomCreateRequest
): Promise<GameRoomSessionResponse> {
  const res = await fetch("/api/game/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await readError(res, "No se pudo crear la sala.");
  return res.json();
}

export async function joinGameRoom(
  code: string,
  name: string,
  favoriteTitleIds: string[]
): Promise<GameRoomSessionResponse> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, favorite_title_ids: favoriteTitleIds }),
  });
  if (!res.ok) throw await readError(res, "No se pudo entrar a la sala.");
  return res.json();
}

export async function fetchGameRoomMe(
  code: string,
  token: string
): Promise<GameRoomMeResponse> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/me`, {
    method: "GET",
    headers: { "X-Room-Token": token },
  });
  if (!res.ok) throw await readError(res, "No se pudo recuperar la sesión de sala.");
  return res.json();
}

export async function updateGameRoomSettings(
  code: string,
  token: string,
  payload: GameRoomSettingsRequest
): Promise<GameRoomPublicState> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Room-Token": token },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await readError(res, "No se pudieron guardar los ajustes.");
  return res.json();
}

export async function updateGameFavorites(
  code: string,
  token: string,
  favoriteTitleIds: string[]
): Promise<GameRoomPublicState> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/favorites`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Room-Token": token },
    body: JSON.stringify({ favorite_title_ids: favoriteTitleIds }),
  });
  if (!res.ok) throw await readError(res, "No se pudieron actualizar tus favoritas.");
  return res.json();
}

export async function submitGameProposal(
  code: string,
  token: string,
  titleId: string
): Promise<GameRoomPublicState> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/propose`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Room-Token": token },
    body: JSON.stringify({ title_id: titleId }),
  });
  if (!res.ok) throw await readError(res, "No se pudo enviar tu propuesta.");
  return res.json();
}

export async function startGameRoom(code: string, token: string): Promise<GameRoomPublicState> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/start`, {
    method: "POST",
    headers: { "X-Room-Token": token },
  });
  if (!res.ok) throw await readError(res, "No se pudo iniciar la partida.");
  return res.json();
}

export async function sendGameSwipe(
  code: string,
  token: string,
  titleId: string,
  action: SwipeAction
): Promise<GameRoomPublicState> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/swipe`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Room-Token": token },
    body: JSON.stringify({ title_id: titleId, action }),
  });
  if (!res.ok) throw await readError(res, "No se pudo registrar tu elección.");
  return res.json();
}

export async function sendMatchAction(
  code: string,
  token: string,
  action: "accept" | "continue",
  titleId?: string
): Promise<GameRoomPublicState> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/match-action`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Room-Token": token },
    body: JSON.stringify({ action, title_id: titleId ?? null }),
  });
  if (!res.ok) throw await readError(res, "No se pudo procesar el match.");
  return res.json();
}

export async function skipRescueToFinal(code: string, token: string): Promise<GameRoomPublicState> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/skip-rescue`, {
    method: "POST",
    headers: { "X-Room-Token": token },
  });
  if (!res.ok) throw await readError(res, "No se pudo avanzar a la final.");
  return res.json();
}

export async function advanceGameRoom(code: string, token: string): Promise<GameRoomPublicState> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/advance`, {
    method: "POST",
    headers: { "X-Room-Token": token },
  });
  if (!res.ok) throw await readError(res, "No se pudo avanzar la fase.");
  return res.json();
}

export async function leaveGameRoom(code: string, token: string): Promise<void> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/leave`, {
    method: "POST",
    headers: { "X-Room-Token": token },
    keepalive: true,
  });
  if (!res.ok && res.status !== 404) {
    throw await readError(res, "No se pudo salir de la sala.");
  }
}

export async function submitGameVeto(
  code: string,
  token: string,
  titleId: string | null
): Promise<GameRoomPublicState> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/veto`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Room-Token": token },
    body: JSON.stringify({ title_id: titleId }),
  });
  if (!res.ok) throw await readError(res, "No se pudo enviar el veto.");
  return res.json();
}

export async function submitFinalVote(
  code: string,
  token: string,
  titleId: string
): Promise<GameRoomPublicState> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/vote`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Room-Token": token },
    body: JSON.stringify({ title_id: titleId }),
  });
  if (!res.ok) throw await readError(res, "No se pudo registrar tu voto secreto.");
  return res.json();
}

export async function spinGameRoulette(code: string, token: string): Promise<GameRoomPublicState> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/roulette`, {
    method: "POST",
    headers: { "X-Room-Token": token },
  });
  if (!res.ok) throw await readError(res, "No se pudo girar la ruleta.");
  return res.json();
}

export async function requestGameWsTicket(
  code: string,
  token: string
): Promise<{ ticket: string; expires_in_seconds: number }> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/ws-ticket`, {
    method: "POST",
    headers: { "X-Room-Token": token },
  });
  if (!res.ok) throw await readError(res, "No se pudo autorizar la conexión en vivo.");
  return res.json();
}

export async function restartGameRoom(code: string, token: string): Promise<GameRoomPublicState> {
  const clean = encodeURIComponent(code.trim().toUpperCase());
  const res = await fetch(`/api/game/rooms/${clean}/restart`, {
    method: "POST",
    headers: { "X-Room-Token": token },
  });
  if (!res.ok) throw await readError(res, "No se pudo reiniciar la sala.");
  return res.json();
}

export type { TitleItem };
