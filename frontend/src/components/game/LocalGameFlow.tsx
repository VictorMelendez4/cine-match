import { ArrowLeft, Loader2, Shield } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  fetchLocalGameDeck,
  fetchLocalRescueDeck,
  finalizeLocalGame,
} from "../../api/gameClient";
import type { MediaTypeFilter, MoodId, PlatformId, RegionCode, TitleItem } from "../../types";
import type { GameMode, GameRevealPayload, SocialInsight, SwipeAction } from "../../types/game";
import { trackEvent } from "../../utils/analytics";
import { FinalStage } from "./FinalStage";
import { MatchOverlay } from "./MatchOverlay";
import { RevealCard } from "./RevealCard";
import { SwipeDeck } from "./SwipeDeck";

function pickRandomItem<T>(items: T[]): T {
  if (items.length <= 1) return items[0];
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return items[arr[0] % items.length];
  }
  return items[Math.floor(Math.random() * items.length)];
}

function getVisibleDeckForPlayer(
  playerIdx: number,
  currentDeck: TitleItem[],
  swipes: Record<string, SwipeAction>[]
): TitleItem[] {
  return currentDeck.filter(
    (card) => !swipes.some((map, i) => i !== playerIdx && map[card.id] === "seen")
  );
}

function findNextSwipeablePlayer(
  fromIdx: number,
  currentDeck: TitleItem[],
  swipes: Record<string, SwipeAction>[]
): number {
  for (let i = fromIdx; i < swipes.length; i += 1) {
    const visible = getVisibleDeckForPlayer(i, currentDeck, swipes);
    if (visible.some((card) => !(card.id in swipes[i]))) {
      return i;
    }
  }
  return -1;
}

export interface LocalPlayerSetup {
  id: string;
  name: string;
  favorites: TitleItem[];
  proposal: TitleItem | null;
}

interface LocalGameFlowProps {
  mode: GameMode;
  region: RegionCode;
  selectedPlatforms: PlatformId[];
  mediaTypeFilter: MediaTypeFilter;
  groupMood: MoodId;
  maxRuntimeMinutes?: number | null;
  players: LocalPlayerSetup[];
  initialDeck: TitleItem[];
  initialDeckReasons?: Record<string, string>;
  excludedIds: string[];
  nightNumber?: number;
  isInWatchlist: (id: string) => boolean;
  onToggleWatchlist: (item: TitleItem) => void;
  onRecordNight: (mode: GameMode, winner: TitleItem, playerNames: string[]) => void;
  onMarkWatched: (id: string) => void;
  onUnmarkWatched?: (id: string) => void;
  onExit: () => void;
}

type LocalStage =
  | "handoff_swipe"
  | "swiping"
  | "match"
  | "handoff_veto"
  | "veto"
  | "handoff_vote"
  | "final_vote"
  | "roulette"
  | "reveal";

