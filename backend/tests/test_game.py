"""Tests for Tanda's interactive game engine, Couple/Friends/Family modes, and vote secrecy."""

from __future__ import annotations

import asyncio
from typing import Any
from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app import main as app_main
from app.main import app
from app.models.schemas import TitleItem
from app.services.embeddings import EmbeddingEngine
from app.services.game_engine import build_rescue_deck, build_shared_deck
from tests.test_recommender import _deterministic_encoder

client = TestClient(app)


@pytest.fixture(autouse=True)
def _reset_rate_limiter() -> None:
    app_main.app.state.rate_limiter.reset()


def test_couple_mode_super_yes_anonymous_proposal_and_instant_match() -> None:
    # 1. Host creates Couple room with saved favorite titles
    create_resp = client.post(
        "/api/game/rooms",
        json={
            "host_name": "Ana",
            "mode": "couple",
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "group_mood": "any",
            "favorite_title_ids": ["movie:27205", "movie:329865"],
        },
    )
    assert create_resp.status_code == 200
    host_session = create_resp.json()
    code = host_session["room"]["code"]
    ana_token = host_session["member_token"]
    assert host_session["room"]["mode"] == "couple"
    assert host_session["room"]["phase"] == "lobby"

    # 2. Partner joins with saved favorites
    join_resp = client.post(
        f"/api/game/rooms/{code}/join",
        json={
            "name": "Diego",
            "favorite_title_ids": ["movie:324857", "movie:354912"],
        },
    )
    assert join_resp.status_code == 200
    diego_token = join_resp.json()["member_token"]

    # 3. Diego submits an anonymous proposal (must NOT be revealed before reveal phase)
    prop_resp = client.post(
        f"/api/game/rooms/{code}/propose",
        headers={"X-Room-Token": diego_token},
        json={"title_id": "movie:496243"},
    )
    assert prop_resp.status_code == 200
    assert prop_resp.json()["reveal"] is None

    # 4. Start game -> 8-card shared deck containing Diego's anonymous proposal
    start_resp = client.post(
        f"/api/game/rooms/{code}/start",
        headers={"X-Room-Token": ana_token},
    )
    assert start_resp.status_code == 200
    room = start_resp.json()
    assert room["phase"] == "swiping"
    assert len(room["deck"]) == 8
    deck_ids = [c["id"] for c in room["deck"]]
    assert "movie:496243" in deck_ids

    # 5. Ana uses her 1 Super-Yes on Diego's proposed movie
    s1 = client.post(
        f"/api/game/rooms/{code}/swipe",
        headers={"X-Room-Token": ana_token},
        json={"title_id": "movie:496243", "action": "super_yes"},
    )
    assert s1.status_code == 200
    assert s1.json()["phase"] == "swiping"

    # Second Super-Yes on another card must be rejected
    other_id = next(tid for tid in deck_ids if tid != "movie:496243")
    s_bad = client.post(
        f"/api/game/rooms/{code}/swipe",
        headers={"X-Room-Token": ana_token},
        json={"title_id": other_id, "action": "super_yes"},
    )
    assert s_bad.status_code == 400

    # 6. Diego swipes Yes on the same movie -> instant ¡Match!
    s2 = client.post(
        f"/api/game/rooms/{code}/swipe",
        headers={"X-Room-Token": diego_token},
        json={"title_id": "movie:496243", "action": "yes"},
    )
    assert s2.status_code == 200
    match_room = s2.json()
    assert match_room["phase"] == "match"
    assert "movie:496243" in match_room["match_title_ids"]
    assert match_room["reveal"] is None

    # 7. Accept match -> reveal with anonymous proposal + Super-Yes insights
    acc = client.post(
        f"/api/game/rooms/{code}/match-action",
        headers={"X-Room-Token": ana_token},
        json={"action": "accept", "title_id": "movie:496243"},
    )
    assert acc.status_code == 200
    revealed = acc.json()
    assert revealed["phase"] == "reveal"
    assert revealed["reveal"]["winner"]["id"] == "movie:496243"
    assert revealed["reveal"]["won_by"] == "match"
    assert revealed["reveal"]["revealed_proposals"]["movie:496243"] == "Diego"
    insight_kinds = {ins["kind"] for ins in revealed["reveal"]["insights"]}
    assert "proposal" in insight_kinds
    assert "super_yes" in insight_kinds


def test_couple_mode_triggers_adaptive_6_card_rescue_when_zero_matches() -> None:
    create_resp = client.post(
        "/api/game/rooms",
        json={
            "host_name": "Ana",
            "mode": "couple",
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
        },
    ).json()
    code = create_resp["room"]["code"]
    ana_token = create_resp["member_token"]
    diego_token = client.post(
        f"/api/game/rooms/{code}/join",
        json={"name": "Diego"},
    ).json()["member_token"]

    deck = client.post(
        f"/api/game/rooms/{code}/start",
        headers={"X-Room-Token": ana_token},
    ).json()["deck"]
    first_ids = [c["id"] for c in deck]
    assert len(first_ids) == 8

    # Ana likes first 4, dislikes last 4; Diego dislikes first 4, likes last 4 -> 0 matches!
    last_state = None
    for idx, tid in enumerate(first_ids):
        ana_act = "yes" if idx < 4 else "no"
        diego_act = "no" if idx < 4 else "yes"
        client.post(
            f"/api/game/rooms/{code}/swipe",
            headers={"X-Room-Token": ana_token},
            json={"title_id": tid, "action": ana_act},
        )
        last_state = client.post(
            f"/api/game/rooms/{code}/swipe",
            headers={"X-Room-Token": diego_token},
            json={"title_id": tid, "action": diego_act},
        ).json()

    assert last_state is not None
    assert last_state["phase"] == "rescue"
    assert last_state["rescue_used"] is True
    rescue_ids = [c["id"] for c in last_state["deck"]]
    assert len(rescue_ids) == 6
    assert set(rescue_ids).isdisjoint(set(first_ids))


