"""Core game engine: personalized shared decks, adaptive rescue, fair finalists, social insights."""

from __future__ import annotations

import secrets
from collections.abc import Mapping
from dataclasses import dataclass, field

import numpy as np

from app.models.game_schemas import (
    COUPLE_RESCUE_SIZE,
    FAMILY_EXCLUDED_GENRES,
    FAMILY_PREFERRED_GENRES,
    MODE_DECK_SIZES,
    GameFinalizeResponse,
    GameMode,
    SocialInsight,
    SwipeAction,
)
from app.models.schemas import (
    REGION_PLATFORMS,
    SUPPORTED_PLATFORMS,
    MediaTypeFilter,
    MoodId,
    PlatformId,
    RegionCode,
    TitleItem,
)
from app.services.embeddings import EmbeddingEngine, normalize_vector
from app.services.recommender import (
    _compute_mood_boost,
    _compute_quality_boost,
    filter_candidates,
    get_mood_anchor_vector,
)

_MOOD_REASON_LABELS: dict[MoodId, str] = {
    "light": "vibra ligera",
    "tense": "vibra tensa",
    "thoughtful": "pensar",
    "epic": "vibra épica",
    "nostalgic": "clásicos",
}


@dataclass
class DeckBuildResult:
    """Shared or rescue deck paired with neutral, spoiler-free per-card reasons."""

    deck: list[TitleItem]
    deck_reasons: dict[str, str] = field(default_factory=dict)


def build_deck_reasons(
    items: list[TitleItem],
    *,
    mode: GameMode,
    group_mood: MoodId,
    fav_genres: set[str] | None = None,
) -> dict[str, str]:
    """Build concise, neutral, spoiler-free per-card rationale captions (never leaks proposals)."""
    fav_lower = {g.strip().lower() for g in (fav_genres or set()) if g.strip()}
    reasons: dict[str, str] = {}
    for item in items:
        item_genres_lower = {g.strip().lower() for g in item.genres}
        if group_mood != "any" and _compute_mood_boost(item, group_mood) > 0:
            mood_txt = _MOOD_REASON_LABELS.get(group_mood, "tu vibra")
            lead = f"Ideal para {mood_txt}"
        elif mode == "family" and _family_boost(item, mode) > 0:
            lead = "Para ver en familia"
        elif fav_lower and (item_genres_lower & fav_lower):
            lead = "Afín a tus gustos" if mode == "solo" else "Afín al grupo"
        elif item.genres:
            lead = item.genres[0]
        else:
            lead = "Para tu noche" if mode == "solo" else "Destacada del grupo"

        parts = [lead]
        if item.runtime_minutes is not None:
            parts.append(f"{item.runtime_minutes} min")
        if item.rating >= 7.5:
            parts.append(f"{item.rating:.1f}★")
        if item.platforms_mx:
            plat_name = SUPPORTED_PLATFORMS.get(item.platforms_mx[0])
            if plat_name:
                parts.append(f"En {plat_name}")
        reasons[item.id] = " · ".join(parts)
    return reasons


def _family_boost(item: TitleItem, mode: GameMode) -> float:
    if mode != "family":
        return 0.0
    genres_lower = {g.strip().lower() for g in item.genres}
    hits = len(genres_lower & FAMILY_PREFERRED_GENRES)
    if hits >= 2:
        return 0.10
    if hits == 1:
        return 0.05
    return 0.0


def _order_item_platforms(
    item: TitleItem,
    selected_platforms: set[PlatformId],
    region_set: set[PlatformId],
) -> TitleItem:
    regional = [p for p in item.platforms_mx if p in region_set]
    ordered = [
        *[p for p in regional if p in selected_platforms],
        *[p for p in regional if p not in selected_platforms],
    ]
    return item.model_copy(update={"platforms_mx": ordered})


