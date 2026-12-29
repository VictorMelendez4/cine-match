"""FastAPI router for Tanda's interactive game flow (1-phone local & multi-device rooms)."""

from __future__ import annotations

import asyncio
import hmac
from contextlib import suppress
from typing import Annotated, Any

from fastapi import APIRouter, Header, HTTPException, Query, WebSocket, WebSocketDisconnect

from app.config import settings
from app.models.game_schemas import (
    FAMILY_EXCLUDED_GENRES,
    GameDeckRequest,
    GameDeckResponse,
    GameFavoritesUpdateRequest,
    GameFinalizeRequest,
    GameFinalizeResponse,
    GameFinalVoteRequest,
    GameMatchActionRequest,
    GameProposalRequest,
    GameRescueRequest,
    GameRoomCreateRequest,
    GameRoomJoinRequest,
    GameRoomMeResponse,
    GameRoomPublicState,
    GameRoomSessionResponse,
    GameRoomSettingsRequest,
    GameSwipeRequest,
    GameVetoRequest,
    GameWsTicketResponse,
    HomeFeedRequest,
    HomeFeedResponse,
    SoloPickRequest,
    SoloPickResponse,
    TelemetryEventRequest,
)
from app.models.schemas import ROOM_CODE_RE, MediaTypeFilter, PlatformId, RegionCode, TitleItem
from app.services.embeddings import EmbeddingEngine
from app.services.game_engine import (
    build_rescue_deck,
    build_shared_deck,
    finalize_game_result,
)
from app.services.game_rooms import GameRoomStore
from app.services.home_feed import build_home_feed, pick_solo_title
from app.services.telemetry import TelemetryStore
from app.services.tmdb_client import TMDBCatalogClient