def test_friends_mode_veto_strict_secret_vote_and_roulette_tiebreaker() -> None:
    create_resp = client.post(
        "/api/game/rooms",
        json={
            "host_name": "Ana",
            "mode": "friends",
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
        },
    ).json()
    code = create_resp["room"]["code"]
    t1 = create_resp["member_token"]
    t2 = client.post(f"/api/game/rooms/{code}/join", json={"name": "Luis"}).json()["member_token"]
    t3 = client.post(f"/api/game/rooms/{code}/join", json={"name": "Sofía"}).json()["member_token"]

    deck = client.post(
        f"/api/game/rooms/{code}/start",
        headers={"X-Room-Token": t1},
    ).json()["deck"]
    assert len(deck) == 12

    # Everyone swipes without unanimous match (each likes a different subset)
    state = None
    for idx, card in enumerate(deck):
        tid = card["id"]
        client.post(
            f"/api/game/rooms/{code}/swipe",
            headers={"X-Room-Token": t1},
            json={"title_id": tid, "action": "yes" if idx in (0, 1) else "no"},
        )
        client.post(
            f"/api/game/rooms/{code}/swipe",
            headers={"X-Room-Token": t2},
            json={"title_id": tid, "action": "yes" if idx in (1, 2) else "no"},
        )
        state = client.post(
            f"/api/game/rooms/{code}/swipe",
            headers={"X-Room-Token": t3},
            json={"title_id": tid, "action": "yes" if idx in (0, 2) else "no"},
        ).json()

    # Friends mode with 3 finalists enters Veto phase first
    assert state is not None
    assert state["phase"] == "veto"
    assert len(state["finalists"]) == 3
    veto_target = state["finalists"][2]["id"]

    # Secret vetoes
    client.post(f"/api/game/rooms/{code}/veto", headers={"X-Room-Token": t1}, json={"title_id": veto_target})
    client.post(f"/api/game/rooms/{code}/veto", headers={"X-Room-Token": t2}, json={"title_id": None})
    after_veto = client.post(
        f"/api/game/rooms/{code}/veto",
        headers={"X-Room-Token": t3},
        json={"title_id": veto_target},
    ).json()

    assert after_veto["phase"] == "final_vote"
    assert len(after_veto["finalists"]) == 2
    assert veto_target not in {f["id"] for f in after_veto["finalists"]}
    f0, f1 = after_veto["finalists"][0]["id"], after_veto["finalists"][1]["id"]

    # P1 votes -> STRICT SECRECY: reveal must stay None and vote target must NOT leak!
    mid_vote = client.post(
        f"/api/game/rooms/{code}/vote",
        headers={"X-Room-Token": t1},
        json={"title_id": f0},
    ).json()
    assert mid_vote["phase"] == "final_vote"
    assert mid_vote["reveal"] is None
    assert "final_vote_tallies" not in str(mid_vote)
    assert sum(1 for m in mid_vote["members"] if m["has_voted"]) == 1

    # P2 votes for f1, P3 votes for f0 -> f0 wins 2-1 -> reveal!
    client.post(f"/api/game/rooms/{code}/vote", headers={"X-Room-Token": t2}, json={"title_id": f1})
    final_state = client.post(
        f"/api/game/rooms/{code}/vote",
        headers={"X-Room-Token": t3},
        json={"title_id": f0},
    ).json()
    assert final_state["phase"] == "reveal"
    assert final_state["reveal"]["winner"]["id"] == f0
    assert final_state["reveal"]["vetoed_title"]["id"] == veto_target
    assert len(final_state["reveal"]["final_vote_tallies"][f0]) == 2


def test_family_mode_local_deck_excludes_sensitive_genres() -> None:
    resp = client.post(
        "/api/game/deck",
        json={
            "mode": "family",
            "region": "MX",
            "selected_platforms": ["netflix", "disney", "prime", "max"],
            "group_mood": "any",
            "member_favorite_ids": [["movie:354912"]],
        },
    )
    assert resp.status_code == 200
    deck = resp.json()["deck"]
    assert len(deck) == 10
    forbidden = {"terror", "crimen", "thriller"}
    for item in deck:
        genres_lower = {g.lower() for g in item["genres"]}
        assert genres_lower.isdisjoint(forbidden)


def test_home_feed_and_solo_pick_personalize_with_dna_favorites() -> None:
    # Cold start home feed returns hero + curated rows (no for_you yet)
    cold = client.post(
        "/api/game/home",
        json={"region": "MX", "selected_platforms": ["netflix", "prime", "max", "disney"]},
    )
    assert cold.status_code == 200
    cold_data = cold.json()
    assert cold_data["hero"] is not None
    row_ids = [r["id"] for r in cold_data["rows"]]
    assert "trending" in row_ids
    assert "for_you" not in row_ids

    # With saved favorites -> "for_you" (Afinadas a tu ADN) appears first!
    warm = client.post(
        "/api/game/home",
        json={
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "favorite_title_ids": ["movie:27205", "movie:329865"],
        },
    )
    assert warm.status_code == 200
    warm_rows = [r["id"] for r in warm.json()["rows"]]
    assert warm_rows[0] == "for_you"

    # Solo pick ("Elige por mí") returns 1 title with a tailored reason
    solo = client.post(
        "/api/game/solo-pick",
        json={
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "favorite_title_ids": ["movie:27205"],
        },
    )
    assert solo.status_code == 200
    solo_data = solo.json()
    assert solo_data["item"] is not None
    assert solo_data["item"]["id"] != "movie:27205"
    assert len(solo_data["reason"]) > 10


def _sample_title(
    tid: str,
    title: str,
    *,
    runtime: int = 100,
    genres: list[str] | None = None,
    rating: float = 8.2,
    platforms: list[str] | None = None,
) -> TitleItem:
    return TitleItem(
        id=tid,
        tmdb_id=int(tid.split(":")[1]),
        title=title,
        original_title=title,
        media_type="movie",
        year=2022,
        runtime_minutes=runtime,
        genres=genres or ["Comedia", "Drama"],
        overview=f"Sinopsis de {title}",
        keywords=[],
        director="",
        cast=[],
        mood_tags=["ligera"],
        original_language="es",
        rating=rating,
        poster_url="",
        platforms_mx=platforms or ["netflix", "max"],  # type: ignore[arg-type]
    )


def test_leave_room_reassigns_host_re_evaluates_phase_and_falls_back_to_lobby() -> None:
    # Create a 3-player friends room
    host_res = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "mode": "friends", "selected_platforms": ["netflix", "max"]},
    ).json()
    code = host_res["room"]["code"]
    t_ana = host_res["member_token"]
    ana_id = host_res["member_id"]

    luis_res = client.post(f"/api/game/rooms/{code}/join", json={"name": "Luis"}).json()
    t_luis = luis_res["member_token"]
    sofia_res = client.post(f"/api/game/rooms/{code}/join", json={"name": "Sofía"}).json()
    t_sofia = sofia_res["member_token"]

    deck = client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t_ana}).json()["deck"]
    assert len(deck) == 12

    # Ana marks card 0 as "seen", swipes rest; Luis swipes all; Sofía swipes only 1 card
    for idx, card in enumerate(deck):
        tid = card["id"]
        client.post(
            f"/api/game/rooms/{code}/swipe",
            headers={"X-Room-Token": t_ana},
            json={"title_id": tid, "action": "seen" if idx == 0 else ("yes" if idx in (1, 2) else "no")},
        )
        client.post(
            f"/api/game/rooms/{code}/swipe",
            headers={"X-Room-Token": t_luis},
            json={"title_id": tid, "action": "yes" if idx in (1, 3) else "no"},
        )

    # Host (Ana) leaves -> host reassigned to Luis; Sofía hasn't finished so still swiping
    leave_ana = client.post(f"/api/game/rooms/{code}/leave", headers={"X-Room-Token": t_ana})
    assert leave_ana.status_code == 200
    pub_after_ana = client.get(f"/api/game/rooms/{code}").json()
    assert len(pub_after_ana["members"]) == 2
    assert all(m["id"] != ana_id for m in pub_after_ana["members"])
    assert any(m["is_host"] and m["name"] == "Luis" for m in pub_after_ana["members"])
    assert pub_after_ana["phase"] == "swiping"

    # Now Sofía leaves -> only Luis left -> transitions back to lobby preserving "seen" exclusion!
    leave_sofia = client.post(f"/api/game/rooms/{code}/leave", headers={"X-Room-Token": t_sofia})
    assert leave_sofia.status_code == 200
    pub_after_sofia = client.get(f"/api/game/rooms/{code}").json()
    assert len(pub_after_sofia["members"]) == 1
    assert pub_after_sofia["phase"] == "lobby"
    assert pub_after_sofia["deck"] == []
    assert pub_after_sofia["finalists"] == []
    assert pub_after_sofia["reveal"] is None

    # Last member leaves -> room is deleted -> 404
    assert client.post(f"/api/game/rooms/{code}/leave", headers={"X-Room-Token": t_luis}).status_code == 200
    assert client.get(f"/api/game/rooms/{code}").status_code == 404


