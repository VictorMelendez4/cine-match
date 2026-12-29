import { useEffect, useRef, useState } from "react";
import {
  advanceGameRoom,
  createGameRoom,
  fetchGameRoomMe,
  GameHttpError,
  joinGameRoom,
  leaveGameRoom,
  requestGameWsTicket,
  restartGameRoom,
  sendGameSwipe,
  sendMatchAction,
  skipRescueToFinal,
  spinGameRoulette,
  startGameRoom,
  submitFinalVote,
  submitGameProposal,
  submitGameVeto,
  updateGameFavorites,
  updateGameRoomSettings,
} from "../api/gameClient";
import type { MediaTypeFilter, MoodId, PlatformId, RegionCode } from "../types";
import type { GameMode, GameRoomPublicState, SwipeAction } from "../types/game";

const ROOM_SESSION_KEY = "sala.activeRoom.v1";
const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 15000];

interface StoredRoomSession {
  code: string;
  memberId: string;
  memberToken: string;
}

function readStoredSession(): StoredRoomSession | null {
  try {
    const raw = window.sessionStorage.getItem(ROOM_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredRoomSession>;
    if (
      typeof parsed.code === "string" &&
      typeof parsed.memberId === "string" &&
      typeof parsed.memberToken === "string" &&
      parsed.code.trim() &&
      parsed.memberId.trim() &&
      parsed.memberToken.trim()
    ) {
      return {
        code: parsed.code.trim().toUpperCase(),
        memberId: parsed.memberId,
        memberToken: parsed.memberToken,
      };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function saveStoredSession(session: StoredRoomSession): void {
  try {
    window.sessionStorage.setItem(ROOM_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors
  }
}

function clearStoredSession(): void {
  try {
    window.sessionStorage.removeItem(ROOM_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

function getInitialJoinCode(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get("game") || params.get("room") || "").trim().toUpperCase();
    return /^[A-Z0-9]{4,8}$/.test(code) ? code : "";
  } catch {
    return "";
  }
}

function clearInviteQueryParams(): void {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has("game") || url.searchParams.has("room")) {
      url.searchParams.delete("game");
      url.searchParams.delete("room");
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, "", nextUrl);
    }
  } catch {
    // Ignore history errors
  }
}

function mergeRoomIfNewer(
  prev: GameRoomPublicState | null,
  next: GameRoomPublicState
): GameRoomPublicState {
  if (!prev || prev.code !== next.code) return next;
  if (typeof prev.version === "number" && typeof next.version === "number") {
    if (next.version < prev.version) return prev;
  }
  return next;
}

export function useGameRoom() {
  const [room, setRoom] = useState<GameRoomPublicState | null>(null);
  const [memberId, setMemberId] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [pendingCode, setPendingCode] = useState<string>(() => getInitialJoinCode());
  const [mySwipes, setMySwipes] = useState<Record<string, SwipeAction>>({});
  const [wsConnected, setWsConnected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const tokenRef = useRef<string | null>(token);
  const manualCloseRef = useRef(false);
  const sessionGenRef = useRef(0);

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const applyRoom = (next: GameRoomPublicState, gen: number) => {
    if (gen !== sessionGenRef.current) return;
    setRoom((prev) => mergeRoomIfNewer(prev, next));
  };

  // Restore saved room session on mount ONLY when URL has no ?game= / ?room= invite code
  useEffect(() => {
    if (getInitialJoinCode()) return;
    const saved = readStoredSession();
    if (!saved) return;

    const gen = sessionGenRef.current;
    let cancelled = false;
    void fetchGameRoomMe(saved.code, saved.memberToken)
      .then((me) => {
        if (cancelled || gen !== sessionGenRef.current) return;
        if (me && me.room && me.member_id) {
          setRoom(me.room);
          setMemberId(me.member_id);
          setToken(saved.memberToken);
          setMySwipes(me.swipes ?? {});
        } else {
          clearStoredSession();
        }
      })
      .catch((err) => {
        if (cancelled || gen !== sessionGenRef.current) return;
        if (
          err instanceof GameHttpError &&
          (err.status === 401 || err.status === 403 || err.status === 404)
        ) {
          clearStoredSession();
        } else {
          setError("No se pudo reconectar a la sala. Verifica tu conexión.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const roomCode = room?.code ?? null;
  const activeSessionReady = Boolean(roomCode && memberId && token);
  const wsDisabled =
    typeof import.meta !== "undefined" &&
    import.meta.env?.VITE_DISABLE_WS?.trim().toLowerCase() === "true";

  useEffect(() => {
    if (!roomCode || !activeSessionReady || wsDisabled) {
      setWsConnected(false);
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;
    let keepaliveTimer: number | null = null;
    let reconnectAttempt = 0;
    let hasConnectedOnce = false;
    const code = roomCode;
    const gen = sessionGenRef.current;
    manualCloseRef.current = false;

    const clearSessionLocal = (message?: string) => {
      clearStoredSession();
      manualCloseRef.current = true;
      sessionGenRef.current += 1;
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
      setLoading(false);
      setRoom(null);
      setMemberId(null);
      setToken(null);
      setMySwipes({});
      if (message) setError(message);
    };

    const scheduleReconnect = () => {
      if (cancelled || manualCloseRef.current || gen !== sessionGenRef.current) return;
      const delay = RECONNECT_DELAYS_MS[Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
      reconnectAttempt += 1;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      reconnectTimer = window.setTimeout(() => {
        void connect();
      }, delay);
    };

    const connect = async () => {
      if (cancelled || manualCloseRef.current || gen !== sessionGenRef.current) return;
      const activeToken = tokenRef.current;
      if (!activeToken) return;

      let ticketQuery = "";
      try {
        const ticketRes = await requestGameWsTicket(code, activeToken);
        if (cancelled || manualCloseRef.current || gen !== sessionGenRef.current) return;
        if (ticketRes?.ticket) {
          ticketQuery = `?ticket=${encodeURIComponent(ticketRes.ticket)}`;
        }
      } catch (err) {
        if (cancelled || manualCloseRef.current || gen !== sessionGenRef.current) return;
        if (
          err instanceof GameHttpError &&
          (err.status === 401 || err.status === 403 || err.status === 404)
        ) {
          clearSessionLocal("La sala expiró o fue cerrada");
          return;
        }
        scheduleReconnect();
        return;
      }

      if (cancelled || manualCloseRef.current || gen !== sessionGenRef.current) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${proto}//${window.location.host}/api/game/rooms/${encodeURIComponent(code)}/ws${ticketQuery}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled || gen !== sessionGenRef.current) return;
        setWsConnected(true);
        reconnectAttempt = 0;
        if (keepaliveTimer !== null) window.clearInterval(keepaliveTimer);
        keepaliveTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send("ping");
            } catch {
              // Ignore send errors; onclose will handle reconnect
            }
          }
        }, 45_000);
        const shouldResync = hasConnectedOnce;
        hasConnectedOnce = true;
        const tok = tokenRef.current;
        if (shouldResync && tok) {
          void fetchGameRoomMe(code, tok)
            .then((me) => {
              if (cancelled || gen !== sessionGenRef.current) return;
              if (me && me.room && me.member_id) {
                setRoom((prev) => mergeRoomIfNewer(prev, me.room));
                setMemberId(me.member_id);
                setMySwipes(me.swipes ?? {});
              }
            })
            .catch((err) => {
              if (cancelled || gen !== sessionGenRef.current) return;
              if (
                err instanceof GameHttpError &&
                (err.status === 401 || err.status === 403 || err.status === 404)
              ) {
                clearSessionLocal("La sala expiró o fue cerrada");
              }
            });
        }
      };

      ws.onmessage = (ev) => {
        if (cancelled || gen !== sessionGenRef.current) return;
        try {
          const parsed = JSON.parse(ev.data) as GameRoomPublicState;
          let accepted = false;
          setRoom((prev) => {
            const merged = mergeRoomIfNewer(prev, parsed);
            accepted = merged === parsed;
            return merged;
          });
          if (accepted && parsed.phase === "lobby") {
            setMySwipes({});
          }
        } catch {
          // Ignore malformed message
        }
      };

      ws.onclose = (ev) => {
        if (keepaliveTimer !== null) {
          window.clearInterval(keepaliveTimer);
          keepaliveTimer = null;
        }
        if (cancelled || manualCloseRef.current || gen !== sessionGenRef.current) return;
        setWsConnected(false);
        if (ev.code === 1008) {
          clearSessionLocal("La sala expiró o fue cerrada");
          return;
        }
        scheduleReconnect();
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    const handleOnline = () => {
      if (!cancelled && !manualCloseRef.current && wsRef.current?.readyState !== WebSocket.OPEN) {
        reconnectAttempt = 0;
        if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
        void connect();
      }
    };

    window.addEventListener("online", handleOnline);
    void connect();

    return () => {
      cancelled = true;
      manualCloseRef.current = true;
      window.removeEventListener("online", handleOnline);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (keepaliveTimer !== null) window.clearInterval(keepaliveTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [roomCode, activeSessionReady, wsDisabled]);

  // HTTP polling fallback whenever WebSocket is disabled (serverless) or disconnected
  useEffect(() => {
    if (!roomCode || !activeSessionReady || wsConnected) return undefined;

    let cancelled = false;
    const gen = sessionGenRef.current;
    const poll = () => {
      if (cancelled || gen !== sessionGenRef.current) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const tok = tokenRef.current;
      if (!tok) return;
      void fetchGameRoomMe(roomCode, tok)
        .then((me) => {
          if (cancelled || gen !== sessionGenRef.current || !me?.room) return;
          setRoom((prev) => mergeRoomIfNewer(prev, me.room));
          setMySwipes(me.swipes ?? {});
        })
        .catch(() => {
          // Ignore transient polling errors
        });
    };

    const intervalId = window.setInterval(poll, 2_500);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [roomCode, activeSessionReady, wsConnected]);

  const myMember = room?.members.find((m) => m.id === memberId) ?? null;

  const create = async (params: {
    hostName: string;
    mode: GameMode;
    region: RegionCode;
    selectedPlatforms: PlatformId[];
    mediaTypeFilter: MediaTypeFilter;
    groupMood: MoodId;
    favoriteTitleIds: string[];
    pinnedTitleIds?: string[];
    seedTitleId?: string | null;
    excludedTitleIds: string[];
    maxRuntimeMinutes?: number | null;
  }): Promise<boolean> => {
    const gen = sessionGenRef.current + 1;
    sessionGenRef.current = gen;
    setError(null);
    setLoading(true);
    try {
      const res = await createGameRoom({
        host_name: params.hostName,
        mode: params.mode,
        region: params.region,
        selected_platforms: params.selectedPlatforms,
        media_type_filter: params.mediaTypeFilter,
        group_mood: params.groupMood,
        favorite_title_ids: params.favoriteTitleIds.slice(0, 12),
        pinned_title_ids: params.pinnedTitleIds ?? [],
        seed_title_id: params.seedTitleId ?? null,
        excluded_title_ids: params.excludedTitleIds,
        max_runtime_minutes: params.maxRuntimeMinutes ?? null,
      });
      if (gen !== sessionGenRef.current) return false;
      saveStoredSession({
        code: res.room.code,
        memberId: res.member_id,
        memberToken: res.member_token,
      });
      clearInviteQueryParams();
      setRoom(res.room);
      setMemberId(res.member_id);
      setToken(res.member_token);
      setMySwipes({});
      setPendingCode("");
      return true;
    } catch (err) {
      if (gen === sessionGenRef.current) {
        setError(err instanceof Error ? err.message : "No se pudo crear la sala.");
      }
      return false;
    } finally {
      if (gen === sessionGenRef.current) setLoading(false);
    }
  };

  const join = async (
    code: string,
    name: string,
    favoriteTitleIds: string[]
  ): Promise<boolean> => {
    const gen = sessionGenRef.current + 1;
    sessionGenRef.current = gen;
    setError(null);
    setLoading(true);
    try {
      const res = await joinGameRoom(code, name, favoriteTitleIds.slice(0, 12));
      if (gen !== sessionGenRef.current) return false;
      saveStoredSession({
        code: res.room.code,
        memberId: res.member_id,
        memberToken: res.member_token,
      });
      clearInviteQueryParams();
      setRoom(res.room);
      setMemberId(res.member_id);
      setToken(res.member_token);
      setMySwipes({});
      setPendingCode("");
      return true;
    } catch (err) {
      if (gen === sessionGenRef.current) {
        setError(err instanceof Error ? err.message : "No se pudo entrar a la sala.");
      }
      return false;
    } finally {
      if (gen === sessionGenRef.current) setLoading(false);
    }
  };

  const syncSettings = async (params: {
    mode: GameMode;
    region: RegionCode;
    selectedPlatforms: PlatformId[];
    mediaTypeFilter: MediaTypeFilter;
    groupMood: MoodId;
    maxRuntimeMinutes?: number | null;
  }) => {
    if (!room || !token) return;
    const gen = sessionGenRef.current;
    try {
      const next = await updateGameRoomSettings(room.code, token, {
        mode: params.mode,
        region: params.region,
        selected_platforms: params.selectedPlatforms,
        media_type_filter: params.mediaTypeFilter,
        group_mood: params.groupMood,
        max_runtime_minutes: params.maxRuntimeMinutes ?? null,
      });
      applyRoom(next, gen);
    } catch (err) {
      if (gen === sessionGenRef.current) {
        setError(err instanceof Error ? err.message : "No se pudieron actualizar ajustes.");
      }
    }
  };

  const syncFavorites = async (favoriteTitleIds: string[]) => {
    if (!room || !token) return;
    const gen = sessionGenRef.current;
    try {
      const next = await updateGameFavorites(room.code, token, favoriteTitleIds.slice(0, 12));
      applyRoom(next, gen);
    } catch {
      // Non-blocking
    }
  };

  const propose = async (titleId: string) => {
    if (!room || !token) return;
    const gen = sessionGenRef.current;
    setError(null);
    setLoading(true);
    try {
      const next = await submitGameProposal(room.code, token, titleId);
      applyRoom(next, gen);
    } catch (err) {
      if (gen === sessionGenRef.current) {
        setError(err instanceof Error ? err.message : "No se pudo proponer ese título.");
      }
    } finally {
      if (gen === sessionGenRef.current) setLoading(false);
    }
  };

  const start = async () => {
    if (!room || !token) return;
    const gen = sessionGenRef.current;
    setError(null);
    setLoading(true);
    try {
      const next = await startGameRoom(room.code, token);
      if (gen === sessionGenRef.current) {
        applyRoom(next, gen);
        setMySwipes({});
      }
    } catch (err) {
      if (gen === sessionGenRef.current) {
        setError(err instanceof Error ? err.message : "No se pudo iniciar la partida.");
      }
    } finally {
      if (gen === sessionGenRef.current) setLoading(false);
    }
  };

  const swipe = async (titleId: string, action: SwipeAction) => {
    if (!room || !token) return;
    const gen = sessionGenRef.current;
    const prevAction = mySwipes[titleId];
    setError(null);
    setMySwipes((prev) => ({ ...prev, [titleId]: action }));
    try {
      const next = await sendGameSwipe(room.code, token, titleId, action);
      applyRoom(next, gen);
    } catch (err) {
      if (gen === sessionGenRef.current) {
        setMySwipes((prev) => {
          const copy = { ...prev };
          if (prevAction === undefined) {
            delete copy[titleId];
          } else {
            copy[titleId] = prevAction;
          }
          return copy;
        });
        setError(err instanceof Error ? err.message : "No se pudo registrar tu elección.");
      }
    }
  };

  const matchAction = async (action: "accept" | "continue", titleId?: string) => {
    if (!room || !token) return;
    const gen = sessionGenRef.current;
    setError(null);
    setLoading(true);
    try {
      const next = await sendMatchAction(room.code, token, action, titleId);
      applyRoom(next, gen);
    } catch (err) {
      if (gen === sessionGenRef.current) {
        setError(err instanceof Error ? err.message : "No se pudo continuar.");
      }
    } finally {
      if (gen === sessionGenRef.current) setLoading(false);
    }
  };

  const skipRescue = async () => {
    if (!room || !token) return;
    const gen = sessionGenRef.current;
    setError(null);
    setLoading(true);
    try {
      const next = await skipRescueToFinal(room.code, token);
      applyRoom(next, gen);
    } catch (err) {
      if (gen === sessionGenRef.current) {
        setError(err instanceof Error ? err.message : "No se pudo avanzar a la final.");
      }
    } finally {
      if (gen === sessionGenRef.current) setLoading(false);
    }
  };

  const advancePhase = async () => {
    if (!room || !token) return;
    const gen = sessionGenRef.current;
    setError(null);
    setLoading(true);
    try {
      const next = await advanceGameRoom(room.code, token);
      applyRoom(next, gen);
    } catch (err) {
      if (gen === sessionGenRef.current) {
        setError(err instanceof Error ? err.message : "No se pudo avanzar la fase.");
      }
    } finally {
      if (gen === sessionGenRef.current) setLoading(false);
    }
  };

  const veto = async (titleId: string | null) => {
    if (!room || !token) return;
    const gen = sessionGenRef.current;
    setError(null);
    setLoading(true);
    try {
      const next = await submitGameVeto(room.code, token, titleId);
      applyRoom(next, gen);
    } catch (err) {
      if (gen === sessionGenRef.current) {
        setError(err instanceof Error ? err.message : "No se pudo enviar tu veto.");
      }
    } finally {
      if (gen === sessionGenRef.current) setLoading(false);
    }
  };

  const vote = async (titleId: string) => {
    if (!room || !token) return;
    const gen = sessionGenRef.current;
    setError(null);
    setLoading(true);
    try {
      const next = await submitFinalVote(room.code, token, titleId);
      applyRoom(next, gen);
    } catch (err) {
      if (gen === sessionGenRef.current) {
        setError(err instanceof Error ? err.message : "No se pudo registrar tu voto.");
      }
    } finally {
      if (gen === sessionGenRef.current) setLoading(false);
    }
  };

  const spinRoulette = async () => {
    if (!room || !token) return;
    const gen = sessionGenRef.current;
    setError(null);
    setLoading(true);
    try {
      const next = await spinGameRoulette(room.code, token);
      applyRoom(next, gen);
    } catch (err) {
      if (gen === sessionGenRef.current) {
        setError(err instanceof Error ? err.message : "No se pudo girar la ruleta.");
      }
    } finally {
      if (gen === sessionGenRef.current) setLoading(false);
    }
  };

  const restart = async () => {
    if (!room || !token) return;
    const gen = sessionGenRef.current;
    setError(null);
    setLoading(true);
    try {
      const next = await restartGameRoom(room.code, token);
      if (gen === sessionGenRef.current) {
        applyRoom(next, gen);
        setMySwipes({});
      }
    } catch (err) {
      if (gen === sessionGenRef.current) {
        setError(err instanceof Error ? err.message : "No se pudo reiniciar.");
      }
    } finally {
      if (gen === sessionGenRef.current) setLoading(false);
    }
  };

  const leave = () => {
    const activeCode = room?.code;
    const activeToken = token;
    sessionGenRef.current += 1;
    clearStoredSession();
    manualCloseRef.current = true;
    wsRef.current?.close();
    wsRef.current = null;
    setWsConnected(false);
    setLoading(false);
    setRoom(null);
    setMemberId(null);
    setToken(null);
    setMySwipes({});
    setError(null);
    if (activeCode && activeToken) {
      void leaveGameRoom(activeCode, activeToken).catch(() => {});
    }
  };

  const clearError = () => setError(null);

  return {
    room,
    memberId,
    myMember,
    pendingCode,
    setPendingCode,
    mySwipes,
    wsConnected,
    loading,
    error,
    clearError,
    create,
    join,
    syncSettings,
    syncFavorites,
    propose,
    start,
    swipe,
    matchAction,
    skipRescue,
    advancePhase,
    veto,
    vote,
    spinRoulette,
    restart,
    leave,
  };
}