def _mmr_select_titles(
    scored: list[tuple[float, TitleItem]],
    vectors: dict[str, np.ndarray],
    k: int,
    pool_size: int = 40,
) -> list[TitleItem]:
    """Select K diverse, high-scoring titles using Maximal Marginal Relevance."""
    if not scored or k <= 0:
        return []
    if len(scored) <= 1 or k == 1:
        return [item for _, item in scored[:k]]

    pool = list(scored[: max(k, pool_size)])
    selected: list[TitleItem] = [pool.pop(0)[1]]

    while len(selected) < k and pool:
        best_idx = 0
        best_key: tuple[float, float, float] | None = None
        for idx, (rel, item) in enumerate(pool):
            cand_vec = vectors.get(item.id)
            if cand_vec is not None:
                max_sim = max(
                    (
                        max(0.0, EmbeddingEngine.cosine_similarity(cand_vec, vectors[sel.id]))
                        for sel in selected
                        if sel.id in vectors
                    ),
                    default=0.0,
                )
            else:
                max_sim = 0.0

            primary_genre = item.genres[0].strip().lower() if item.genres else ""
            same_bucket = sum(
                1
                for sel in selected
                if sel.media_type == item.media_type
                and (sel.genres[0].strip().lower() if sel.genres else "") == primary_genre
            )
            repeat_penalty = 0.05 * same_bucket if same_bucket >= 1 else 0.0
            mmr = 0.72 * rel - 0.28 * max_sim - repeat_penalty
            key = (mmr, rel, item.rating)
            if best_key is None or key > best_key:
                best_key = key
                best_idx = idx
        selected.append(pool.pop(best_idx)[1])

    return selected


def build_shared_deck(
    *,
    mode: GameMode,
    region: RegionCode,
    selected_platforms: list[PlatformId],
    media_type_filter: MediaTypeFilter,
    group_mood: MoodId,
    candidates: list[TitleItem],
    member_favorites: list[list[TitleItem]],
    proposals: list[TitleItem],
    excluded_ids: set[str],
    engine: EmbeddingEngine,
    max_runtime_minutes: int | None = None,
    pinned_titles: list[TitleItem] | None = None,
) -> DeckBuildResult:
    """Build a personalized, diverse shared deck mixing taste embeddings + anonymous proposals."""
    deck_size = MODE_DECK_SIZES.get(mode, 8)
    region_set = set(REGION_PLATFORMS.get(region, tuple(SUPPORTED_PLATFORMS.keys())))
    selected_set = set(selected_platforms)
    avoided_genres = set(FAMILY_EXCLUDED_GENRES) if mode == "family" else set()
    fav_genres_lower = {
        g.strip().lower() for grp in member_favorites for it in grp for g in it.genres if g.strip()
    }

    # Keep unique valid proposals (respecting group exclusions and family filter)
    unique_proposals: list[TitleItem] = []
    seen_prop_ids: set[str] = set()
    for prop in proposals:
        if prop.id in seen_prop_ids or prop.id in excluded_ids:
            continue
        if avoided_genres and ({g.strip().lower() for g in prop.genres} & avoided_genres):
            continue
        seen_prop_ids.add(prop.id)
        unique_proposals.append(_order_item_platforms(prop, selected_set, region_set))
    unique_proposals = unique_proposals[: min(len(unique_proposals), max(1, deck_size - 2))]

    # Keep pinned watchlist titles ("Por ver juntos") guaranteed inside the deck
    unique_pinned: list[TitleItem] = []
    seen_pinned_ids: set[str] = set()
    for pin in pinned_titles or []:
        if pin.id in seen_prop_ids or pin.id in seen_pinned_ids or pin.id in excluded_ids:
            continue
        if avoided_genres and ({g.strip().lower() for g in pin.genres} & avoided_genres):
            continue
        seen_pinned_ids.add(pin.id)
        unique_pinned.append(_order_item_platforms(pin, selected_set, region_set))

    guaranteed = [*unique_proposals, *unique_pinned][:deck_size]
    all_fav_ids = {item.id for group in member_favorites for item in group}
    blocked_ids = excluded_ids | all_fav_ids | seen_prop_ids | seen_pinned_ids

    filtered = filter_candidates(
        candidates=candidates,
        excluded_ids=blocked_ids,
        avoided_genres=avoided_genres,
        effective_max_runtime=None,
        selected_platforms=selected_set,
        media_type_filter=media_type_filter,
        allowed_region_platforms=region_set,
    )

    needed = max(0, deck_size - len(guaranteed))
    if needed == 0 or not filtered:
        early_deck = list(guaranteed)
        for idx in range(len(early_deck) - 1, 0, -1):
            swap_idx = secrets.randbelow(idx + 1)
            early_deck[idx], early_deck[swap_idx] = early_deck[swap_idx], early_deck[idx]
        return DeckBuildResult(
            deck=early_deck,
            deck_reasons=build_deck_reasons(
                early_deck,
                mode=mode,
                group_mood=group_mood,
                fav_genres=fav_genres_lower,
            ),
        )

    # Embed candidates + any provided member favorites
    non_empty_fav_groups = [grp for grp in member_favorites if grp]
    items_to_embed = list(
        {
            item.id: item
            for item in [
                *[it for grp in non_empty_fav_groups for it in grp],
                *filtered,
            ]
        }.values()
    )
    vectors = engine.embed_titles(items_to_embed)

    centroids: list[tuple[list[TitleItem], np.ndarray]] = []
    for grp in non_empty_fav_groups:
        mat = np.stack([vectors[it.id] for it in grp], axis=0)
        centroids.append((grp, normalize_vector(np.mean(mat, axis=0))))

    mood_vec = get_mood_anchor_vector(engine, group_mood)
    scored: list[tuple[float, TitleItem]] = []
    for cand in filtered:
        cand_vec = vectors[cand.id]
        mood_b = _compute_mood_boost(cand, group_mood, item_vec=cand_vec, mood_vec=mood_vec)
        qual_b = _compute_quality_boost(cand)
        fam_b = _family_boost(cand, mode)
        poster_b = 0.04 if cand.poster_url else 0.0
        jitter = secrets.randbelow(100) / 10_000.0

        if centroids:
            person_sims: list[float] = []
            for fav_items, centroid in centroids:
                c_sim = EmbeddingEngine.cosine_similarity(centroid, cand_vec)
                best_f = max(
                    EmbeddingEngine.cosine_similarity(vectors[f.id], cand_vec) for f in fav_items
                )
                person_sims.append(max(-1.0, min(1.0, 0.55 * c_sim + 0.45 * best_f)))
            mean_sim = float(np.mean(person_sims))
            min_sim = float(np.min(person_sims))
            base = 0.7 * mean_sim + 0.3 * min_sim
        else:
            # No saved favorites yet: rely on quality, mood, and family alignment
            base = 0.45 + (cand.rating / 20.0)

        score = max(0.0, min(1.0, base + mood_b + qual_b + fam_b + poster_b + jitter))
        scored.append((score, _order_item_platforms(cand, selected_set, region_set)))

    scored.sort(key=lambda pair: (-pair[0], -pair[1].rating))

    if max_runtime_minutes is not None:
        runtime_ok = [
            (s, it)
            for s, it in scored
            if it.runtime_minutes is not None and it.runtime_minutes <= max_runtime_minutes
        ]
        runtime_over = [
            (s, it)
            for s, it in scored
            if it.runtime_minutes is None or it.runtime_minutes > max_runtime_minutes
        ]
        picked = _mmr_select_titles(runtime_ok, vectors, k=needed, pool_size=45)
        if len(picked) < needed:
            runtime_over.sort(key=lambda pair: (-pair[0], -pair[1].rating, pair[1].id))
            picked.extend(it for _, it in runtime_over[: needed - len(picked)])
    else:
        picked = _mmr_select_titles(scored, vectors, k=needed, pool_size=45)

    # Interleave guaranteed items (anonymous proposals + pinned watchlist) unpredictably
    combined = list(picked)
    for item in guaranteed:
        insert_pos = secrets.randbelow(len(combined) + 1)
        combined.insert(insert_pos, item)

    final_deck = combined[:deck_size]
    return DeckBuildResult(
        deck=final_deck,
        deck_reasons=build_deck_reasons(
            final_deck,
            mode=mode,
            group_mood=group_mood,
            fav_genres=fav_genres_lower,
        ),
    )