def test_leave_room_with_two_remaining_completes_active_phase() -> None:
    host_res = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "mode": "friends", "selected_platforms": ["netflix", "max"]},
    ).json()
    code = host_res["room"]["code"]
    t1 = host_res["member_token"]
    t2 = client.post(f"/api/game/rooms/{code}/join", json={"name": "Luis"}).json()["member_token"]
    t3 = client.post(f"/api/game/rooms/{code}/join", json={"name": "Sofía"}).json()["member_token"]

    deck = client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t1}).json()["deck"]
    for idx, card in enumerate(deck):
        tid = card["id"]
        client.post(f"/api/game/rooms/{code}/swipe", headers={"X-Room-Token": t1}, json={"title_id": tid, "action": "yes" if idx < 2 else "no"})
        client.post(f"/api/game/rooms/{code}/swipe", headers={"X-Room-Token": t2}, json={"title_id": tid, "action": "yes" if idx in (2, 3) else "no"})

    # P3 (Sofía) has not finished swiping and leaves -> P1 and P2 already finished with 0 match -> advances to veto!
    assert client.post(f"/api/game/rooms/{code}/leave", headers={"X-Room-Token": t3}).status_code == 200
    room = client.get(f"/api/game/rooms/{code}").json()
    assert room["phase"] == "veto"


def test_advance_phase_host_only_guards_and_afk_completion() -> None:
    host_res = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "mode": "friends", "selected_platforms": ["netflix", "max"]},
    ).json()
    code = host_res["room"]["code"]
    t_host = host_res["member_token"]
    t_guest = client.post(f"/api/game/rooms/{code}/join", json={"name": "Luis"}).json()["member_token"]
    t_guest2 = client.post(f"/api/game/rooms/{code}/join", json={"name": "Sofía"}).json()["member_token"]

    # Lobby advance rejected with 409
    assert client.post(f"/api/game/rooms/{code}/advance", headers={"X-Room-Token": t_host}).status_code == 409

    deck = client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t_host}).json()["deck"]

    # 0 swipes -> 400
    assert client.post(f"/api/game/rooms/{code}/advance", headers={"X-Room-Token": t_host}).status_code == 400

    # Non-host advance -> 403
    client.post(
        f"/api/game/rooms/{code}/swipe",
        headers={"X-Room-Token": t_host},
        json={"title_id": deck[0]["id"], "action": "yes"},
    )
    assert client.post(f"/api/game/rooms/{code}/advance", headers={"X-Room-Token": t_guest}).status_code == 403

    # Host advances swiping with AFK guests -> enters veto
    adv1 = client.post(f"/api/game/rooms/{code}/advance", headers={"X-Room-Token": t_host})
    assert adv1.status_code == 200
    assert adv1.json()["phase"] == "veto"

    # Host submits veto while guests are AFK, then advances veto -> final_vote
    target = adv1.json()["finalists"][0]["id"]
    client.post(f"/api/game/rooms/{code}/veto", headers={"X-Room-Token": t_host}, json={"title_id": target})
    adv2 = client.post(f"/api/game/rooms/{code}/advance", headers={"X-Room-Token": t_host})
    assert adv2.status_code == 200
    assert adv2.json()["phase"] == "final_vote"

    # In final_vote, 0 votes -> 400
    assert client.post(f"/api/game/rooms/{code}/advance", headers={"X-Room-Token": t_host}).status_code == 400

    # 1 vote cast -> host advances -> reveal!
    survivor = adv2.json()["finalists"][0]["id"]
    client.post(f"/api/game/rooms/{code}/vote", headers={"X-Room-Token": t_guest2}, json={"title_id": survivor})
    adv3 = client.post(f"/api/game/rooms/{code}/advance", headers={"X-Room-Token": t_host})
    assert adv3.status_code == 200
    assert adv3.json()["phase"] == "reveal"
    assert adv3.json()["reveal"]["winner"]["id"] == survivor

    # Reveal advance rejected with 409
    assert client.post(f"/api/game/rooms/{code}/advance", headers={"X-Room-Token": t_host}).status_code == 409


def test_get_member_me_returns_only_caller_secrets_and_enforces_token() -> None:
    host_res = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "mode": "couple", "selected_platforms": ["netflix", "max"]},
    ).json()
    code = host_res["room"]["code"]
    t_ana = host_res["member_token"]
    diego_res = client.post(f"/api/game/rooms/{code}/join", json={"name": "Diego"}).json()
    t_diego = diego_res["member_token"]

    # Missing / wrong token rejected
    assert client.get(f"/api/game/rooms/{code}/me").status_code == 401
    assert client.get(f"/api/game/rooms/{code}/me", headers={"X-Room-Token": "wrong"}).status_code == 403

    # Diego submits a proposal, Ana does not
    client.post(
        f"/api/game/rooms/{code}/propose",
        headers={"X-Room-Token": t_diego},
        json={"title_id": "movie:496243"},
    )
    deck = client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t_ana}).json()["deck"]
    first_id = deck[0]["id"]
    client.post(
        f"/api/game/rooms/{code}/swipe",
        headers={"X-Room-Token": t_ana},
        json={"title_id": first_id, "action": "super_yes"},
    )
    client.post(
        f"/api/game/rooms/{code}/swipe",
        headers={"X-Room-Token": t_diego},
        json={"title_id": first_id, "action": "no"},
    )

    ana_me = client.get(f"/api/game/rooms/{code}/me", headers={"X-Room-Token": t_ana}).json()
    assert ana_me["member_id"] == host_res["member_id"]
    assert ana_me["swipes"] == {first_id: "super_yes"}
    assert ana_me["proposal_title_id"] is None  # Diego's proposal is NOT leaked!

    diego_me = client.get(f"/api/game/rooms/{code}/me", headers={"X-Room-Token": t_diego}).json()
    assert diego_me["member_id"] == diego_res["member_id"]
    assert diego_me["swipes"] == {first_id: "no"}
    assert diego_me["proposal_title_id"] == "movie:496243"