export function LocalGameFlow({
  mode,
  region,
  selectedPlatforms,
  mediaTypeFilter,
  groupMood,
  maxRuntimeMinutes = null,
  players,
  initialDeck,
  initialDeckReasons = {},
  excludedIds,
  nightNumber,
  isInWatchlist,
  onToggleWatchlist,
  onRecordNight,
  onMarkWatched,
  onUnmarkWatched,
  onExit,
}: LocalGameFlowProps) {
  const [stage, setStage] = useState<LocalStage>(() =>
    mode === "solo" ? "swiping" : "handoff_swipe"
  );
  const [turnIdx, setTurnIdx] = useState(0);
  const [deck, setDeck] = useState<TitleItem[]>(initialDeck);
  const [allShown, setAllShown] = useState<TitleItem[]>(initialDeck);
  const [deckReasons, setDeckReasons] = useState<Record<string, string>>(initialDeckReasons);
  const [sessionExcludedIds, setSessionExcludedIds] = useState<string[]>(excludedIds);
  const [isRescue, setIsRescue] = useState(false);
  const [rescueUsed, setRescueUsed] = useState(false);

  const [swipesByPlayer, setSwipesByPlayer] = useState<Record<string, SwipeAction>[]>(() =>
    players.map(() => ({}))
  );
  const [superYesUsed, setSuperYesUsed] = useState<boolean[]>(() => players.map(() => false));
  const [matchedTitle, setMatchedTitle] = useState<TitleItem | null>(null);
  const [finalists, setFinalists] = useState<TitleItem[]>([]);
  const [baseInsights, setBaseInsights] = useState<SocialInsight[]>([]);
  const [compatibility, setCompatibility] = useState<{
    pct: number | null;
    agreed: number;
    compared: number;
  }>({ pct: null, agreed: 0, compared: 0 });
  const [vetoes, setVetoes] = useState<(string | null)[]>(() => players.map(() => null));
  const [vetoedTitle, setVetoedTitle] = useState<TitleItem | null>(null);
  const [finalVotes, setFinalVotes] = useState<(string | null)[]>(() => players.map(() => null));
  const [tiedIds, setTiedIds] = useState<string[]>([]);
  const [reveal, setReveal] = useState<GameRevealPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingEvalArgs, setPendingEvalArgs] = useState<{
    nextSwipes: Record<string, SwipeAction>[];
    shownItems: TitleItem[];
    allowRescue: boolean;
  } | null>(null);
  const [undoHistory, setUndoHistory] = useState<
    {
      playerIdx: number;
      titleId: string;
      prevAction: SwipeAction | undefined;
      usedSuper: boolean;
      wasSeen: boolean;
      addedExcluded: boolean;
    }[]
  >([]);

  const startTimeRef = useRef<number>(Date.now());
  const startedTrackedRef = useRef<boolean>(false);

  useEffect(() => {
    if (startedTrackedRef.current) return;
    startedTrackedRef.current = true;
    startTimeRef.current = Date.now();
    trackEvent({ event: "game_started", mode, device_mode: "local" });
  }, [mode]);

  const currentPlayer = players[turnIdx];

  const finishWithWinner = (
    winner: TitleItem,
    wonBy: GameRevealPayload["won_by"],
    votesMap: Record<string, string[]> = {},
    vetoed: TitleItem | null = vetoedTitle,
    insightsOverride?: SocialInsight[]
  ) => {
    const revealedProposals: Record<string, string> = {};
    if (mode !== "solo") {
      for (const p of players) {
        if (p.proposal) revealedProposals[p.proposal.id] = p.name;
      }
    }
    const rawInsights = insightsOverride ?? baseInsights;
    const generalInsights = rawInsights.filter(
      (ins) =>
        ins.kind !== "match" &&
        ins.kind !== "super_yes" &&
        ins.kind !== "vibe" &&
        ins.kind !== "proposal" &&
        ins.kind !== "roulette" &&
        ins.kind !== "veto"
    );

    const rebuilt: SocialInsight[] = [];
    if (mode === "solo") {
      if (wonBy === "roulette") {
        rebuilt.push({
          kind: "roulette",
          headline: "La ruleta decidió por ti",
          detail: "Dejaste la última palabra al azar entre tus favoritas.",
        });
      } else if (swipesByPlayer[0]?.[winner.id] === "super_yes") {
        rebuilt.push({
          kind: "super_yes",
          headline: "¡Tu Súper Sí al instante!",
          detail: `Apostaste directo por '${winner.title}' sin dudarlo.`,
        });
      }
      rebuilt.push(...generalInsights);
      if (winner.genres[0] && rebuilt.length < 3) {
        rebuilt.push({
          kind: "vibe",
          headline: `Tu vibra de hoy: ${winner.genres[0]}`,
          detail: `'${winner.title}' encaja con lo que buscabas esta noche.`,
        });
      }
    } else {
      const winnerProposer = revealedProposals[winner.id];
      if (winnerProposer) {
        rebuilt.push({
          kind: "proposal",
          headline: `¡Era la propuesta secreta de ${winnerProposer}!`,
          detail: `${winnerProposer} metió '${winner.title}' al mazo en secreto y terminó ganando.`,
        });
      }
      if (mode === "couple") {
        const superLovers = players
          .filter((_, idx) => swipesByPlayer[idx]?.[winner.id] === "super_yes")
          .map((p) => p.name);
        if (superLovers.length === 2) {
          rebuilt.push({
            kind: "super_yes",
            headline: "Doble Súper Sí",
            detail: "Ambos usaron su Súper Sí en la misma película. Noche resuelta.",
          });
        } else if (superLovers.length === 1) {
          rebuilt.push({
            kind: "super_yes",
            headline: `El Súper Sí de ${superLovers[0]}`,
            detail: `${superLovers[0]} apostó fuerte por '${winner.title}' y convenció a la pareja.`,
          });
        }
      }
      if (wonBy === "match") {
        rebuilt.push({
          kind: "match",
          headline: "¡Match instantáneo!",
          detail: "Todos dijeron Sí a la misma carta sin necesidad de discutir.",
        });
      } else if (wonBy === "roulette") {
        rebuilt.push({
          kind: "roulette",
          headline: "La ruleta decidió el empate",
          detail: `El azar eligió '${winner.title}' entre las finalistas empatadas.`,
        });
      }
      if (vetoed) {
        rebuilt.push({
          kind: "veto",
          headline: "El veto que cambió todo",
          detail: `'${vetoed.title}' quedó fuera justo antes de la votación final.`,
        });
      }
      rebuilt.push(...generalInsights);
    }

    const finalInsights = rebuilt.slice(0, 3);

    const payload: GameRevealPayload = {
      winner,
      won_by: wonBy,
      final_vote_tallies: votesMap,
      vetoed_title: vetoed,
      revealed_proposals: revealedProposals,
      insights: finalInsights,
      compatibility_pct: compatibility.pct,
      compatibility_agreed: compatibility.agreed,
      compatibility_compared: compatibility.compared,
    };
    const durationSeconds = Math.max(
      1,
      Math.min(3600, Math.round((Date.now() - startTimeRef.current) / 1000))
    );
    trackEvent({
      event: "game_completed",
      mode,
      device_mode: "local",
      won_by: wonBy,
      duration_seconds: durationSeconds,
      compatibility_pct: compatibility.pct,
    });
    setReveal(payload);
    setStage("reveal");
    onRecordNight(
      mode,
      winner,
      players.map((p) => p.name)
    );
  };

  const evaluateAfterAllSwiped = async (
    nextSwipes: Record<string, SwipeAction>[],
    shownItems: TitleItem[],
    allowRescue: boolean
  ) => {
    setLoading(true);
    setError(null);
    setPendingEvalArgs(null);
    try {
      const payloadMembers = players.map((p, i) => ({
        name: p.name,
        favorite_title_ids: p.favorites.slice(0, 12).map((f) => f.id),
        proposal_title_id: p.proposal?.id ?? null,
        swipes: nextSwipes[i],
      }));

      const res = await finalizeLocalGame({
        mode,
        region,
        selected_platforms: selectedPlatforms,
        media_type_filter: mediaTypeFilter,
        group_mood: groupMood,
        members: payloadMembers,
        deck_title_ids: shownItems.map((it) => it.id),
        excluded_title_ids: sessionExcludedIds,
        max_runtime_minutes: maxRuntimeMinutes ?? null,
      });

      setFinalists(res.finalists);
      setBaseInsights(res.insights);
      setCompatibility({
        pct: typeof res.compatibility_pct === "number" ? res.compatibility_pct : null,
        agreed: res.compatibility_agreed ?? 0,
        compared: res.compatibility_compared ?? 0,
      });
      if (res.deck_reasons) {
        setDeckReasons((prev) => ({ ...prev, ...res.deck_reasons }));
      }

      if (res.match_title_ids.length > 0) {
        const matchItem =
          shownItems.find((it) => it.id === res.match_title_ids[0]) ?? res.finalists[0];
        if (matchItem) {
          setMatchedTitle(matchItem);
          setStage("match");
          return;
        }
      }

      // Couple (0 matches) / Solo (0 likes) adaptive 6-card rescue
      const hasSoloLike =
        mode === "solo" &&
        Object.values(nextSwipes[0] ?? {}).some((act) => act === "yes" || act === "super_yes");
      if (
        (mode === "couple" || (mode === "solo" && !hasSoloLike)) &&
        allowRescue &&
        !rescueUsed
      ) {
        const rescueRes = await fetchLocalRescueDeck({
          mode,
          region,
          selected_platforms: selectedPlatforms,
          media_type_filter: mediaTypeFilter,
          group_mood: groupMood,
          members: payloadMembers,
          shown_title_ids: shownItems.map((it) => it.id),
          excluded_title_ids: sessionExcludedIds,
          max_runtime_minutes: maxRuntimeMinutes ?? null,
        });
        setRescueUsed(true);
        if (rescueRes.deck_reasons) {
          setDeckReasons((prev) => ({ ...prev, ...rescueRes.deck_reasons }));
        }
        if (rescueRes.deck.length > 0) {
          setDeck(rescueRes.deck);
          setAllShown((prev) => [...prev, ...rescueRes.deck]);
          setIsRescue(true);
          setUndoHistory([]);
          const nextIdx = findNextSwipeablePlayer(0, rescueRes.deck, nextSwipes);
          if (nextIdx !== -1) {
            setTurnIdx(nextIdx);
            setStage(mode === "solo" ? "swiping" : "handoff_swipe");
            return;
          }
        }
      }

      // Advance to Veto (Friends), Final Vote (direct in Solo), or Handoff
      if (res.finalists.length === 0) {
        setError("No quedan títulos disponibles para la final con estos filtros.");
        setPendingEvalArgs({ nextSwipes, shownItems, allowRescue });
        return;
      }
      setTurnIdx(0);
      if (mode === "solo") {
        setStage("final_vote");
      } else if (mode === "friends" && res.finalists.length >= 3) {
        setStage("handoff_veto");
      } else {
        setStage("handoff_vote");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron evaluar las cartas.");
      setPendingEvalArgs({ nextSwipes, shownItems, allowRescue });
    } finally {
      setLoading(false);
    }
  };

  const handleLocalUndo = () => {
    const last = undoHistory[undoHistory.length - 1];
    if (!last || last.playerIdx !== turnIdx) return;
    setUndoHistory((prev) => prev.slice(0, -1));
    setSwipesByPlayer((prev) =>
      prev.map((map, idx) => {
        if (idx !== last.playerIdx) return map;
        const copy = { ...map };
        if (last.prevAction === undefined) {
          delete copy[last.titleId];
        } else {
          copy[last.titleId] = last.prevAction;
        }
        return copy;
      })
    );
    if (last.usedSuper) {
      setSuperYesUsed((prev) => prev.map((v, idx) => (idx === last.playerIdx ? false : v)));
    }
    if (last.addedExcluded) {
      setSessionExcludedIds((prev) => prev.filter((id) => id !== last.titleId));
    }
    if (last.wasSeen) {
      onUnmarkWatched?.(last.titleId);
    }
    setPendingEvalArgs(null);
  };

  const handleLocalSwipe = (titleId: string, action: SwipeAction) => {
    const prevAction = swipesByPlayer[turnIdx]?.[titleId];
    const addedExcluded = action === "seen" && !sessionExcludedIds.includes(titleId);
    setUndoHistory((prev) => [
      ...prev.slice(-10),
      {
        playerIdx: turnIdx,
        titleId,
        prevAction,
        usedSuper: action === "super_yes" && !superYesUsed[turnIdx],
        wasSeen: action === "seen",
        addedExcluded,
      },
    ]);
    if (action === "seen") {
      onMarkWatched(titleId);
      setSessionExcludedIds((prev) =>
        prev.includes(titleId) ? prev : [...prev, titleId].slice(-100)
      );
    }
    const nextSwipes = swipesByPlayer.map((map, idx) =>
      idx === turnIdx ? { ...map, [titleId]: action } : map
    );
    setSwipesByPlayer(nextSwipes);

    if (action === "super_yes") {
      setSuperYesUsed((prev) => prev.map((v, idx) => (idx === turnIdx ? true : v)));
      if (mode === "solo") {
        void evaluateAfterAllSwiped(nextSwipes, allShown, false);
        return;
      }
    }

    const visibleForCurrent = getVisibleDeckForPlayer(turnIdx, deck, nextSwipes);
    const doneWithDeck = visibleForCurrent.every((card) => card.id in nextSwipes[turnIdx]);
    if (!doneWithDeck) return;

    const nextIdx = findNextSwipeablePlayer(turnIdx + 1, deck, nextSwipes);
    if (nextIdx !== -1) {
      setTurnIdx(nextIdx);
      setStage("handoff_swipe");
    } else {
      void evaluateAfterAllSwiped(nextSwipes, allShown, !isRescue);
    }
  };

  const handleLocalVeto = (titleId: string | null) => {
    const nextVetoes = vetoes.map((v, idx) => (idx === turnIdx ? titleId : v));
    setVetoes(nextVetoes);
    if (turnIdx + 1 < players.length) {
      setTurnIdx(turnIdx + 1);
      setStage("handoff_veto");
      return;
    }
    // Resolve vetoes: remove the single most-vetoed finalist (fair random tie-break)
    const counts = new Map<string, number>();
    for (const target of nextVetoes) {
      if (target) counts.set(target, (counts.get(target) ?? 0) + 1);
    }
    if (counts.size > 0 && finalists.length >= 3) {
      let topCount = 0;
      for (const c of counts.values()) {
        if (c > topCount) topCount = c;
      }
      const topTied = Array.from(counts.entries())
        .filter(([, c]) => c === topCount)
        .map(([tid]) => tid);
      const topId = pickRandomItem(topTied);
      const removed = finalists.find((f) => f.id === topId) ?? null;
      setVetoedTitle(removed);
      setFinalists((prev) => prev.filter((f) => f.id !== topId));
    }
    setTurnIdx(0);
    setStage("handoff_vote");
  };

  const handleLocalVote = (titleId: string) => {
    const nextVotes = finalVotes.map((v, idx) => (idx === turnIdx ? titleId : v));
    setFinalVotes(nextVotes);
    if (turnIdx + 1 < players.length) {
      setTurnIdx(turnIdx + 1);
      setStage("handoff_vote");
      return;
    }

    const tallies: Record<string, string[]> = {};
    for (let i = 0; i < players.length; i += 1) {
      const choice = nextVotes[i];
      if (choice) {
        tallies[choice] = [...(tallies[choice] ?? []), players[i].name];
      }
    }
    let maxVotes = 0;
    for (const voters of Object.values(tallies)) {
      if (voters.length > maxVotes) maxVotes = voters.length;
    }
    const tied = Object.entries(tallies)
      .filter(([, voters]) => voters.length === maxVotes)
      .map(([tid]) => tid);

    if (tied.length === 1) {
      const winner = finalists.find((f) => f.id === tied[0]) ?? finalists[0];
      finishWithWinner(winner, "vote", tallies);
    } else {
      setTiedIds(tied);
      setStage("roulette");
    }
  };

  const handleLocalRoulette = () => {
    const pool = tiedIds.length > 0 ? tiedIds : finalists.map((f) => f.id);
    const chosenId = pickRandomItem(pool);
    const winner = finalists.find((f) => f.id === chosenId) ?? finalists[0];
    const tallies: Record<string, string[]> = {};
    for (let i = 0; i < players.length; i += 1) {
      const choice = finalVotes[i];
      if (choice) tallies[choice] = [...(tallies[choice] ?? []), players[i].name];
    }
    finishWithWinner(winner, "roulette", tallies);
  };

  const handlePlayAgainSameGroup = async () => {
    setLoading(true);
    setError(null);
    const seenFromSwipes = swipesByPlayer.flatMap((map) =>
      Object.entries(map)
        .filter(([, act]) => act === "seen")
        .map(([tid]) => tid)
    );
    const nextExcluded = Array.from(
      new Set([
        ...sessionExcludedIds,
        ...excludedIds,
        ...seenFromSwipes,
        ...allShown.map((it) => it.id),
        ...(reveal?.winner ? [reveal.winner.id] : []),
      ])
    ).slice(-100);
    setSessionExcludedIds(nextExcluded);

    try {
      const res = await fetchLocalGameDeck({
        mode,
        region,
        selected_platforms: selectedPlatforms,
        media_type_filter: mediaTypeFilter,
        group_mood: groupMood,
        member_favorite_ids: players.map((p) => p.favorites.slice(0, 3).map((f) => f.id)),
        proposal_title_ids:
          mode === "solo"
            ? []
            : players
                .map((p) => p.proposal?.id)
                .filter((id): id is string => Boolean(id)),
        excluded_title_ids: nextExcluded,
        max_runtime_minutes: maxRuntimeMinutes ?? null,
      });
      if (res.deck.length === 0) {
        setError("No quedan más títulos disponibles con estos filtros. Ajusta plataformas.");
        return;
      }
      setDeck(res.deck);
      setAllShown(res.deck);
      setDeckReasons(res.deck_reasons ?? {});
      setIsRescue(false);
      setRescueUsed(false);
      setSwipesByPlayer(players.map(() => ({})));
      setSuperYesUsed(players.map(() => false));
      setMatchedTitle(null);
      setFinalists([]);
      setBaseInsights([]);
      setCompatibility({ pct: null, agreed: 0, compared: 0 });
      setVetoes(players.map(() => null));
      setVetoedTitle(null);
      setFinalVotes(players.map(() => null));
      setTiedIds([]);
      setReveal(null);
      setPendingEvalArgs(null);
      setUndoHistory([]);
      setTurnIdx(0);
      startTimeRef.current = Date.now();
      trackEvent({ event: "game_started", mode, device_mode: "local" });
      setStage(mode === "solo" ? "swiping" : "handoff_swipe");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo armar una nueva ronda.");
    } finally {
      setLoading(false);
    }
  };

  const activeTurnDeck = getVisibleDeckForPlayer(turnIdx, deck, swipesByPlayer);

  return (
    <div className="space-y-6 pt-4">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-[#B4BCCB] hover:bg-[#0E1015] hover:text-[#FFFFFF]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Salir de la partida
        </button>
        <span className="text-xs text-[#8E98AE]">
          {mode === "solo" ? "Modo Solo · Para ti" : "Un solo celular · Turnos privados"}
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#EF4444]/15 px-4 py-3 text-xs text-[#FFFFFF]"
        >
          <span>{error}</span>
          {pendingEvalArgs && (
            <button
              type="button"
              onClick={() =>
                void evaluateAfterAllSwiped(
                  pendingEvalArgs.nextSwipes,
                  pendingEvalArgs.shownItems,
                  pendingEvalArgs.allowRescue
                )
              }
              className="shrink-0 rounded-md bg-[#1D63DC] px-3 py-1.5 text-xs font-semibold text-[#FFFFFF] hover:bg-[#1752B8]"
            >
              Reintentar
            </button>
          )}
        </div>
      )}

      {loading && (
        <div className="py-16 text-center">
          <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#609BFF]" />
          <p className="mt-3 text-sm text-[#B4BCCB]">
            {mode === "solo" ? "Preparando tu selección…" : "Cruzando gustos del grupo…"}
          </p>
        </div>
      )}

      {!loading &&
        (stage === "handoff_swipe" || stage === "handoff_veto" || stage === "handoff_vote") && (
          <section className="mx-auto max-w-md space-y-5 rounded-xl border border-[#222631] bg-[#0E1015] p-8 text-center">
            <Shield className="mx-auto h-8 w-8 text-[#609BFF]" />
            <div className="space-y-1.5">
              <p className="text-xs font-semibold tracking-wide text-[#609BFF] uppercase">
                Pantalla privada
              </p>
              <h2 className="font-editorial text-3xl font-semibold text-[#FFFFFF]">
                Pásale el celular a {currentPlayer.name}
              </h2>
              <p className="text-xs text-[#8E98AE]">
                {stage === "handoff_swipe"
                  ? isRescue
                    ? "Ronda de rescate adaptativa: cartas nuevas para ambos."
                    : `Desliza ${activeTurnDeck.length} ${activeTurnDeck.length === 1 ? "carta" : "cartas"} en secreto.`
                  : stage === "handoff_veto"
                    ? "Elige tu veto secreto antes de la votación final."
                    : "Vota en secreto por la ganadora de hoy."}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setStage(
                  stage === "handoff_swipe"
                    ? "swiping"
                    : stage === "handoff_veto"
                      ? "veto"
                      : "final_vote"
                )
              }
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-[#1D63DC] px-5 py-2.5 text-sm font-semibold text-[#FFFFFF] hover:bg-[#1752B8]"
            >
              Soy {currentPlayer.name}
            </button>
          </section>
        )}

      {!loading && stage === "swiping" && !pendingEvalArgs && (
        <SwipeDeck
          mode={mode}
          deck={activeTurnDeck}
          deckReasons={deckReasons}
          mySwipes={swipesByPlayer[turnIdx]}
          usedSuperYes={superYesUsed[turnIdx]}
          isRescue={isRescue}
          playerLabel={mode === "solo" ? undefined : currentPlayer.name}
          canUndo={
            undoHistory.length > 0 && undoHistory[undoHistory.length - 1].playerIdx === turnIdx
          }
          onUndo={handleLocalUndo}
          onSwipe={handleLocalSwipe}
          onSkipRescue={
            isRescue
              ? () => {
                  void evaluateAfterAllSwiped(swipesByPlayer, allShown, false);
                }
              : undefined
          }
        />
      )}

      {!loading && stage === "match" && matchedTitle && (() => {
        const hasUnswipedSoloCards =
          mode === "solo" &&
          getVisibleDeckForPlayer(0, deck, swipesByPlayer).some(
            (card) => !(card.id in (swipesByPlayer[0] ?? {}))
          );
        return (
          <MatchOverlay
            matchedTitle={matchedTitle}
            isSolo={mode === "solo"}
            hideContinue={mode === "solo" && !hasUnswipedSoloCards && finalists.length < 2}
            continueLabel={
              hasUnswipedSoloCards
                ? "Seguir viendo cartas"
                : finalists.length > 0
                  ? `Seguir a la Final de ${finalists.length}`
                  : undefined
            }
            onAccept={() => finishWithWinner(matchedTitle, "match")}
            onContinue={() => {
              setTurnIdx(0);
              if (hasUnswipedSoloCards) {
                setStage("swiping");
                return;
              }
              setStage(
                mode === "solo"
                  ? "final_vote"
                  : mode === "friends" && finalists.length >= 3
                    ? "handoff_veto"
                    : "handoff_vote"
              );
            }}
          />
        );
      })()}

      {!loading && (stage === "veto" || stage === "final_vote" || stage === "roulette") && (
        <FinalStage
          phase={stage}
          finalists={finalists}
          tiedIds={tiedIds}
          isSolo={mode === "solo"}
          playerLabel={stage === "roulette" || mode === "solo" ? undefined : currentPlayer.name}
          onVeto={handleLocalVeto}
          onVote={handleLocalVote}
          onSpinRoulette={handleLocalRoulette}
          onTriggerRoulette={
            mode === "solo"
              ? () => {
                  setTiedIds(finalists.map((f) => f.id));
                  setStage("roulette");
                }
              : undefined
          }
        />
      )}

      {!loading && stage === "reveal" && reveal && (
        <RevealCard
          reveal={reveal}
          mode={mode}
          nightNumber={nightNumber}
          playerNames={players.map((p) => p.name)}
          finalists={finalists}
          deckReasons={deckReasons}
          savedToWatchlist={isInWatchlist(reveal.winner.id)}
          isInWatchlist={isInWatchlist}
          onToggleWatchlist={onToggleWatchlist}
          onPlayAgain={() => void handlePlayAgainSameGroup()}
          onExit={onExit}
        />
      )}
    </div>
  );
}