def build_rescue_deck(
    *,
    mode: GameMode,
    region: RegionCode,
    selected_platforms: list[PlatformId],
    media_type_filter: MediaTypeFilter,
    group_mood: MoodId,
    candidates: list[TitleItem],
    resolved_deck_items: Mapping[str, TitleItem],
    member_favorites: list[list[TitleItem]],
    swipes_by_member: list[Mapping[str, SwipeAction]],
    excluded_ids: set[str],
    engine: EmbeddingEngine,
    size: int = COUPLE_RESCUE_SIZE,
    max_runtime_minutes: int | None = None,
) -> DeckBuildResult:
    """Generate an adaptive 6-card rescue deck positioned in the exact midpoint of live swipes."""
    region_set = set(REGION_PLATFORMS.get(region, tuple(SUPPORTED_PLATFORMS.keys())))
    selected_set = set(selected_platforms)
    avoided_genres = set(FAMILY_EXCLUDED_GENRES) if mode == "family" else set()
    fav_genres_lower = {
        g.strip().lower() for grp in member_favorites for it in grp for g in it.genres if g.strip()
    }

    effective_excluded = set(excluded_ids)
    for grp in member_favorites:
        for fav in grp:
            effective_excluded.add(fav.id)
    for swipes in swipes_by_member:
        effective_excluded.update(swipes.keys())

    filtered = filter_candidates(
        candidates=candidates,
        excluded_ids=effective_excluded,
        avoided_genres=avoided_genres,
        effective_max_runtime=None,
        selected_platforms=selected_set,
        media_type_filter=media_type_filter,
        allowed_region_platforms=region_set,
    )
    if not filtered:
        return DeckBuildResult(deck=[], deck_reasons={})

    ref_items = list(
        {
            item.id: item
            for item in [
                *resolved_deck_items.values(),
                *[it for grp in member_favorites for it in grp],
                *filtered,
            ]
        }.values()
    )
    vectors = engine.embed_titles(ref_items)

    # Build a live refined taste vector per member combining super_yes (2x), yes (1x), favs (0.7x), and -0.25x no
    member_vecs: list[np.ndarray] = []
    all_neg_parts: list[np.ndarray] = []
    for idx, swipes in enumerate(swipes_by_member):
        pos_parts: list[np.ndarray] = []
        neg_parts: list[np.ndarray] = []

        for tid, action in swipes.items():
            vec = vectors.get(tid)
            if vec is None:
                continue
            if action == "super_yes":
                pos_parts.extend([vec, vec])
            elif action == "yes":
                pos_parts.append(vec)
            elif action == "no":
                neg_parts.append(vec)
                all_neg_parts.append(vec)

        if idx < len(member_favorites):
            for fav in member_favorites[idx]:
                vec = vectors.get(fav.id)
                if vec is not None:
                    pos_parts.append(vec * 0.7)

        if pos_parts:
            combined_vec = np.mean(np.stack(pos_parts, axis=0), axis=0)
            if neg_parts:
                neg_mean = np.mean(np.stack(neg_parts, axis=0), axis=0)
                combined_vec = combined_vec - 0.25 * neg_mean
            member_vecs.append(normalize_vector(combined_vec))

    neg_centroid = (
        normalize_vector(np.mean(np.stack(all_neg_parts, axis=0), axis=0))
        if (not member_vecs and all_neg_parts)
        else None
    )

    mood_vec = get_mood_anchor_vector(engine, group_mood)
    scored: list[tuple[float, TitleItem]] = []
    for cand in filtered:
        cand_vec = vectors[cand.id]
        mood_b = _compute_mood_boost(cand, group_mood, item_vec=cand_vec, mood_vec=mood_vec)
        qual_b = _compute_quality_boost(cand)
        fam_b = _family_boost(cand, mode)

        if member_vecs:
            sims = [EmbeddingEngine.cosine_similarity(mv, cand_vec) for mv in member_vecs]
            base = 0.65 * float(np.mean(sims)) + 0.35 * float(np.min(sims))
        elif neg_centroid is not None:
            repulsion = 0.35 * max(0.0, EmbeddingEngine.cosine_similarity(neg_centroid, cand_vec))
            base = 0.45 + (cand.rating / 20.0) - repulsion
        else:
            base = 0.45 + (cand.rating / 20.0)

        scored.append(
            (
                max(0.0, min(1.0, base + mood_b + qual_b + fam_b)),
                _order_item_platforms(cand, selected_set, region_set),
            )
        )

    scored.sort(key=lambda pair: (-pair[0], -pair[1].rating))

    if max_runtime_minutes is not None:
        runtime_ok = [
            (s, it)
            for s, it in scored
            if it.runtime_minutes is not None and it.runtime_minutes <= max_runtime_minutes
        ]
        runtime_over = [
            (s, it)
            for s, it in scored
            if it.runtime_minutes is None or it.runtime_minutes > max_runtime_minutes
        ]
        picked = _mmr_select_titles(runtime_ok, vectors, k=size, pool_size=36)
        if len(picked) < size:
            runtime_over.sort(key=lambda pair: (-pair[0], -pair[1].rating, pair[1].id))
            picked.extend(it for _, it in runtime_over[: size - len(picked)])
    else:
        picked = _mmr_select_titles(scored, vectors, k=size, pool_size=36)

    return DeckBuildResult(
        deck=picked,
        deck_reasons=build_deck_reasons(
            picked,
            mode=mode,
            group_mood=group_mood,
            fav_genres=fav_genres_lower,
        ),
    )