def test_phase_guards_duplicate_start_skip_rescue_and_neutral_deck_reasons() -> None:
    host_res = client.post(
        "/api/game/rooms",
        json={
            "host_name": "Ana",
            "mode": "couple",
            "selected_platforms": ["netflix", "max"],
            "group_mood": "light",
        },
    ).json()
    code = host_res["room"]["code"]
    t_ana = host_res["member_token"]
    t_diego = client.post(f"/api/game/rooms/{code}/join", json={"name": "Diego"}).json()["member_token"]

    # Diego submits secret proposal
    client.post(
        f"/api/game/rooms/{code}/propose",
        headers={"X-Room-Token": t_diego},
        json={"title_id": "movie:496243"},
    )

    started = client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t_ana}).json()
    assert started["phase"] == "swiping"
    # Neutral deck_reasons populated for all cards and NEVER leaks proposal provenance
    assert len(started["deck_reasons"]) == len(started["deck"])
    for tid, reason in started["deck_reasons"].items():
        assert "propuesta" not in reason.lower()
        assert "secreta" not in reason.lower()
        assert "diego" not in reason.lower()
        assert "min" in reason
        assert tid

    # Duplicate /start -> 409
    assert client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t_ana}).status_code == 409

    # /skip-rescue while in swiping -> 409
    assert client.post(f"/api/game/rooms/{code}/skip-rescue", headers={"X-Room-Token": t_ana}).status_code == 409

    # Swipe with 0 matches -> enters rescue, merges rescue deck_reasons
    deck = started["deck"]
    last = None
    for idx, card in enumerate(deck):
        client.post(
            f"/api/game/rooms/{code}/swipe",
            headers={"X-Room-Token": t_ana},
            json={"title_id": card["id"], "action": "yes" if idx < 4 else "no"},
        )
        last = client.post(
            f"/api/game/rooms/{code}/swipe",
            headers={"X-Room-Token": t_diego},
            json={"title_id": card["id"], "action": "no" if idx < 4 else "yes"},
        ).json()
    assert last is not None and last["phase"] == "rescue"
    for card in last["deck"]:
        assert card["id"] in last["deck_reasons"]
        assert "min" in last["deck_reasons"][card["id"]]

    # /skip-rescue while in rescue -> 200 -> final_vote
    skipped = client.post(f"/api/game/rooms/{code}/skip-rescue", headers={"X-Room-Token": t_ana})
    assert skipped.status_code == 200
    assert skipped.json()["phase"] == "final_vote"


async def test_concurrent_final_swipes_do_not_double_trigger_rescue() -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://testserver",
    ) as ac:
        host_res = (
            await ac.post(
                "/api/game/rooms",
                json={"host_name": "Ana", "mode": "couple", "selected_platforms": ["netflix", "max"]},
            )
        ).json()
        code = host_res["room"]["code"]
        t1 = host_res["member_token"]
        t2 = (await ac.post(f"/api/game/rooms/{code}/join", json={"name": "Diego"})).json()["member_token"]

        deck = (await ac.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t1})).json()["deck"]
        for idx, card in enumerate(deck[:-1]):
            await ac.post(
                f"/api/game/rooms/{code}/swipe",
                headers={"X-Room-Token": t1},
                json={"title_id": card["id"], "action": "yes" if idx < 4 else "no"},
            )
            await ac.post(
                f"/api/game/rooms/{code}/swipe",
                headers={"X-Room-Token": t2},
                json={"title_id": card["id"], "action": "no" if idx < 4 else "yes"},
            )

        last_id = deck[-1]["id"]
        r1, r2 = await asyncio.gather(
            ac.post(
                f"/api/game/rooms/{code}/swipe",
                headers={"X-Room-Token": t1},
                json={"title_id": last_id, "action": "no"},
            ),
            ac.post(
                f"/api/game/rooms/{code}/swipe",
                headers={"X-Room-Token": t2},
                json={"title_id": last_id, "action": "yes"},
            ),
        )
        assert r1.status_code == 200
        assert r2.status_code == 200
        final_pub = (await ac.get(f"/api/game/rooms/{code}")).json()
        assert final_pub["phase"] == "rescue"
        assert len(final_pub["deck"]) == 6


def test_fair_veto_tiebreak_uses_secrets_choice_across_tied_finalists() -> None:
    host_res = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "mode": "friends", "selected_platforms": ["netflix", "max"]},
    ).json()
    code = host_res["room"]["code"]
    t1 = host_res["member_token"]
    t2 = client.post(f"/api/game/rooms/{code}/join", json={"name": "Luis"}).json()["member_token"]
    t3 = client.post(f"/api/game/rooms/{code}/join", json={"name": "Sofía"}).json()["member_token"]

    deck = client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t1}).json()["deck"]
    state = None
    for idx, card in enumerate(deck):
        tid = card["id"]
        client.post(f"/api/game/rooms/{code}/swipe", headers={"X-Room-Token": t1}, json={"title_id": tid, "action": "yes" if idx in (0, 1) else "no"})
        client.post(f"/api/game/rooms/{code}/swipe", headers={"X-Room-Token": t2}, json={"title_id": tid, "action": "yes" if idx in (1, 2) else "no"})
        state = client.post(f"/api/game/rooms/{code}/swipe", headers={"X-Room-Token": t3}, json={"title_id": tid, "action": "yes" if idx in (0, 2) else "no"}).json()
    assert state is not None and state["phase"] == "veto"
    f0, f1, f2 = [f["id"] for f in state["finalists"]]

    client.post(f"/api/game/rooms/{code}/veto", headers={"X-Room-Token": t1}, json={"title_id": f0})
    client.post(f"/api/game/rooms/{code}/veto", headers={"X-Room-Token": t2}, json={"title_id": f1})

    # Force secrets.choice to pick f2 (the last tied finalist, which Counter.most_common(1) would never pick)
    def pick_last(seq: list[Any]) -> Any:
        return seq[-1]

    with patch("app.services.game_rooms.secrets.choice", side_effect=pick_last):
        after_veto = client.post(
            f"/api/game/rooms/{code}/veto",
            headers={"X-Room-Token": t3},
            json={"title_id": f2},
        ).json()

    assert after_veto["phase"] == "final_vote"
    assert {f["id"] for f in after_veto["finalists"]} == {f0, f1}


def test_max_runtime_minutes_prioritization_and_deterministic_backfill() -> None:
    engine = EmbeddingEngine(encoder_fn=_deterministic_encoder)
    short_items = [_sample_title(f"movie:{100 + i}", f"Short {i}", runtime=92, rating=8.0) for i in range(4)]
    long_items = [_sample_title(f"movie:{200 + i}", f"Long {i}", runtime=165, rating=8.9 - i * 0.1) for i in range(6)]

    res = build_shared_deck(
        mode="couple",
        region="MX",
        selected_platforms=["netflix"],
        media_type_filter="all",
        group_mood="light",
        candidates=[*short_items, *long_items],
        member_favorites=[],
        proposals=[],
        excluded_ids=set(),
        engine=engine,
        max_runtime_minutes=105,
    )
    assert len(res.deck) == 8
    # All 4 short items must be included first, backfilled by 4 highest-scoring long items
    short_ids = {it.id for it in short_items}
    assert short_ids.issubset({it.id for it in res.deck})
    assert all("min" in res.deck_reasons[it.id] for it in res.deck)

    rescue_res = build_rescue_deck(
        mode="couple",
        region="MX",
        selected_platforms=["netflix"],
        media_type_filter="all",
        group_mood="light",
        candidates=[*short_items[:2], *long_items],
        resolved_deck_items={},
        member_favorites=[],
        swipes_by_member=[{}, {}],
        excluded_ids=set(),
        engine=engine,
        size=6,
        max_runtime_minutes=105,
    )
    assert len(rescue_res.deck) == 6
    assert {it.id for it in short_items[:2]}.issubset({it.id for it in rescue_res.deck})

    # API validation: max_runtime_minutes bounds & extra="forbid"
    assert (
        client.post(
            "/api/game/deck",
            json={
                "mode": "couple",
                "selected_platforms": ["netflix"],
                "max_runtime_minutes": 105,
                "member_favorite_ids": [["movie:27205"]],
            },
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/game/deck",
            json={"mode": "couple", "selected_platforms": ["netflix"], "max_runtime_minutes": 30},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/game/deck",
            json={"mode": "couple", "selected_platforms": ["netflix"], "unknown_field": 1},
        ).status_code
        == 422
    )


