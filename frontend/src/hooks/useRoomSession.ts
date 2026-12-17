import { useCallback, useEffect, useRef, useState } from "react";
import {
  createRoom,
  dismissRoomTitle,
  fetchRoom,
  joinRoom,
  leaveRoom,
  recommendRoom,
  spinRoomRoulette,
  updateRoomProfile,
  updateRoomSettings,
  voteRoomTitle,
} from "../api/client";
import type {
  MediaTypeFilter,
  MoodId,
  PlatformId,
  RegionCode,
  RoomMemberPublic,
  RoomPublicState,
  TitleItem,
  VoteValue,
} from "../types";

const ROOM_CODE_QUERY_RE = /^[A-Z2-9]{6}$/;

function readRoomCodeFromUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get("sala") || "").trim().toUpperCase();
    return ROOM_CODE_QUERY_RE.test(raw) ? raw : "";
  } catch {
    return "";
  }
}

export function useRoomSession() {
  const [room, setRoom] = useState<RoomPublicState | null>(null);
  const [memberId, setMemberId] = useState<string | null>(null);
  const [memberToken, setMemberToken] = useState<string | null>(null);
  const [pendingJoinCode, setPendingJoinCode] = useState<string>(() => readRoomCodeFromUrl());
  const [roomPanelOpen, setRoomPanelOpen] = useState<boolean>(() => Boolean(readRoomCodeFromUrl()));
  const [wsConnected, setWsConnected] = useState(false);
  const [roomLoading, setRoomLoading] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [myVotes, setMyVotes] = useState<Record<string, VoteValue>>({});

  const profileTimerRef = useRef<number | null>(null);

  const clearRoomUrlParam = useCallback(() => {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("sala")) {
        url.searchParams.delete("sala");
        window.history.replaceState({}, "", url.toString());
      }
    } catch {
      // Ignore history API issues
    }
  }, []);

  const setRoomUrlParam = useCallback((code: string) => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("sala", code);
      window.history.replaceState({}, "", url.toString());
    } catch {
      // Ignore history API issues
    }
  }, []);

  useEffect(() => {
    if (!room?.code) {
      setWsConnected(false);
      return;
    }

    let closedByUser = false;
    let ws: WebSocket | null = null;
    let pollId: number | null = null;

    const startPolling = () => {
      if (pollId !== null) return;
      pollId = window.setInterval(() => {
        fetchRoom(room.code)
          .then((latest) => {
            if (!closedByUser) setRoom(latest);
          })
          .catch(() => {});
      }, 3000);
    };

    const stopPolling = () => {
      if (pollId !== null) {
        window.clearInterval(pollId);
        pollId = null;
      }
    };

    try {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${proto}//${window.location.host}/api/rooms/${encodeURIComponent(room.code)}/ws`;
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        setWsConnected(true);
        stopPolling();
      };
      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data));
          if (payload?.type === "room_state" && payload.room) {
            setRoom(payload.room as RoomPublicState);
          }
        } catch {
          // Ignore malformed WS frame
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUser) {
          startPolling();
        }
      };
      ws.onerror = () => {
        setWsConnected(false);
        if (!closedByUser) {
          startPolling();
        }
      };
    } catch {
      startPolling();
    }

    return () => {
      closedByUser = true;
      stopPolling();
      if (ws && ws.readyState < WebSocket.CLOSING) {
        ws.close();
      }
    };
  }, [room?.code]);

  const startRoom = async (params: {
    hostName: string;
    region: RegionCode;
    selectedPlatforms: PlatformId[];
    mediaTypeFilter: MediaTypeFilter;
    groupMood: MoodId;
  }) => {
    setRoomError(null);
    setRoomLoading(true);
    try {
      const session = await createRoom({
        host_name: params.hostName.trim() || "Anfitrión",
        region: params.region,
        selected_platforms: params.selectedPlatforms,
        media_type_filter: params.mediaTypeFilter,
        group_mood: params.groupMood,
      });
      setRoom(session.room);
      setMemberId(session.member_id);
      setMemberToken(session.member_token);
      setMyVotes({});
      setPendingJoinCode("");
      setRoomPanelOpen(true);
      setRoomUrlParam(session.room.code);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : "No se pudo crear la sala.");
    } finally {
      setRoomLoading(false);
    }
  };

  const enterRoom = async (code: string, name: string) => {
    setRoomError(null);
    setRoomLoading(true);
    try {
      const session = await joinRoom(code, name.trim() || "Invitado");
      setRoom(session.room);
      setMemberId(session.member_id);
      setMemberToken(session.member_token);
      setMyVotes({});
      setPendingJoinCode("");
      setRoomPanelOpen(true);
      setRoomUrlParam(session.room.code);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : "No se pudo entrar a la sala.");
    } finally {
      setRoomLoading(false);
    }
  };

  const exitRoom = async () => {
    if (profileTimerRef.current !== null) {
      window.clearTimeout(profileTimerRef.current);
      profileTimerRef.current = null;
    }
    const currentCode = room?.code;
    const currentToken = memberToken;
    setRoom(null);
    setMemberId(null);
    setMemberToken(null);
    setMyVotes({});
    setRoomError(null);
    clearRoomUrlParam();
    if (currentCode && currentToken) {
      await leaveRoom(currentCode, currentToken);
    }
  };

  const syncMyProfile = (draft: {
    name: string;
    favorites: TitleItem[];
    avoidedGenres: string[];
    maxRuntimeMinutes: number | null;
    ready: boolean;
  }) => {
    if (!room || !memberToken || !memberId) return;
    const targetCode = room.code;
    const token = memberToken;

    // Optimistic update of my own member row for snappy UI
    setRoom((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        members: prev.members.map((m) =>
          m.id === memberId
            ? {
                ...m,
                name: draft.name,
                favorite_titles: draft.favorites,
                avoided_genres: draft.avoidedGenres,
                max_runtime_minutes: draft.maxRuntimeMinutes,
                ready: draft.ready && draft.favorites.length >= 2,
              }
            : m
        ),
      };
    });

    if (profileTimerRef.current !== null) {
      window.clearTimeout(profileTimerRef.current);
    }
    profileTimerRef.current = window.setTimeout(async () => {
      const cleanName = draft.name.trim();
      if (!cleanName) return;
      try {
        const updated = await updateRoomProfile(targetCode, token, {
          name: cleanName,
          favorite_title_ids: draft.favorites.map((f) => f.id),
          avoided_genres: draft.avoidedGenres,
          max_runtime_minutes: draft.maxRuntimeMinutes,
          ready: draft.ready,
        });
        setRoom(updated);
      } catch (err) {
        setRoomError(err instanceof Error ? err.message : "No se pudo sincronizar tu perfil.");
      }
    }, 250);
  };

  const syncSettings = async (settings: {
    region: RegionCode;
    selectedPlatforms: PlatformId[];
    mediaTypeFilter: MediaTypeFilter;
    groupMood: MoodId;
  }) => {
    if (!room || !memberToken) return;
    setRoomError(null);
    try {
      const updated = await updateRoomSettings(room.code, memberToken, {
        region: settings.region,
        selected_platforms: settings.selectedPlatforms,
        media_type_filter: settings.mediaTypeFilter,
        group_mood: settings.groupMood,
      });
      setRoom(updated);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : "No se pudo actualizar la sala.");
    }
  };

  const triggerRecommend = async (): Promise<boolean> => {
    if (!room || !memberToken) return false;
    setRoomError(null);
    setRoomLoading(true);
    try {
      const updated = await recommendRoom(room.code, memberToken);
      setRoom(updated);
      window.scrollTo?.({ top: 0, behavior: "smooth" });
      return true;
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : "No se pudo calcular el Top 5.");
      return false;
    } finally {
      setRoomLoading(false);
    }
  };

  const dismissTitle = async (titleId: string) => {
    if (!room || !memberToken) return;
    setRoomError(null);
    setRoomLoading(true);
    try {
      const updated = await dismissRoomTitle(room.code, memberToken, titleId);
      setRoom(updated);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : "No se pudo reemplazar el título.");
    } finally {
      setRoomLoading(false);
    }
  };

  const voteTitle = async (titleId: string, direction: "up" | "down") => {
    if (!room || !memberToken) return;
    const current = myVotes[titleId] ?? "none";
    const nextVote: VoteValue = current === direction ? "none" : direction;
    setMyVotes((prev) => ({ ...prev, [titleId]: nextVote }));
    try {
      const updated = await voteRoomTitle(room.code, memberToken, titleId, nextVote);
      setRoom(updated);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : "No se pudo registrar tu voto.");
    }
  };

  const spinRoulette = async () => {
    if (!room || !memberToken) return;
    setRoomError(null);
    try {
      const updated = await spinRoomRoulette(room.code, memberToken);
      setRoom(updated);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : "No se pudo girar la ruleta.");
    }
  };

  const myMember: RoomMemberPublic | null =
    room && memberId ? room.members.find((m) => m.id === memberId) ?? null : null;

  return {
    room,
    memberId,
    myMember,
    myVotes,
    pendingJoinCode,
    roomPanelOpen,
    wsConnected,
    roomLoading,
    roomError,
    setRoomPanelOpen,
    setPendingJoinCode,
    setRoomError,
    startRoom,
    enterRoom,
    exitRoom,
    syncMyProfile,
    syncSettings,
    triggerRecommend,
    dismissTitle,
    voteTitle,
    spinRoulette,
  };
}