def create_game_router(
    *,
    catalog_client: TMDBCatalogClient,
    embedding_engine: EmbeddingEngine,
    game_store: GameRoomStore,
    telemetry_store: TelemetryStore | None = None,
) -> APIRouter:
    """Create the /api/game router sharing the app's singletons."""
    router = APIRouter(prefix="/api/game", tags=["game"])

    async def _get_game_candidates(
        *,
        selected_platforms: list[PlatformId],
        media_type: MediaTypeFilter,
        region: RegionCode,
        excluded_ids: set[str],
        avoided_genres: set[str],
        favorite_genres: set[str] | None = None,
        seed_title_ids: list[str] | None = None,
        max_runtime_minutes: int | None = None,
    ) -> tuple[list[TitleItem], str]:
        if max_runtime_minutes is None:
            return await catalog_client.get_candidate_pool(
                selected_platforms=selected_platforms,
                media_type=media_type,
                region=region,
                seed_title_ids=seed_title_ids,
                excluded_ids=excluded_ids,
                avoided_genres=avoided_genres,
                effective_max_runtime=None,
                favorite_genres=favorite_genres,
            )

        runtime_pool, cat_mode = await catalog_client.get_candidate_pool(
            selected_platforms=selected_platforms,
            media_type=media_type,
            region=region,
            seed_title_ids=seed_title_ids,
            excluded_ids=excluded_ids,
            avoided_genres=avoided_genres,
            effective_max_runtime=max_runtime_minutes,
            favorite_genres=favorite_genres,
        )
        if len(runtime_pool) >= 40:
            return runtime_pool, cat_mode

        full_pool, full_mode = await catalog_client.get_candidate_pool(
            selected_platforms=selected_platforms,
            media_type=media_type,
            region=region,
            seed_title_ids=seed_title_ids,
            excluded_ids=excluded_ids,
            avoided_genres=avoided_genres,
            effective_max_runtime=None,
            favorite_genres=favorite_genres,
        )
        merged = {item.id: item for item in [*runtime_pool, *full_pool]}
        merged_mode = "tmdb" if (cat_mode == "tmdb" or full_mode == "tmdb") else "demo"
        return list(merged.values()), merged_mode

    # --- Cinematic Home Feed & Solo Pick Endpoints ---

    @router.post("/home", response_model=HomeFeedResponse)
    async def get_home_feed(payload: HomeFeedRequest) -> HomeFeedResponse:
        """Return Hero featured title + curated/personalized poster rows."""
        resolved_favs = await catalog_client.get_titles_by_ids(
            payload.favorite_title_ids,
            region=payload.region,
        )
        fav_items = [resolved_favs[tid] for tid in payload.favorite_title_ids if tid in resolved_favs]
        return await build_home_feed(
            region=payload.region,
            selected_platforms=payload.selected_platforms,
            favorite_items=fav_items,
            excluded_ids=set(payload.excluded_title_ids),
            mood=payload.mood,
            media_type_filter=payload.media_type_filter,
            engine=embedding_engine,
            catalog_client=catalog_client,
        )

    @router.post("/solo-pick", response_model=SoloPickResponse)
    async def get_solo_pick(payload: SoloPickRequest) -> SoloPickResponse:
        """Pick 1 instant recommendation for a solo viewer ('Elige por mí')."""
        resolved_favs = await catalog_client.get_titles_by_ids(
            payload.favorite_title_ids,
            region=payload.region,
        )
        fav_items = [resolved_favs[tid] for tid in payload.favorite_title_ids if tid in resolved_favs]
        return await pick_solo_title(
            region=payload.region,
            selected_platforms=payload.selected_platforms,
            favorite_items=fav_items,
            excluded_ids=set(payload.excluded_title_ids),
            mood=payload.mood,
            media_type_filter=payload.media_type_filter,
            engine=embedding_engine,
            catalog_client=catalog_client,
        )

    # --- 1-Phone Pass-and-Play Endpoints ---

    @router.post("/deck", response_model=GameDeckResponse)
    async def generate_local_deck(payload: GameDeckRequest) -> GameDeckResponse:
        """Build a personalized shared deck for 1-phone pass-and-play."""
        all_needed_ids = list(
            dict.fromkeys(
                [
                    *[tid for grp in payload.member_favorite_ids for tid in grp],
                    *payload.proposal_title_ids,
                    *payload.pinned_title_ids,
                    *([payload.seed_title_id] if payload.seed_title_id else []),
                ]
            )
        )
        resolved = await catalog_client.get_titles_by_ids(all_needed_ids, region=payload.region)
        member_favs = [
            [resolved[tid] for tid in grp if tid in resolved]
            for grp in payload.member_favorite_ids
        ]
        if payload.seed_title_id and payload.seed_title_id in resolved:
            member_favs.append([resolved[payload.seed_title_id]])
        proposals = [resolved[tid] for tid in payload.proposal_title_ids if tid in resolved]
        pinned_items = [resolved[tid] for tid in payload.pinned_title_ids if tid in resolved]
        fav_genres = {g for grp in member_favs for item in grp for g in item.genres}
        seed_ids = [item.id for grp in member_favs for item in grp]
        avoided = set(FAMILY_EXCLUDED_GENRES) if payload.mode == "family" else set()

        candidates, cat_mode = await _get_game_candidates(
            selected_platforms=payload.selected_platforms,
            media_type=payload.media_type_filter,
            region=payload.region,
            excluded_ids=set(payload.excluded_title_ids),
            avoided_genres=avoided,
            favorite_genres=fav_genres,
            seed_title_ids=seed_ids,
            max_runtime_minutes=payload.max_runtime_minutes,
        )
        deck_res = await asyncio.to_thread(
            build_shared_deck,
            mode=payload.mode,
            region=payload.region,
            selected_platforms=payload.selected_platforms,
            media_type_filter=payload.media_type_filter,
            group_mood=payload.group_mood,
            candidates=candidates,
            member_favorites=member_favs,
            proposals=proposals,
            excluded_ids=set(payload.excluded_title_ids),
            engine=embedding_engine,
            max_runtime_minutes=payload.max_runtime_minutes,
            pinned_titles=pinned_items,
        )
        return GameDeckResponse(
            deck=deck_res.deck,
            mode=payload.mode,
            catalog_mode="demo" if cat_mode == "demo" else "tmdb",
            deck_reasons=deck_res.deck_reasons,
        )

    @router.post("/rescue", response_model=GameDeckResponse)
    async def generate_local_rescue_deck(payload: GameRescueRequest) -> GameDeckResponse:
        """Build an adaptive 6-card rescue deck in Couple mode when 0 matches occurred."""
        all_ids = list(
            dict.fromkeys(
                [
                    *payload.shown_title_ids,
                    *[tid for m in payload.members for tid in m.favorite_title_ids],
                    *[tid for m in payload.members for tid in m.swipes],
                ]
            )
        )
        resolved = await catalog_client.get_titles_by_ids(all_ids, region=payload.region)
        member_favs = [
            [resolved[tid] for tid in m.favorite_title_ids if tid in resolved]
            for m in payload.members
        ]
        liked_genres = {
            g
            for m in payload.members
            for tid, act in m.swipes.items()
            if act in ("yes", "super_yes") and tid in resolved
            for g in resolved[tid].genres
        }
        excluded = set(payload.excluded_title_ids) | set(payload.shown_title_ids)
        for m in payload.members:
            excluded.update(m.favorite_title_ids)
            excluded.update(m.swipes.keys())
        avoided = set(FAMILY_EXCLUDED_GENRES) if payload.mode == "family" else set()

        candidates, cat_mode = await _get_game_candidates(
            selected_platforms=payload.selected_platforms,
            media_type=payload.media_type_filter,
            region=payload.region,
            excluded_ids=excluded,
            avoided_genres=avoided,
            favorite_genres=liked_genres,
            max_runtime_minutes=payload.max_runtime_minutes,
        )
        rescue_res = await asyncio.to_thread(
            build_rescue_deck,
            mode=payload.mode,
            region=payload.region,
            selected_platforms=payload.selected_platforms,
            media_type_filter=payload.media_type_filter,
            group_mood=payload.group_mood,
            candidates=candidates,
            resolved_deck_items=resolved,
            member_favorites=member_favs,
            swipes_by_member=[m.swipes for m in payload.members],
            excluded_ids=excluded,
            engine=embedding_engine,
            max_runtime_minutes=payload.max_runtime_minutes,
        )
        return GameDeckResponse(
            deck=rescue_res.deck,
            mode=payload.mode,
            catalog_mode="demo" if cat_mode == "demo" else "tmdb",
            deck_reasons=rescue_res.deck_reasons,
        )

    @router.post("/finalize", response_model=GameFinalizeResponse)
    async def finalize_local_game(payload: GameFinalizeRequest) -> GameFinalizeResponse:
        """Select Final of 3 with fairness + compute social insights for 1-phone mode."""
        all_ids = list(
            dict.fromkeys(
                [
                    *payload.deck_title_ids,
                    *[tid for m in payload.members for tid in m.favorite_title_ids],
                ]
            )
        )
        resolved = await catalog_client.get_titles_by_ids(
            all_ids,
            region=payload.region,
        )
        deck = [resolved[tid] for tid in payload.deck_title_ids if tid in resolved]
        swipes_list = [m.swipes for m in payload.members]
        fav_genres = {
            g
            for m in payload.members
            for tid in m.favorite_title_ids
            if tid in resolved
            for g in resolved[tid].genres
        }
        excluded = set(payload.excluded_title_ids)
        for swipes in swipes_list:
            for tid, act in swipes.items():
                if act == "seen":
                    excluded.add(tid)

        fav_ids = {tid for m in payload.members for tid in m.favorite_title_ids}
        avoided = set(FAMILY_EXCLUDED_GENRES) if payload.mode == "family" else set()
        fallback_pool, _ = await _get_game_candidates(
            selected_platforms=payload.selected_platforms,
            media_type=payload.media_type_filter,
            region=payload.region,
            excluded_ids=excluded | set(payload.deck_title_ids) | fav_ids,
            avoided_genres=avoided,
            favorite_genres=fav_genres,
            max_runtime_minutes=payload.max_runtime_minutes,
        )
        revealed_proposals = {
            m.proposal_title_id: m.name
            for m in payload.members
            if m.proposal_title_id is not None
        }
        return finalize_game_result(
            mode=payload.mode,
            group_mood=payload.group_mood,
            member_names=[m.name for m in payload.members],
            swipes_by_member=swipes_list,
            deck=deck,
            fallback_candidates=fallback_pool,
            revealed_proposals=revealed_proposals,
            excluded_ids=excluded,
            max_runtime_minutes=payload.max_runtime_minutes,
            fav_genres=fav_genres,
            region=payload.region,
            selected_platforms=payload.selected_platforms,
            media_type_filter=payload.media_type_filter,
            avoided_genres=avoided,
        )

    # --- Multi-Device Ephemeral Game Room Endpoints ---

    @router.post("/rooms", response_model=GameRoomSessionResponse)
    async def create_game_room(payload: GameRoomCreateRequest) -> GameRoomSessionResponse:
        ids_to_resolve = list(
            dict.fromkeys(
                [
                    *payload.favorite_title_ids,
                    *payload.pinned_title_ids,
                    *([payload.seed_title_id] if payload.seed_title_id else []),
                ]
            )
        )
        resolved = await catalog_client.get_titles_by_ids(
            ids_to_resolve,
            region=payload.region,
        )
        fav_titles = [
            resolved[tid] for tid in payload.favorite_title_ids if tid in resolved
        ][:12]
        seed_item = resolved.get(payload.seed_title_id) if payload.seed_title_id else None
        pinned_items = [resolved[tid] for tid in payload.pinned_title_ids if tid in resolved][:12]
        return await game_store.create_room(
            host_name=payload.host_name,
            mode=payload.mode,
            region=payload.region,
            selected_platforms=payload.selected_platforms,
            media_type_filter=payload.media_type_filter,
            group_mood=payload.group_mood,
            favorite_titles=fav_titles,
            excluded_title_ids=payload.excluded_title_ids,
            max_runtime_minutes=payload.max_runtime_minutes,
            seed_title=seed_item,
            pinned_titles=pinned_items,
        )

    @router.get("/rooms/{code}", response_model=GameRoomPublicState)
    async def get_game_room(code: str) -> GameRoomPublicState:
        return await game_store.get_room_public(code)

    @router.get("/rooms/{code}/me", response_model=GameRoomMeResponse)
    async def get_game_room_me(
        code: str,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameRoomMeResponse:
        return await game_store.get_member_me(code, x_room_token)

    @router.post("/rooms/{code}/join", response_model=GameRoomSessionResponse)
    async def join_game_room(code: str, payload: GameRoomJoinRequest) -> GameRoomSessionResponse:
        pub = await game_store.get_room_public(code)
        resolved = await catalog_client.get_titles_by_ids(
            payload.favorite_title_ids,
            region=pub.region,
        )
        fav_titles = [resolved[tid] for tid in payload.favorite_title_ids if tid in resolved]
        async with game_store.room_op_lock(code):
            session = await game_store.join_room(code, payload.name, fav_titles)
        await game_store.broadcast_state(session.room)
        return session

    @router.post("/rooms/{code}/settings", response_model=GameRoomPublicState)
    async def update_game_settings(
        code: str,
        payload: GameRoomSettingsRequest,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameRoomPublicState:
        async with game_store.room_op_lock(code):
            updated = await game_store.update_settings(
                code,
                x_room_token,
                mode=payload.mode,
                region=payload.region,
                selected_platforms=payload.selected_platforms,
                media_type_filter=payload.media_type_filter,
                group_mood=payload.group_mood,
                max_runtime_minutes=payload.max_runtime_minutes,
            )
        await game_store.broadcast_state(updated)
        return updated

    @router.post("/rooms/{code}/ws-ticket", response_model=GameWsTicketResponse)
    async def create_game_ws_ticket(
        code: str,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameWsTicketResponse:
        return await game_store.issue_ws_ticket(code, x_room_token)

    @router.post("/rooms/{code}/favorites", response_model=GameRoomPublicState)
    async def update_game_favorites(
        code: str,
        payload: GameFavoritesUpdateRequest,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameRoomPublicState:
        region = await game_store.authorize_member_and_get_region(code, x_room_token)
        resolved = await catalog_client.get_titles_by_ids(
            payload.favorite_title_ids,
            region=region,
        )
        favs = [resolved[tid] for tid in payload.favorite_title_ids if tid in resolved]
        async with game_store.room_op_lock(code):
            updated = await game_store.update_favorites(code, x_room_token, favs)
        await game_store.broadcast_state(updated)
        return updated

    @router.post("/rooms/{code}/propose", response_model=GameRoomPublicState)
    async def submit_game_proposal(
        code: str,
        payload: GameProposalRequest,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameRoomPublicState:
        region = await game_store.authorize_member_and_get_region(code, x_room_token)
        resolved = await catalog_client.get_titles_by_ids([payload.title_id], region=region)
        title = resolved.get(payload.title_id)
        if title is None:
            raise HTTPException(status_code=400, detail="No se encontró el título propuesto.")
        async with game_store.room_op_lock(code):
            updated = await game_store.submit_proposal(code, x_room_token, title)
        await game_store.broadcast_state(updated)
        return updated

    async def _advance_to_final(code: str) -> GameRoomPublicState:
        (
            mode,
            region,
            platforms,
            media_type,
            _mood,
            _shown,
            _favs,
            _swipes,
            excluded,
            max_runtime,
        ) = await game_store.get_rescue_inputs(code)
        avoided = set(FAMILY_EXCLUDED_GENRES) if mode == "family" else set()
        fallback, _ = await _get_game_candidates(
            selected_platforms=platforms,
            media_type=media_type,
            region=region,
            excluded_ids=excluded,
            avoided_genres=avoided,
            max_runtime_minutes=max_runtime,
        )
        return await game_store.enter_final_with_fallback(code, fallback)

    async def _enter_rescue_flow(code: str) -> GameRoomPublicState:
        (
            mode,
            region,
            platforms,
            media_type,
            mood,
            shown_items,
            member_favs,
            swipes_list,
            excluded,
            max_runtime,
        ) = await game_store.get_rescue_inputs(code)
        liked_genres = {
            g
            for swipes in swipes_list
            for tid, act in swipes.items()
            if act in ("yes", "super_yes") and tid in shown_items
            for g in shown_items[tid].genres
        }
        avoided = set(FAMILY_EXCLUDED_GENRES) if mode == "family" else set()
        candidates, _ = await _get_game_candidates(
            selected_platforms=platforms,
            media_type=media_type,
            region=region,
            excluded_ids=excluded,
            avoided_genres=avoided,
            favorite_genres=liked_genres,
            max_runtime_minutes=max_runtime,
        )
        rescue_res = await asyncio.to_thread(
            build_rescue_deck,
            mode=mode,
            region=region,
            selected_platforms=platforms,
            media_type_filter=media_type,
            group_mood=mood,
            candidates=candidates,
            resolved_deck_items=shown_items,
            member_favorites=member_favs,
            swipes_by_member=swipes_list,
            excluded_ids=excluded,
            engine=embedding_engine,
            max_runtime_minutes=max_runtime,
        )
        state, empty_rescue = await game_store.enter_rescue_with_deck(code, rescue_res)
        if empty_rescue:
            state = await _advance_to_final(code)
        return state

    @router.post("/rooms/{code}/start", response_model=GameRoomPublicState)
    async def start_game_room(
        code: str,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameRoomPublicState:
        async with game_store.room_op_lock(code):
            (
                mode,
                region,
                platforms,
                media_type,
                mood,
                member_favs,
                proposals,
                excluded_ids,
                max_runtime,
                pinned_titles,
            ) = await game_store.get_start_inputs(code, x_room_token)
            fav_genres = {g for grp in member_favs for item in grp for g in item.genres}
            seed_ids = [item.id for grp in member_favs for item in grp]
            avoided = set(FAMILY_EXCLUDED_GENRES) if mode == "family" else set()
            candidates, _ = await _get_game_candidates(
                selected_platforms=platforms,
                media_type=media_type,
                region=region,
                excluded_ids=excluded_ids,
                avoided_genres=avoided,
                favorite_genres=fav_genres,
                seed_title_ids=seed_ids,
                max_runtime_minutes=max_runtime,
            )
            deck_res = await asyncio.to_thread(
                build_shared_deck,
                mode=mode,
                region=region,
                selected_platforms=platforms,
                media_type_filter=media_type,
                group_mood=mood,
                candidates=candidates,
                member_favorites=member_favs,
                proposals=proposals,
                excluded_ids=excluded_ids,
                engine=embedding_engine,
                max_runtime_minutes=max_runtime,
                pinned_titles=pinned_titles,
            )
            updated = await game_store.start_with_deck(code, deck_res)
        await game_store.broadcast_state(updated)
        return updated

    @router.post("/rooms/{code}/swipe", response_model=GameRoomPublicState)
    async def swipe_game_card(
        code: str,
        payload: GameSwipeRequest,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameRoomPublicState:
        async with game_store.room_op_lock(code):
            state, needs_rescue, needs_finalists = await game_store.record_swipe(
                code,
                x_room_token,
                title_id=payload.title_id,
                action=payload.action,
            )
            if needs_rescue:
                state = await _enter_rescue_flow(code)
            elif needs_finalists:
                state = await _advance_to_final(code)

        await game_store.broadcast_state(state)
        return state

    @router.post("/rooms/{code}/match-action", response_model=GameRoomPublicState)
    async def handle_match_action(
        code: str,
        payload: GameMatchActionRequest,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameRoomPublicState:
        async with game_store.room_op_lock(code):
            state, needs_finalists = await game_store.handle_match_action(
                code,
                x_room_token,
                action=payload.action,
                title_id=payload.title_id,
            )
            if needs_finalists:
                state = await _advance_to_final(code)
        await game_store.broadcast_state(state)
        return state

    @router.post("/rooms/{code}/skip-rescue", response_model=GameRoomPublicState)
    async def skip_rescue_to_final(
        code: str,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameRoomPublicState:
        async with game_store.room_op_lock(code):
            await game_store.verify_skip_rescue(code, x_room_token)
            state = await _advance_to_final(code)
        await game_store.broadcast_state(state)
        return state

    @router.post("/rooms/{code}/advance", response_model=GameRoomPublicState)
    async def advance_game_phase(
        code: str,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameRoomPublicState:
        async with game_store.room_op_lock(code):
            state, needs_rescue, needs_finalists = await game_store.advance_phase(
                code,
                x_room_token,
            )
            if needs_rescue:
                state = await _enter_rescue_flow(code)
            elif needs_finalists:
                state = await _advance_to_final(code)
        await game_store.broadcast_state(state)
        return state

    @router.post("/rooms/{code}/leave")
    async def leave_game_room(
        code: str,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> dict[str, str]:
        async with game_store.room_op_lock(code):
            state, needs_rescue, needs_finalists = await game_store.leave_room(
                code,
                x_room_token,
            )
            if state is not None:
                if needs_rescue:
                    state = await _enter_rescue_flow(code)
                elif needs_finalists:
                    state = await _advance_to_final(code)
        if state is not None:
            await game_store.broadcast_state(state)
        return {"status": "left"}

    @router.post("/rooms/{code}/veto", response_model=GameRoomPublicState)
    async def submit_veto(
        code: str,
        payload: GameVetoRequest,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameRoomPublicState:
        async with game_store.room_op_lock(code):
            state = await game_store.submit_veto(code, x_room_token, title_id=payload.title_id)
        await game_store.broadcast_state(state)
        return state

    @router.post("/rooms/{code}/vote", response_model=GameRoomPublicState)
    async def cast_final_vote(
        code: str,
        payload: GameFinalVoteRequest,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameRoomPublicState:
        async with game_store.room_op_lock(code):
            state = await game_store.cast_final_vote(code, x_room_token, title_id=payload.title_id)
        await game_store.broadcast_state(state)
        return state

    @router.post("/rooms/{code}/roulette", response_model=GameRoomPublicState)
    async def spin_game_roulette(
        code: str,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameRoomPublicState:
        async with game_store.room_op_lock(code):
            state = await game_store.spin_roulette(code, x_room_token)
        await game_store.broadcast_state(state)
        return state

    @router.post("/rooms/{code}/restart", response_model=GameRoomPublicState)
    async def restart_game_room(
        code: str,
        x_room_token: Annotated[str | None, Header(alias="X-Room-Token")] = None,
    ) -> GameRoomPublicState:
        async with game_store.room_op_lock(code):
            state = await game_store.restart_lobby(code, x_room_token)
        await game_store.broadcast_state(state)
        return state

    @router.websocket("/rooms/{code}/ws")
    async def game_room_websocket(websocket: WebSocket, code: str) -> None:
        origin = websocket.headers.get("origin")
        if origin is not None and origin not in settings.cors_origin_list:
            await websocket.close(code=1008)
            return
        if not ROOM_CODE_RE.fullmatch(code.strip().upper()):
            await websocket.close(code=1008)
            return
        ticket = websocket.query_params.get("ticket")
        try:
            normalized = await game_store.validate_ws_ticket(code, ticket=ticket)
        except HTTPException:
            await websocket.close(code=1008)
            return

        await websocket.accept()
        try:
            snapshot = await game_store.attach_ws(normalized, websocket)
        except HTTPException:
            with suppress(Exception):
                await websocket.close(code=1008)
            return

        try:
            await websocket.send_json(snapshot.model_dump(mode="json"))
            while True:
                msg = await asyncio.wait_for(websocket.receive(), timeout=90.0)
                if msg.get("type") == "websocket.disconnect":
                    break
                if msg.get("bytes") is not None:
                    await websocket.close(code=1003)
                    break
                text = msg.get("text")
                if text is not None and len(text.encode("utf-8")) > 512:
                    await websocket.close(code=1009)
                    break
        except (WebSocketDisconnect, TimeoutError):
            pass
        finally:
            await game_store.unregister_ws(normalized, websocket)

    # --- Cookieless, Zero-PII Product Validation Telemetry ---

    @router.post("/telemetry", status_code=202)
    async def record_telemetry_event(payload: TelemetryEventRequest) -> dict[str, str]:
        """Record an anonymous aggregate event (no cookies, no IPs, no user identifiers)."""
        if telemetry_store is not None:
            await asyncio.to_thread(
                telemetry_store.record,
                event=payload.event,
                mode=payload.mode,
                device_mode=payload.device_mode,
                won_by=payload.won_by,
                channel=payload.channel,
                duration_seconds=payload.duration_seconds,
                compatibility_pct=payload.compatibility_pct,
            )
        return {"status": "recorded"}

    @router.get("/telemetry/summary")
    async def get_telemetry_summary(
        days: Annotated[int, Query(ge=1, le=365)] = 30,
        x_telemetry_token: Annotated[str | None, Header(alias="X-Telemetry-Token")] = None,
    ) -> dict[str, Any]:
        """Return aggregated 30-day validation KPIs (requires TELEMETRY_ADMIN_TOKEN)."""
        configured = settings.telemetry_admin_token.get_secret_value().strip()
        if not configured:
            raise HTTPException(status_code=404, detail="No encontrado.")
        if not x_telemetry_token or not hmac.compare_digest(
            x_telemetry_token.strip().encode("utf-8"),
            configured.encode("utf-8"),
        ):
            raise HTTPException(status_code=403, detail="Acceso denegado.")
        if telemetry_store is None:
            raise HTTPException(status_code=404, detail="No encontrado.")
        return await asyncio.to_thread(telemetry_store.get_summary, days)

    return router