def find_unanimous_matches(
    deck_ids: list[str],
    swipes_by_member: list[Mapping[str, SwipeAction]],
    excluded_ids: set[str] | None = None,
) -> list[str]:
    """Return title IDs where EVERY player swiped 'yes' or 'super_yes', prioritizing super_yes."""
    if not swipes_by_member:
        return []
    blocked = set(excluded_ids or ())
    matches: list[tuple[int, str]] = []
    for tid in deck_ids:
        if tid in blocked:
            continue
        actions = [swipes.get(tid) for swipes in swipes_by_member]
        if all(act in ("yes", "super_yes") for act in actions):
            super_count = sum(1 for act in actions if act == "super_yes")
            matches.append((super_count, tid))
    matches.sort(key=lambda pair: -pair[0])
    return [tid for _, tid in matches]


def select_finalists(
    *,
    deck: list[TitleItem],
    swipes_by_member: list[Mapping[str, SwipeAction]],
    fallback_candidates: list[TitleItem],
    count: int = 3,
    excluded_ids: set[str] | None = None,
    max_runtime_minutes: int | None = None,
    region: RegionCode | None = None,
    selected_platforms: list[PlatformId] | None = None,
    media_type_filter: MediaTypeFilter = "all",
    avoided_genres: set[str] | None = None,
    only_liked_if_any: bool = False,
) -> list[TitleItem]:
    """Select Final of 3: highest Yes/Super-Yes + fairness, excluding any seen/blocked titles."""
    if not deck and not fallback_candidates:
        return []

    region_set: set[PlatformId] | None = None
    selected_set: set[PlatformId] | None = None
    if region is not None and selected_platforms is not None:
        region_set = set(REGION_PLATFORMS.get(region, tuple(SUPPORTED_PLATFORMS.keys())))
        selected_set = (set(selected_platforms) & region_set) or region_set

    seen_or_excluded: set[str] = set(excluded_ids or ())
    for swipes in swipes_by_member:
        for tid, act in swipes.items():
            if act == "seen":
                seen_or_excluded.add(tid)

    by_id = {item.id: item for item in deck}
    num_members = len(swipes_by_member)

    scored_deck: list[tuple[float, int, int, float, TitleItem]] = []
    for item in deck:
        if item.id in seen_or_excluded:
            continue
        yes_count = 0
        super_count = 0
        for swipes in swipes_by_member:
            act = swipes.get(item.id)
            if act == "super_yes":
                yes_count += 1
                super_count += 1
            elif act == "yes":
                yes_count += 1
        score = yes_count + (1.5 * super_count)
        runtime_ok = (
            1
            if max_runtime_minutes is None
            or (item.runtime_minutes is not None and item.runtime_minutes <= max_runtime_minutes)
            else 0
        )
        if yes_count > 0:
            scored_deck.append((score, yes_count, runtime_ok, item.rating, item))

    scored_deck.sort(key=lambda row: (-row[0], -row[1], -row[2], -row[3]))

    selected: list[TitleItem] = []
    selected_ids: set[str] = set()

    # Take top (count - 1) by group score first
    for _, _, _, _, item in scored_deck:
        if len(selected) >= max(1, count - 1):
            break
        selected.append(item)
        selected_ids.add(item.id)

    # Fairness check for the final slot: if any member has 0 liked titles in selected, pick their best
    if len(selected) < count and num_members >= 2:
        unrepresented = [
            m_idx
            for m_idx, swipes in enumerate(swipes_by_member)
            if not any(swipes.get(s.id) in ("yes", "super_yes") for s in selected)
        ]
        for m_idx in unrepresented:
            if len(selected) >= count:
                break
            best_for_member = next(
                (
                    item
                    for _, _, _, _, item in scored_deck
                    if item.id not in selected_ids
                    and swipes_by_member[m_idx].get(item.id) in ("yes", "super_yes")
                ),
                None,
            )
            if best_for_member is not None:
                selected.append(best_for_member)
                selected_ids.add(best_for_member.id)

    # Fill remaining slots from scored_deck, then runtime-prioritized fallback_candidates
    for _, _, _, _, item in scored_deck:
        if len(selected) >= count:
            break
        if item.id not in selected_ids:
            selected.append(item)
            selected_ids.add(item.id)

    if only_liked_if_any and selected:
        result = selected[:count]
        if region_set is not None and selected_set is not None:
            return [_order_item_platforms(it, selected_set, region_set) for it in result]
        return result

    if region_set is not None and selected_set is not None:
        eligible_fallback = filter_candidates(
            candidates=fallback_candidates,
            excluded_ids=seen_or_excluded | set(by_id.keys()) | selected_ids,
            avoided_genres=avoided_genres or set(),
            effective_max_runtime=None,
            selected_platforms=selected_set,
            media_type_filter=media_type_filter,
            allowed_region_platforms=region_set,
        )
    else:
        eligible_fallback = [
            cand
            for cand in fallback_candidates
            if cand.id not in selected_ids
            and cand.id not in by_id
            and cand.id not in seen_or_excluded
        ]
    if max_runtime_minutes is not None:
        fb_ok = [
            c
            for c in eligible_fallback
            if c.runtime_minutes is not None and c.runtime_minutes <= max_runtime_minutes
        ]
        fb_over = [
            c
            for c in eligible_fallback
            if c.runtime_minutes is None or c.runtime_minutes > max_runtime_minutes
        ]
        fb_over.sort(key=lambda c: (-c.rating, c.id))
        ordered_fallback = [*fb_ok, *fb_over]
    else:
        ordered_fallback = eligible_fallback

    for cand in ordered_fallback:
        if len(selected) >= count:
            break
        selected.append(cand)
        selected_ids.add(cand.id)

    # Last resort: any un-seen deck card (prioritizing runtime if requested)
    remaining_deck = [
        item
        for item in deck
        if item.id not in selected_ids and item.id not in seen_or_excluded
    ]
    if max_runtime_minutes is not None:
        remaining_deck.sort(
            key=lambda it: (
                0
                if it.runtime_minutes is not None and it.runtime_minutes <= max_runtime_minutes
                else 1,
                -it.rating,
                it.id,
            )
        )
    for item in remaining_deck:
        if len(selected) >= count:
            break
        selected.append(item)
        selected_ids.add(item.id)

    result = selected[:count]
    if region_set is not None and selected_set is not None:
        return [_order_item_platforms(it, selected_set, region_set) for it in result]
    return result