def test_seen_exclusions_persist_across_finalize_and_restart_lobby() -> None:
    host_res = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "mode": "couple", "selected_platforms": ["netflix", "max"]},
    ).json()
    code = host_res["room"]["code"]
    t1 = host_res["member_token"]
    t2 = client.post(f"/api/game/rooms/{code}/join", json={"name": "Diego"}).json()["member_token"]

    deck1 = client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t1}).json()["deck"]
    seen_id = deck1[0]["id"]
    match_id = deck1[1]["id"]

    # Ana marks card 0 as "seen" (even if Diego swipes "yes", it must NEVER match)
    client.post(f"/api/game/rooms/{code}/swipe", headers={"X-Room-Token": t1}, json={"title_id": seen_id, "action": "seen"})
    s_after = client.post(f"/api/game/rooms/{code}/swipe", headers={"X-Room-Token": t2}, json={"title_id": seen_id, "action": "yes"}).json()
    assert s_after["phase"] == "swiping"

    # Match on card 1 -> accept -> restart lobby
    client.post(f"/api/game/rooms/{code}/swipe", headers={"X-Room-Token": t1}, json={"title_id": match_id, "action": "yes"})
    client.post(f"/api/game/rooms/{code}/swipe", headers={"X-Room-Token": t2}, json={"title_id": match_id, "action": "yes"})
    client.post(f"/api/game/rooms/{code}/match-action", headers={"X-Room-Token": t1}, json={"action": "accept"})
    restarted = client.post(f"/api/game/rooms/{code}/restart", headers={"X-Room-Token": t1}).json()
    assert restarted["phase"] == "lobby"

    # Round 2 deck must exclude BOTH previous winner AND seen_id!
    deck2 = client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t1}).json()["deck"]
    deck2_ids = {c["id"] for c in deck2}
    assert seen_id not in deck2_ids
    assert match_id not in deck2_ids

    # /api/game/finalize also excludes "seen" titles from finalists and returns deck_reasons
    fin = client.post(
        "/api/game/finalize",
        json={
            "mode": "friends",
            "region": "MX",
            "selected_platforms": ["netflix", "max"],
            "members": [
                {"name": "Ana", "swipes": {seen_id: "seen", match_id: "yes"}},
                {"name": "Luis", "swipes": {seen_id: "yes", match_id: "yes"}},
            ],
            "deck_title_ids": [c["id"] for c in deck1],
            "excluded_title_ids": [],
            "max_runtime_minutes": 135,
        },
    )
    assert fin.status_code == 200
    fin_data = fin.json()
    finalist_ids = {f["id"] for f in fin_data["finalists"]}
    assert seen_id not in finalist_ids
    assert all(fid in fin_data["deck_reasons"] for fid in finalist_ids)


async def test_restart_during_inflight_final_swipe_does_not_overwrite_lobby(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://testserver",
    ) as ac:
        host_res = (
            await ac.post(
                "/api/game/rooms",
                json={"host_name": "Ana", "mode": "couple", "selected_platforms": ["netflix", "max"]},
            )
        ).json()
        code = host_res["room"]["code"]
        t1 = host_res["member_token"]
        t2 = (await ac.post(f"/api/game/rooms/{code}/join", json={"name": "Diego"})).json()["member_token"]

        deck = (await ac.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t1})).json()["deck"]
        for idx, card in enumerate(deck[:-1]):
            await ac.post(
                f"/api/game/rooms/{code}/swipe",
                headers={"X-Room-Token": t1},
                json={"title_id": card["id"], "action": "yes" if idx < 4 else "no"},
            )
            await ac.post(
                f"/api/game/rooms/{code}/swipe",
                headers={"X-Room-Token": t2},
                json={"title_id": card["id"], "action": "no" if idx < 4 else "yes"},
            )
        await ac.post(
            f"/api/game/rooms/{code}/swipe",
            headers={"X-Room-Token": t1},
            json={"title_id": deck[-1]["id"], "action": "no"},
        )

        orig_get_pool = app_main.catalog_client.get_candidate_pool
        entered_pool = asyncio.Event()

        async def slow_get_pool(*args: Any, **kwargs: Any) -> Any:
            entered_pool.set()
            await asyncio.sleep(0.05)
            return await orig_get_pool(*args, **kwargs)

        monkeypatch.setattr(app_main.catalog_client, "get_candidate_pool", slow_get_pool)

        async def final_swipe() -> httpx.Response:
            return await ac.post(
                f"/api/game/rooms/{code}/swipe",
                headers={"X-Room-Token": t2},
                json={"title_id": deck[-1]["id"], "action": "yes"},
            )

        async def restart_mid_flight() -> httpx.Response:
            await entered_pool.wait()
            return await ac.post(f"/api/game/rooms/{code}/restart", headers={"X-Room-Token": t1})

        await asyncio.gather(final_swipe(), restart_mid_flight())
        pub = (await ac.get(f"/api/game/rooms/{code}")).json()
        # Restart must not be overwritten into a rescue/final phase with empty swipes
        assert pub["phase"] == "lobby"
        assert pub["deck"] == []


def test_all_seen_with_zero_remaining_candidates_does_not_deadlock_in_final_vote() -> None:
    import sqlite3
    from pathlib import Path

    db_path = Path(__file__).resolve().parent.parent / "app" / "data" / "catalog.db"
    with sqlite3.connect(f"file:{db_path.as_posix()}?mode=ro", uri=True) as conn:
        mubi_tv = [
            r[0]
            for r in conn.execute(
                "SELECT id FROM titles WHERE media_type='tv' AND platforms_json LIKE '%\"mubi\"%'"
            ).fetchall()
        ]
    assert len(mubi_tv) >= 4

    rm = client.post(
        "/api/game/rooms",
        json={
            "host_name": "Ana",
            "mode": "couple",
            "region": "ES",
            "selected_platforms": ["mubi"],
            "media_type_filter": "tv",
            "excluded_title_ids": mubi_tv[4:104],
        },
    ).json()
    code, t1 = rm["room"]["code"], rm["member_token"]
    client.post(f"/api/game/rooms/{code}/join", json={"name": "Luis"})
    deck = client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t1}).json()["deck"]

    state: dict[str, Any] = {}
    for card in deck:
        state = client.post(
            f"/api/game/rooms/{code}/swipe",
            headers={"X-Room-Token": t1},
            json={"title_id": card["id"], "action": "seen"},
        ).json()
        if state["phase"] != "swiping":
            break

    if state.get("phase") == "rescue":
        for card in state["deck"]:
            state = client.post(
                f"/api/game/rooms/{code}/swipe",
                headers={"X-Room-Token": t1},
                json={"title_id": card["id"], "action": "seen"},
            ).json()
            if state["phase"] != "rescue":
                break

    assert not (state.get("phase") == "final_vote" and len(state.get("finalists", [])) == 0)


