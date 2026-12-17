import json

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app import main as app_main
from app.services.embeddings import EmbeddingEngine
from tests.test_recommender import _deterministic_encoder

app_main.embedding_engine = EmbeddingEngine(encoder_fn=_deterministic_encoder)
client = TestClient(app_main.app, raise_server_exceptions=False)


@pytest.fixture(autouse=True)
def _reset_state() -> None:
    app_main.app.state.rate_limiter.reset()
    app_main.app.state.room_store.reset()


def test_room_lifecycle_multi_device_sync_voting_dismiss_and_roulette() -> None:
    # Host creates a room
    create_resp = client.post(
        "/api/rooms",
        json={
            "host_name": "Ana",
            "region": "CO",
            "selected_platforms": ["netflix", "prime", "max", "disney", "apple_tv"],
            "media_type_filter": "all",
            "group_mood": "light",
        },
    )
    assert create_resp.status_code == 200
    assert create_resp.headers.get("cache-control") == "no-store"
    host_session = create_resp.json()
    code = host_session["room"]["code"]
    host_token = host_session["member_token"]
    assert len(code) == 6
    assert host_session["room"]["region"] == "CO"
    assert host_session["room"]["group_mood"] == "light"

    # Public room snapshot never leaks member tokens
    pub_resp = client.get(f"/api/rooms/{code}")
    assert pub_resp.status_code == 200
    assert host_token not in json.dumps(pub_resp.json())
    assert "token" not in json.dumps(pub_resp.json())

    # Second device joins
    join_resp = client.post(f"/api/rooms/{code}/join", json={"name": "Diego"})
    assert join_resp.status_code == 200
    guest_session = join_resp.json()
    guest_token = guest_session["member_token"]
    assert guest_token != host_token
    assert len(guest_session["room"]["members"]) == 2

    # Both pick 2 titles independently using their own tokens
    assert (
        client.post(
            f"/api/rooms/{code}/profile",
            headers={"X-Room-Token": host_token},
            json={
                "name": "Ana",
                "favorite_title_ids": ["movie:27205", "movie:329865"],
                "avoided_genres": ["Terror"],
                "max_runtime_minutes": 150,
                "ready": True,
            },
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/rooms/{code}/profile",
            headers={"X-Room-Token": guest_token},
            json={
                "name": "Diego",
                "favorite_title_ids": ["movie:324857", "movie:354912"],
                "avoided_genres": ["Terror"],
                "max_runtime_minutes": 150,
                "ready": True,
            },
        ).status_code
        == 200
    )

    # Compute Top 5 for the room
    rec_resp = client.post(
        f"/api/rooms/{code}/recommend",
        headers={"X-Room-Token": host_token},
    )
    assert rec_resp.status_code == 200
    room_after_rec = rec_resp.json()
    recs = room_after_rec["results"]["recommendations"]
    assert len(recs) == 5
    first_id = recs[0]["item"]["id"]
    second_id = recs[1]["item"]["id"]

    # Both devices vote
    assert (
        client.post(
            f"/api/rooms/{code}/vote",
            headers={"X-Room-Token": host_token},
            json={"title_id": second_id, "vote": "up"},
        ).status_code
        == 200
    )
    vote_resp = client.post(
        f"/api/rooms/{code}/vote",
        headers={"X-Room-Token": guest_token},
        json={"title_id": second_id, "vote": "up"},
    )
    assert vote_resp.status_code == 200
    assert vote_resp.json()["votes"][second_id]["up"] == 2

    # Spin roulette picks top-voted candidate
    roulette_resp = client.post(
        f"/api/rooms/{code}/roulette",
        headers={"X-Room-Token": guest_token},
    )
    assert roulette_resp.status_code == 200
    assert roulette_resp.json()["roulette_winner_id"] == second_id

    # Dismiss first pick ('Ya la vimos') replaces it immediately
    dismiss_resp = client.post(
        f"/api/rooms/{code}/dismiss",
        headers={"X-Room-Token": host_token},
        json={"title_id": first_id},
    )
    assert dismiss_resp.status_code == 200
    new_ids = [r["item"]["id"] for r in dismiss_resp.json()["results"]["recommendations"]]
    assert first_id not in new_ids
    assert len(new_ids) == 5