def finalize_game_result(
    *,
    mode: GameMode,
    group_mood: MoodId,
    member_names: list[str],
    swipes_by_member: list[Mapping[str, SwipeAction]],
    deck: list[TitleItem],
    fallback_candidates: list[TitleItem],
    revealed_proposals: Mapping[str, str],
    excluded_ids: set[str] | None = None,
    max_runtime_minutes: int | None = None,
    fav_genres: set[str] | None = None,
    region: RegionCode | None = None,
    selected_platforms: list[PlatformId] | None = None,
    media_type_filter: MediaTypeFilter = "all",
    avoided_genres: set[str] | None = None,
) -> GameFinalizeResponse:
    """Compute finalists, unanimous matches, neutral deck_reasons, and insights for local mode."""
    seen_or_excluded: set[str] = set(excluded_ids or ())
    for swipes in swipes_by_member:
        for tid, act in swipes.items():
            if act == "seen":
                seen_or_excluded.add(tid)

    deck_ids = [item.id for item in deck]
    if mode == "solo" and len(swipes_by_member) == 1:
        solo_swipes = swipes_by_member[0]
        super_ids = [
            tid
            for tid in deck_ids
            if tid not in seen_or_excluded and solo_swipes.get(tid) == "super_yes"
        ]
        yes_ids = [
            tid
            for tid in deck_ids
            if tid not in seen_or_excluded and solo_swipes.get(tid) == "yes"
        ]
        if super_ids:
            matches = [super_ids[0]]
        elif len(yes_ids) == 1:
            matches = [yes_ids[0]]
        else:
            matches = []
    else:
        matches = find_unanimous_matches(deck_ids, swipes_by_member, excluded_ids=seen_or_excluded)
    effective_avoided = (
        avoided_genres
        if avoided_genres is not None
        else (set(FAMILY_EXCLUDED_GENRES) if mode == "family" else set())
    )
    finalists = select_finalists(
        deck=deck,
        swipes_by_member=swipes_by_member,
        fallback_candidates=fallback_candidates,
        count=3,
        excluded_ids=seen_or_excluded,
        max_runtime_minutes=max_runtime_minutes,
        region=region,
        selected_platforms=selected_platforms,
        media_type_filter=media_type_filter,
        avoided_genres=effective_avoided,
        only_liked_if_any=(mode == "solo"),
    )
    finalist_by_id = {it.id: it for it in finalists}
    deck_by_id = {it.id: it for it in deck}
    if matches:
        match_id = matches[0]
        preview_winner = finalist_by_id.get(match_id) or deck_by_id.get(match_id)
        if preview_winner is not None and region is not None and selected_platforms is not None:
            region_set = set(REGION_PLATFORMS.get(region, tuple(SUPPORTED_PLATFORMS.keys())))
            selected_set = (set(selected_platforms) & region_set) or region_set
            preview_winner = _order_item_platforms(preview_winner, selected_set, region_set)
    else:
        preview_winner = finalists[0] if finalists else None
    insights = (
        compute_social_insights(
            mode=mode,
            member_names=member_names,
            swipes_by_member=swipes_by_member,
            deck_ids=deck_ids,
            winner=preview_winner,
            won_by="match" if matches else "vote",
            revealed_proposals=revealed_proposals,
        )
        if preview_winner is not None
        else []
    )
    deck_reasons = build_deck_reasons(
        finalists,
        mode=mode,
        group_mood=group_mood,
        fav_genres=fav_genres,
    )
    compat_pct, compat_agreed, compat_compared = compute_compatibility_score(
        swipes_by_member=swipes_by_member,
        deck_ids=deck_ids,
    )
    return GameFinalizeResponse(
        finalists=finalists,
        match_title_ids=matches,
        insights=insights,
        deck_reasons=deck_reasons,
        compatibility_pct=compat_pct,
        compatibility_agreed=compat_agreed,
        compatibility_compared=compat_compared,
    )