def test_room_op_locks_do_not_leak_on_404_or_leave() -> None:
    app_main.app.state.game_store._room_op_locks.clear()
    app_main.app.state.game_store._room_op_lock_refs.clear()

    # 404 requests against random valid 6-char codes must not retain orphaned op locks
    for suffix in ("AA", "BB", "CC", "DD", "EE"):
        code = f"ZZ99{suffix}"
        resp = client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": "fake"})
        assert resp.status_code == 404
        resp_r = client.post(f"/api/game/rooms/{code}/restart", headers={"X-Room-Token": "fake"})
        assert resp_r.status_code == 404

    assert len(app_main.app.state.game_store._room_op_locks) == 0
    assert len(app_main.app.state.game_store._room_op_lock_refs) == 0

    # Create room, swipe/leave until empty -> lock is pruned cleanly
    host_res = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "mode": "couple", "selected_platforms": ["netflix"]},
    ).json()
    code = host_res["room"]["code"]
    token = host_res["member_token"]
    assert client.post(f"/api/game/rooms/{code}/leave", headers={"X-Room-Token": token}).status_code == 200
    assert code not in app_main.app.state.game_store._room_op_locks
    assert len(app_main.app.state.game_store._room_op_locks) == 0


def test_home_feed_and_solo_pick_support_mood_media_type_heroes_and_starter_picks() -> None:
    cold = client.post(
        "/api/game/home",
        json={
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "mood": "tense",
            "media_type_filter": "tv",
        },
    )
    assert cold.status_code == 200
    cold_data = cold.json()
    assert 1 <= len(cold_data["heroes"]) <= 5
    assert cold_data["hero"]["id"] == cold_data["heroes"][0]["id"]
    assert len(cold_data["dna_starter_picks"]) >= 1
    assert all(it["media_type"] == "tv" for it in cold_data["heroes"])
    row_ids = [r["id"] for r in cold_data["rows"]]
    assert "mood_tense" in row_ids
    assert "trending" in row_ids
    assert "short_tonight" not in row_ids
    for row in cold_data["rows"]:
        assert all(it["media_type"] == "tv" for it in row["items"])

    solo = client.post(
        "/api/game/solo-pick",
        json={
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "mood": "light",
            "media_type_filter": "movie",
        },
    )
    assert solo.status_code == 200
    solo_data = solo.json()
    assert solo_data["item"] is not None
    assert solo_data["item"]["media_type"] == "movie"
    assert "ligera" in solo_data["reason"].lower()


def test_leave_room_during_reveal_keeps_winner_for_remaining_player() -> None:
    host_res = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "mode": "couple", "selected_platforms": ["netflix", "max"]},
    ).json()
    code = host_res["room"]["code"]
    t1 = host_res["member_token"]
    t2 = client.post(f"/api/game/rooms/{code}/join", json={"name": "Diego"}).json()["member_token"]

    deck = client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t1}).json()["deck"]
    match_id = deck[0]["id"]
    client.post(f"/api/game/rooms/{code}/swipe", headers={"X-Room-Token": t1}, json={"title_id": match_id, "action": "yes"})
    client.post(f"/api/game/rooms/{code}/swipe", headers={"X-Room-Token": t2}, json={"title_id": match_id, "action": "yes"})
    rev = client.post(f"/api/game/rooms/{code}/match-action", headers={"X-Room-Token": t1}, json={"action": "accept"}).json()
    assert rev["phase"] == "reveal"
    assert rev["version"] > 1

    # One player closes tab / leaves during reveal -> remaining player keeps winner card!
    assert client.post(f"/api/game/rooms/{code}/leave", headers={"X-Room-Token": t2}).status_code == 200
    after = client.get(f"/api/game/rooms/{code}").json()
    assert after["phase"] == "reveal"
    assert after["reveal"]["winner"]["id"] == match_id


def test_pinned_watchlist_titles_included_and_seed_not_truncated_with_three_favorites() -> None:
    pinned_ids = ["movie:27205", "movie:329865"]
    deck_resp = client.post(
        "/api/game/deck",
        json={
            "mode": "couple",
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "member_favorite_ids": [["movie:27205"]],
            "pinned_title_ids": pinned_ids,
        },
    )
    assert deck_resp.status_code == 200
    deck_ids = {it["id"] for it in deck_resp.json()["deck"]}
    assert set(pinned_ids).issubset(deck_ids)

    host_res = client.post(
        "/api/game/rooms",
        json={
            "host_name": "Ana",
            "mode": "couple",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "favorite_title_ids": ["movie:157336", "movie:496243", "movie:155"],
            "seed_title_id": "movie:27205",
            "pinned_title_ids": ["movie:329865"],
        },
    ).json()
    code, t1 = host_res["room"]["code"], host_res["member_token"]
    client.post(f"/api/game/rooms/{code}/join", json={"name": "Diego"})
    started = client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t1}).json()
    assert "movie:329865" in {c["id"] for c in started["deck"]}


def test_solo_mode_deck_super_yes_finalize_rescue_and_room_rejection() -> None:
    # 1. Solo deck returns 8 cards
    deck_resp = client.post(
        "/api/game/deck",
        json={
            "mode": "solo",
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "group_mood": "light",
            "member_favorite_ids": [["movie:27205"]],
        },
    )
    assert deck_resp.status_code == 200
    deck_data = deck_resp.json()
    assert deck_data["mode"] == "solo"
    assert len(deck_data["deck"]) == 8
    deck_ids = [c["id"] for c in deck_data["deck"]]

    # 2. Super-Yes triggers instant solo match with tailored solo insights
    fin_super = client.post(
        "/api/game/finalize",
        json={
            "mode": "solo",
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "group_mood": "light",
            "members": [
                {
                    "name": "Tú",
                    "favorite_title_ids": ["movie:27205"],
                    "swipes": {deck_ids[0]: "super_yes"},
                }
            ],
            "deck_title_ids": deck_ids,
        },
    )
    assert fin_super.status_code == 200
    super_data = fin_super.json()
    assert super_data["match_title_ids"] == [deck_ids[0]]
    assert super_data["compatibility_pct"] is None
    assert any(ins["kind"] == "super_yes" for ins in super_data["insights"])

    # 3. Multiple "yes" swipes go to Final of 3 (no auto-match) so user can pick or spin roulette
    fin_multi = client.post(
        "/api/game/finalize",
        json={
            "mode": "solo",
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "members": [
                {
                    "name": "Tú",
                    "favorite_title_ids": [],
                    "swipes": {
                        deck_ids[0]: "yes",
                        deck_ids[1]: "yes",
                        deck_ids[2]: "no",
                    },
                }
            ],
            "deck_title_ids": deck_ids,
        },
    )
    assert fin_multi.status_code == 200
    multi_data = fin_multi.json()
    assert multi_data["match_title_ids"] == []
    assert len(multi_data["finalists"]) == 2
    assert {it["id"] for it in multi_data["finalists"]} == {deck_ids[0], deck_ids[1]}

    # 4. Solo rescue deck returns up to 6 fresh unseen cards when user rejects all
    rescue_resp = client.post(
        "/api/game/rescue",
        json={
            "mode": "solo",
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "members": [
                {
                    "name": "Tú",
                    "favorite_title_ids": [],
                    "swipes": {tid: "no" for tid in deck_ids},
                }
            ],
            "shown_title_ids": deck_ids,
        },
    )
    assert rescue_resp.status_code == 200
    rescue_deck = rescue_resp.json()["deck"]
    assert 1 <= len(rescue_deck) <= 6
    assert not (set(deck_ids) & {c["id"] for c in rescue_deck})

    # 5. Multi-device room creation rejects solo mode
    room_resp = client.post(
        "/api/game/rooms",
        json={"host_name": "Tú", "mode": "solo"},
    )
    assert room_resp.status_code == 422