def test_room_security_token_enforcement_member_cap_and_ws_origin() -> None:
    create_resp = client.post(
        "/api/rooms",
        json={"host_name": "Host", "selected_platforms": ["netflix"]},
    )
    assert create_resp.status_code == 200
    code = create_resp.json()["room"]["code"]
    host_token = create_resp.json()["member_token"]

    # Missing token -> 401; wrong token -> 403
    assert (
        client.post(
            f"/api/rooms/{code}/profile",
            json={"name": "Intruder", "favorite_title_ids": [], "ready": False},
        ).status_code
        == 401
    )
    assert (
        client.post(
            f"/api/rooms/{code}/profile",
            headers={"X-Room-Token": "forged-token-123"},
            json={"name": "Intruder", "favorite_title_ids": [], "ready": False},
        ).status_code
        == 403
    )

    # Max 5 members enforced -> 6th gets 409
    for idx in range(4):
        assert client.post(f"/api/rooms/{code}/join", json={"name": f"P{idx}"}).status_code == 200
    sixth = client.post(f"/api/rooms/{code}/join", json={"name": "Extra"})
    assert sixth.status_code == 409

    # Bad room code format -> 400
    assert client.get("/api/rooms/bad!").status_code == 400

    # WebSocket rejects disallowed origin
    with pytest.raises(WebSocketDisconnect), client.websocket_connect(
        f"/api/rooms/{code}/ws",
        headers={"Origin": "https://evil.example"},
    ):
        pass

    # WebSocket accepts allowed origin and pushes initial state
    with client.websocket_connect(
        f"/api/rooms/{code}/ws",
        headers={"Origin": "http://localhost:5173"},
    ) as ws:
        msg = ws.receive_json()
        assert msg["type"] == "room_state"
        assert msg["room"]["code"] == code
        assert host_token not in json.dumps(msg)


def test_room_prunes_stale_votes_when_recommendations_change() -> None:
    create_resp = client.post(
        "/api/rooms",
        json={"host_name": "Ana", "selected_platforms": ["netflix", "prime", "max", "disney"]},
    )
    assert create_resp.status_code == 200
    code = create_resp.json()["room"]["code"]
    host_token = create_resp.json()["member_token"]

    join_resp = client.post(f"/api/rooms/{code}/join", json={"name": "Luis"})
    assert join_resp.status_code == 200
    guest_token = join_resp.json()["member_token"]

    assert (
        client.post(
            f"/api/rooms/{code}/profile",
            headers={"X-Room-Token": host_token},
            json={"name": "Ana", "favorite_title_ids": ["movie:27205", "movie:329865"], "ready": True},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/rooms/{code}/profile",
            headers={"X-Room-Token": guest_token},
            json={"name": "Luis", "favorite_title_ids": ["movie:354912", "movie:496243"], "ready": True},
        ).status_code
        == 200
    )

    rec_resp = client.post(f"/api/rooms/{code}/recommend", headers={"X-Room-Token": host_token})
    assert rec_resp.status_code == 200
    first_ids = [r["item"]["id"] for r in rec_resp.json()["results"]["recommendations"]]
    target_id = first_ids[0]

    vote_resp = client.post(
        f"/api/rooms/{code}/vote",
        headers={"X-Room-Token": host_token},
        json={"title_id": target_id, "vote": "up"},
    )
    assert vote_resp.status_code == 200
    assert target_id in vote_resp.json()["votes"]

    # Switch settings to Crunchyroll-only (or update profile & re-recommend) so Top 5 changes
    assert (
        client.post(
            f"/api/rooms/{code}/settings",
            headers={"X-Room-Token": host_token},
            json={
                "region": "MX",
                "selected_platforms": ["crunchyroll"],
                "media_type_filter": "all",
                "group_mood": "any",
            },
        ).status_code
        == 200
    )
    rec2_resp = client.post(f"/api/rooms/{code}/recommend", headers={"X-Room-Token": host_token})
    assert rec2_resp.status_code == 200
    new_ids = {r["item"]["id"] for r in rec2_resp.json()["results"]["recommendations"]}
    votes_after = rec2_resp.json()["votes"]
    assert set(votes_after.keys()).issubset(new_ids)
    if target_id not in new_ids:
        assert target_id not in votes_after