def compute_compatibility_score(
    *,
    swipes_by_member: list[Mapping[str, SwipeAction]],
    deck_ids: list[str],
) -> tuple[int | None, int, int]:
    """Compute pairwise swipe agreement percentage across players on shared deck cards."""
    if len(swipes_by_member) < 2 or not deck_ids:
        return None, 0, 0

    total_agreed = 0
    total_compared = 0
    for i in range(len(swipes_by_member)):
        for j in range(i + 1, len(swipes_by_member)):
            for tid in deck_ids:
                a = swipes_by_member[i].get(tid)
                b = swipes_by_member[j].get(tid)
                if a is None or b is None or a == "seen" or b == "seen":
                    continue
                total_compared += 1
                a_pos = a in ("yes", "super_yes")
                b_pos = b in ("yes", "super_yes")
                if a_pos == b_pos:
                    total_agreed += 1

    if total_compared == 0:
        return None, 0, 0
    pct = round((total_agreed / total_compared) * 100)
    return pct, total_agreed, total_compared


def compute_social_insights(
    *,
    mode: GameMode,
    member_names: list[str],
    swipes_by_member: list[Mapping[str, SwipeAction]],
    deck_ids: list[str],
    winner: TitleItem,
    won_by: str,
    revealed_proposals: Mapping[str, str],
    vetoed_title: TitleItem | None = None,
) -> list[SocialInsight]:
    """Generate 2-3 playful, mode-aware Spanish insights for the reveal card."""
    insights: list[SocialInsight] = []

    if mode == "solo" and swipes_by_member:
        solo_swipes = swipes_by_member[0]
        total_swiped = len(solo_swipes)
        liked_count = sum(1 for act in solo_swipes.values() if act in ("yes", "super_yes"))
        if solo_swipes.get(winner.id) == "super_yes":
            insights.append(
                SocialInsight(
                    kind="super_yes",
                    headline="¡Tu Súper Sí al instante!",
                    detail=f"Apostaste directo por '{winner.title}' sin dudarlo.",
                )
            )
        elif won_by == "roulette":
            insights.append(
                SocialInsight(
                    kind="roulette",
                    headline="La ruleta decidió por ti",
                    detail="Dejaste la última palabra al azar entre tus favoritas.",
                )
            )
        if total_swiped > 0:
            if liked_count == 0:
                insights.append(
                    SocialInsight(
                        kind="picky",
                        headline="Noche exigente",
                        detail="Ninguna te convenció del todo; elegimos recomendaciones extra para ti.",
                    )
                )
            elif liked_count <= 2:
                insights.append(
                    SocialInsight(
                        kind="picky",
                        headline="Filtro selectivo",
                        detail=f"Elegiste {liked_count} de {total_swiped} opciones para quedarte solo con lo mejor.",
                    )
                )
            else:
                insights.append(
                    SocialInsight(
                        kind="taste",
                        headline="¡Buen ojo para elegir!",
                        detail=f"Te gustaron {liked_count} de {total_swiped} cartas del mazo.",
                    )
                )
        if winner.genres and len(insights) < 3:
            insights.append(
                SocialInsight(
                    kind="vibe",
                    headline=f"Tu vibra de hoy: {winner.genres[0]}",
                    detail=f"'{winner.title}' encaja con lo que buscabas esta noche.",
                )
            )
        return insights[:3]

    # 1. Secret proposal reveal (always exciting if winner or finalist was proposed!)
    winner_proposer = revealed_proposals.get(winner.id)
    if winner_proposer:
        insights.append(
            SocialInsight(
                kind="proposal",
                headline=f"¡Era la propuesta secreta de {winner_proposer}!",
                detail=f"{winner_proposer} metió '{winner.title}' al mazo en secreto y terminó ganando.",
            )
        )

    # 2. Couple Super-Yes highlight
    if mode == "couple":
        super_lovers = [
            member_names[i]
            for i, swipes in enumerate(swipes_by_member)
            if swipes.get(winner.id) == "super_yes"
        ]
        if len(super_lovers) == 2:
            insights.append(
                SocialInsight(
                    kind="super_yes",
                    headline="Doble Súper Sí",
                    detail="Ambos usaron su Súper Sí en la misma película. Noche resuelta.",
                )
            )
        elif len(super_lovers) == 1:
            insights.append(
                SocialInsight(
                    kind="super_yes",
                    headline=f"El Súper Sí de {super_lovers[0]}",
                    detail=f"{super_lovers[0]} apostó fuerte por '{winner.title}' y convenció a la pareja.",
                )
            )

    # 3. Unanimous match highlight
    if won_by == "match":
        insights.append(
            SocialInsight(
                kind="match",
                headline="¡Match instantáneo!",
                detail="Todos dijeron Sí a la misma carta sin necesidad de discutir.",
            )
        )

    # 4. Veto highlight (Friends)
    if vetoed_title is not None:
        insights.append(
            SocialInsight(
                kind="veto",
                headline="El veto que cambió todo",
                detail=f"'{vetoed_title.title}' quedó fuera justo antes de la votación final.",
            )
        )

    # 5. Pairwise agreement ("Almas gemelas" / "Complicidad")
    best_pair: tuple[int, int, int, int] | None = None  # (agreed, total, i, j)
    for i in range(len(swipes_by_member)):
        for j in range(i + 1, len(swipes_by_member)):
            agreed = 0
            compared = 0
            for tid in deck_ids:
                a = swipes_by_member[i].get(tid)
                b = swipes_by_member[j].get(tid)
                if a is None or b is None or a == "seen" or b == "seen":
                    continue
                compared += 1
                a_pos = a in ("yes", "super_yes")
                b_pos = b in ("yes", "super_yes")
                if a_pos == b_pos:
                    agreed += 1
            if compared >= 2 and (best_pair is None or agreed > best_pair[0]):
                best_pair = (agreed, compared, i, j)

    if best_pair is not None:
        agreed, compared, i, j = best_pair
        if mode == "couple":
            insights.append(
                SocialInsight(
                    kind="compatibility",
                    headline=f"Pensaron igual en {agreed} de {compared}",
                    detail=f"{member_names[i]} y {member_names[j]} coincidieron el {round((agreed / compared) * 100)}% del mazo.",
                )
            )
        else:
            insights.append(
                SocialInsight(
                    kind="compatibility",
                    headline=f"Almas gemelas: {member_names[i]} y {member_names[j]}",
                    detail=f"Coincidieron en {agreed} de {compared} cartas del mazo.",
                )
            )

    # 6. Pickiest player (when 3+ players or needed to reach 2-3 insights)
    if len(swipes_by_member) >= 2 and len(insights) < 3:
        yes_counts = [
            (
                sum(1 for act in swipes.values() if act in ("yes", "super_yes")),
                len(swipes),
                member_names[idx],
            )
            for idx, swipes in enumerate(swipes_by_member)
            if swipes
        ]
        if yes_counts:
            yes_counts.sort(key=lambda row: row[0])
            pickiest_yes, pickiest_total, pickiest_name = yes_counts[0]
            easiest_yes, _, easiest_name = yes_counts[-1]
            if pickiest_yes < easiest_yes:
                insights.append(
                    SocialInsight(
                        kind="picky",
                        headline=f"{pickiest_name}, la persona más exigente",
                        detail=f"Solo dio Sí a {pickiest_yes} de {pickiest_total} títulos (vs {easiest_yes} de {easiest_name}).",
                    )
                )

    return insights[:3]