def test_rescue_excludes_favorites_and_swiped_and_solo_zero_like_insight() -> None:
    fav_id = "movie:27205"
    deck_resp = client.post(
        "/api/game/deck",
        json={
            "mode": "solo",
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "member_favorite_ids": [[fav_id]],
        },
    )
    assert deck_resp.status_code == 200
    deck_ids = [c["id"] for c in deck_resp.json()["deck"]]

    # Rescue with favorite_title_ids + all swiped "no" must exclude fav AND swiped IDs
    rescue_resp = client.post(
        "/api/game/rescue",
        json={
            "mode": "solo",
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "members": [
                {
                    "name": "Tú",
                    "favorite_title_ids": [fav_id],
                    "swipes": {tid: "no" for tid in deck_ids},
                }
            ],
            "shown_title_ids": [],
        },
    )
    assert rescue_resp.status_code == 200
    rescue_ids = {c["id"] for c in rescue_resp.json()["deck"]}
    assert fav_id not in rescue_ids
    assert not (set(deck_ids) & rescue_ids)

    # Zero-favorite, zero-like rescue also succeeds (exercises negative-centroid repulsion)
    rescue_neg = client.post(
        "/api/game/rescue",
        json={
            "mode": "solo",
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "members": [
                {
                    "name": "Tú",
                    "favorite_title_ids": [],
                    "swipes": {tid: "no" for tid in deck_ids},
                }
            ],
            "shown_title_ids": deck_ids,
        },
    )
    assert rescue_neg.status_code == 200
    assert 1 <= len(rescue_neg.json()["deck"]) <= 6

    # Solo 0-like finalize returns "Noche exigente" (not "Elegiste 0 de ...")
    fin_zero = client.post(
        "/api/game/finalize",
        json={
            "mode": "solo",
            "region": "ES",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "members": [
                {
                    "name": "Tú",
                    "favorite_title_ids": [fav_id],
                    "swipes": {tid: "no" for tid in deck_ids},
                }
            ],
            "deck_title_ids": deck_ids,
        },
    )
    assert fin_zero.status_code == 200
    zero_data = fin_zero.json()
    assert any(ins["headline"] == "Noche exigente" for ins in zero_data["insights"])
    assert not any("Elegiste 0 de" in ins["detail"] for ins in zero_data["insights"])
    # ES regional normalization strips "vix" from finalists
    for item in zero_data["finalists"]:
        assert "vix" not in item["platforms_mx"]
        assert item["id"] != fav_id


def test_room_rescue_and_final_transitions_bump_version() -> None:
    store = app_main.app.state.game_store
    host_res = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "mode": "couple", "selected_platforms": ["netflix", "prime", "max", "disney"]},
    ).json()
    code, t1 = host_res["room"]["code"], host_res["member_token"]
    t2 = client.post(f"/api/game/rooms/{code}/join", json={"name": "Diego"}).json()["member_token"]
    started = client.post(f"/api/game/rooms/{code}/start", headers={"X-Room-Token": t1}).json()
    deck = started["deck"]
    # Both swipe "no" on all cards except last one for t1 -> triggers rescue on final swipe
    for card in deck:
        client.post(f"/api/game/rooms/{code}/swipe", headers={"X-Room-Token": t1}, json={"title_id": card["id"], "action": "no"})
    for card in deck[:-1]:
        client.post(f"/api/game/rooms/{code}/swipe", headers={"X-Room-Token": t2}, json={"title_id": card["id"], "action": "no"})

    before_last = client.get(f"/api/game/rooms/{code}").json()
    last_resp = client.post(
        f"/api/game/rooms/{code}/swipe",
        headers={"X-Room-Token": t2},
        json={"title_id": deck[-1]["id"], "action": "no"},
    )
    assert last_resp.status_code == 200
    rescue_room = last_resp.json()
    assert rescue_room["phase"] == "rescue"
    assert rescue_room["version"] > before_last["version"]

    # Skip rescue -> final_vote must strictly increment version
    skip_resp = client.post(f"/api/game/rooms/{code}/skip-rescue", headers={"X-Room-Token": t1})
    assert skip_resp.status_code == 200
    final_room = skip_resp.json()
    assert final_room["phase"] == "final_vote"
    assert final_room["version"] > rescue_room["version"]
    assert store is not None


def test_embedding_engine_precomputed_lookup_does_not_block_on_model_lock() -> None:
    import threading

    import numpy as np

    engine = EmbeddingEngine(precomputed_path=None)
    sample = TitleItem(
        id="movie:999999",
        tmdb_id=999999,
        title="Test Film",
        media_type="movie",
        year=2024,
        runtime_minutes=100,
        genres=["Drama"],
        overview="Overview",
        rating=8.0,
        platforms_mx=["netflix"],
    )
    engine._precomputed_vectors = np.array([[1.0, 0.0]], dtype=np.float16)
    engine._precomputed_index = {sample.id: 0}

    # Hold _model_lock in this thread; precomputed embed_titles must still finish immediately
    with engine._model_lock:
        result: dict[str, Any] = {}

        def _worker() -> None:
            result["vecs"] = engine.embed_titles([sample])

        t = threading.Thread(target=_worker)
        t.start()
        t.join(timeout=1.0)
        assert not t.is_alive()
        assert sample.id in result["vecs"]


def test_ws_idle_timeout_does_not_close_with_1008() -> None:
    store = app_main.app.state.game_store
    host_res = client.post(
        "/api/game/rooms",
        json={"host_name": "Ana", "mode": "couple", "selected_platforms": ["netflix", "max"]},
    ).json()
    code = host_res["room"]["code"]
    token = host_res["member_token"]
    ticket = client.post(
        f"/api/game/rooms/{code}/ws-ticket",
        headers={"X-Room-Token": token},
    ).json()["ticket"]

    async def _timeout_wait(coro: Any, timeout: float | None = None) -> Any:
        if hasattr(coro, "close"):
            coro.close()
        raise TimeoutError("simulated idle timeout")

    with (
        patch("app.routers.game.asyncio.wait_for", side_effect=_timeout_wait),
        client.websocket_connect(f"/api/game/rooms/{code}/ws?ticket={ticket}") as ws,
    ):
        snapshot = ws.receive_json()
        assert snapshot["code"] == code
        # Room must remain valid after idle timeout (no 1008 eviction)
        assert store is not None
    after = client.get(f"/api/game/rooms/{code}")
    assert after.status_code == 200


def test_serverless_embedding_fallback_without_sentence_transformers() -> None:
    import builtins

    real_import = builtins.__import__

    def _block_st(name: str, *args: Any, **kwargs: Any) -> Any:
        if name == "sentence_transformers" or name.startswith("sentence_transformers."):
            raise ModuleNotFoundError("No module named 'sentence_transformers'")
        return real_import(name, *args, **kwargs)

    # Fresh engine with real precomputed catalog vectors and NO sentence_transformers
    fallback_engine = EmbeddingEngine()
    live_fav = TitleItem(
        id="movie:9990001",
        tmdb_id=9990001,
        title="Película en vivo TMDB",
        media_type="movie",
        year=2026,
        runtime_minutes=110,
        genres=["Ciencia ficción", "Drama"],
        overview="Una historia original recién estrenada en streaming.",
        rating=8.1,
        platforms_mx=["netflix"],
    )

    with patch("builtins.__import__", side_effect=_block_st):
        title_vecs = fallback_engine.embed_titles([live_fav])
        assert live_fav.id in title_vecs
        assert title_vecs[live_fav.id].shape == (384,)
        mood_vec = fallback_engine.embed_text("Vibra ligera y divertida con comedia")
        assert mood_vec.shape == (384,)

    with (
        patch("builtins.__import__", side_effect=_block_st),
        patch.object(app_main, "embedding_engine", fallback_engine),
    ):
        # Also replace router's captured engine reference via direct call test
        home_resp = client.post(
            "/api/game/home",
            json={
                "region": "MX",
                "selected_platforms": ["netflix", "prime", "max", "disney"],
                "favorite_title_ids": ["movie:27205"],
                "excluded_title_ids": [],
                "mood": "light",
                "media_type_filter": "all",
            },
        )
        assert home_resp.status_code == 200
        assert home_resp.json()["hero"] is not None

        pick_resp = client.post(
            "/api/game/solo-pick",
            json={
                "region": "MX",
                "selected_platforms": ["netflix", "prime", "max", "disney"],
                "favorite_title_ids": ["movie:27205"],
                "excluded_title_ids": [],
                "mood": "tense",
                "media_type_filter": "all",
            },
        )
        assert pick_resp.status_code == 200
        assert pick_resp.json()["item"] is not None

        for mode, favs in [
            ("solo", [["movie:27205"]]),
            ("couple", [["movie:27205"], ["movie:329865"]]),
            ("friends", [["movie:27205"], ["movie:329865"], ["movie:496243"]]),
        ]:
            deck_resp = client.post(
                "/api/game/deck",
                json={
                    "mode": mode,
                    "region": "MX",
                    "selected_platforms": ["netflix", "prime", "max", "disney"],
                    "media_type_filter": "all",
                    "group_mood": "light",
                    "member_favorite_ids": favs,
                    "proposal_title_ids": [],
                    "excluded_title_ids": [],
                },
            )
            assert deck_resp.status_code == 200
            assert len(deck_resp.json()["deck"]) > 0


def test_deck_requires_favorites_without_seed_or_pinned_returns_422() -> None:
    solo_empty = client.post(
        "/api/game/deck",
        json={
            "mode": "solo",
            "region": "MX",
            "selected_platforms": ["netflix"],
            "member_favorite_ids": [[]],
        },
    )
    assert solo_empty.status_code == 422
    assert "favorito" in solo_empty.json()["errors"][0]["message"].lower()

    couple_missing = client.post(
        "/api/game/deck",
        json={
            "mode": "couple",
            "region": "MX",
            "selected_platforms": ["netflix"],
            "member_favorite_ids": [["movie:27205"], []],
        },
    )
    assert couple_missing.status_code == 422
    assert "Persona 2" in couple_missing.json()["errors"][0]["message"]

    friends_missing = client.post(
        "/api/game/deck",
        json={
            "mode": "friends",
            "region": "MX",
            "selected_platforms": ["netflix"],
            "member_favorite_ids": [["movie:27205"], [], ["movie:329865"]],
        },
    )
    assert friends_missing.status_code == 422
    assert "Persona 2" in friends_missing.json()["errors"][0]["message"]

    # Seed title bypasses favorite requirement
    with_seed = client.post(
        "/api/game/deck",
        json={
            "mode": "solo",
            "region": "MX",
            "selected_platforms": ["netflix", "prime", "max", "disney"],
            "member_favorite_ids": [[]],
            "seed_title_id": "movie:27205",
        },
    )
    assert with_seed.status_code == 200


def test_finalize_and_rescue_accept_four_favorites_and_humanize_pydantic_errors() -> None:
    """Completing Solo, Pareja, and Amigos 3 with 4+ favorites succeeds; >12 returns Spanish 422."""
    client = TestClient(app)
    four_favs = ["movie:27205", "movie:329865", "movie:157336", "movie:155"]
    platforms = ["netflix", "prime", "max", "disney"]

    for mode, member_favs in [
        ("solo", [four_favs]),
        ("couple", [four_favs, ["movie:324857", "movie:354912", "movie:496243", "movie:603"]]),
        (
            "friends",
            [
                four_favs,
                ["movie:324857"],
                ["movie:354912"],
            ],
        ),
    ]:
        deck_res = client.post(
            "/api/game/deck",
            json={
                "mode": mode,
                "region": "MX",
                "selected_platforms": platforms,
                "member_favorite_ids": member_favs,
            },
        )
        assert deck_res.status_code == 200
        deck_ids = [item["id"] for item in deck_res.json()["deck"]]
        assert len(deck_ids) >= 3

        members_payload = [
            {
                "name": f"Persona {idx + 1}",
                "favorite_title_ids": favs,
                "swipes": {
                    deck_ids[0]: "yes",
                    deck_ids[1]: "yes",
                    **{tid: "no" for tid in deck_ids[2:]},
                },
            }
            for idx, favs in enumerate(member_favs)
        ]

        fin_res = client.post(
            "/api/game/finalize",
            json={
                "mode": mode,
                "region": "MX",
                "selected_platforms": platforms,
                "members": members_payload,
                "deck_title_ids": deck_ids,
            },
        )
        assert fin_res.status_code == 200, f"{mode} finalize failed: {fin_res.text}"
        fin_data = fin_res.json()
        assert len(fin_data["finalists"]) >= 1
        if mode != "solo":
            assert deck_ids[0] in fin_data["match_title_ids"]

    # Rescue endpoint also accepts 4 favorites without 422
    rescue_res = client.post(
        "/api/game/rescue",
        json={
            "mode": "solo",
            "region": "MX",
            "selected_platforms": platforms,
            "members": [
                {
                    "name": "Tú",
                    "favorite_title_ids": four_favs,
                    "swipes": {"movie:27205": "no"},
                }
            ],
            "shown_title_ids": ["movie:27205"],
        },
    )
    assert rescue_res.status_code == 200

    # Exceeding MAX_FAVORITE_TITLES (13 items) must return Spanish message, never raw Pydantic English
    too_many = [f"movie:{1000 + i}" for i in range(13)]
    over_limit = client.post(
        "/api/game/finalize",
        json={
            "mode": "solo",
            "region": "MX",
            "selected_platforms": platforms,
            "members": [
                {
                    "name": "Tú",
                    "favorite_title_ids": too_many,
                    "swipes": {"movie:27205": "yes"},
                }
            ],
            "deck_title_ids": ["movie:27205"],
        },
    )
    assert over_limit.status_code == 422
    err_msg = over_limit.json()["errors"][0]["message"]
    assert "List should have" not in err_msg
    assert "máximo 12" in err_msg.lower()
