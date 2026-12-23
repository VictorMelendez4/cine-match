"""Tests for Couple Compatibility score & cookieless validation telemetry."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient
from pydantic import SecretStr

import app.main as app_main
from app.config import settings
from app.services.game_engine import compute_compatibility_score
from app.services.telemetry import TelemetryStore


def test_compute_compatibility_score_couple_and_seen_ignored() -> None:
    deck_ids = ["m1", "m2", "m3", "m4", "m5"]
    swipes = [
        {"m1": "yes", "m2": "no", "m3": "super_yes", "m4": "yes", "m5": "seen"},
        {"m1": "super_yes", "m2": "no", "m3": "no", "m4": "yes", "m5": "yes"},
    ]
    # Compared cards: m1 (agree yes/super_yes), m2 (agree no/no), m3 (disagree), m4 (agree yes/yes)
    # m5 ignored because member 0 marked "seen"
    pct, agreed, compared = compute_compatibility_score(
        swipes_by_member=swipes,
        deck_ids=deck_ids,
    )
    assert compared == 4
    assert agreed == 3
    assert pct == 75


def test_compute_compatibility_score_insufficient_data() -> None:
    assert compute_compatibility_score(swipes_by_member=[{"m1": "yes"}], deck_ids=["m1"]) == (
        None,
        0,
        0,
    )
    assert compute_compatibility_score(
        swipes_by_member=[{"m1": "seen"}, {"m1": "yes"}],
        deck_ids=["m1"],
    ) == (None, 0, 0)


def test_telemetry_endpoints_and_summary_auth(tmp_path: Path, monkeypatch) -> None:
    temp_store = TelemetryStore(db_path=tmp_path / "telemetry.db")
    monkeypatch.setattr(app_main.telemetry_store, "db_path", temp_store.db_path)
    monkeypatch.setattr(app_main.telemetry_store, "_initialized", False)
    monkeypatch.setattr(settings, "telemetry_admin_token", SecretStr(""))

    client = TestClient(app_main.app)

    # 1. Record anonymous KPI events
    for payload in [
        {"event": "game_started", "mode": "couple", "device_mode": "local"},
        {"event": "game_started", "mode": "couple", "device_mode": "live"},
        {
            "event": "game_completed",
            "mode": "couple",
            "device_mode": "local",
            "won_by": "match",
            "duration_seconds": 48,
            "compatibility_pct": 88,
        },
        {"event": "share_triggered", "mode": "couple", "channel": "card_shared"},
        {"event": "return_visit"},
    ]:
        res = client.post("/api/game/telemetry", json=payload)
        assert res.status_code == 202
        assert res.json() == {"status": "recorded"}

    # Extra unknown field is rejected (strict ConfigDict(extra="forbid"))
    bad = client.post(
        "/api/game/telemetry",
        json={"event": "return_visit", "user_email": "nope@example.com"},
    )
    assert bad.status_code == 422

    # 2. Summary returns 404 when TELEMETRY_ADMIN_TOKEN is unset
    res_unset = client.get("/api/game/telemetry/summary")
    assert res_unset.status_code == 404

    # 3. Configure token: wrong token -> 403, valid token -> 200 with exact KPIs
    monkeypatch.setattr(settings, "telemetry_admin_token", SecretStr("secret-kpi-token-123"))

    res_wrong = client.get(
        "/api/game/telemetry/summary",
        headers={"X-Telemetry-Token": "wrong-token"},
    )
    assert res_wrong.status_code == 403

    res_ok = client.get(
        "/api/game/telemetry/summary?days=30",
        headers={"X-Telemetry-Token": "secret-kpi-token-123"},
    )
    assert res_ok.status_code == 200
    body = res_ok.json()
    assert body["games_started"] == 2
    assert body["games_completed"] == 1
    assert body["completion_rate_pct"] == 50.0
    assert body["median_decision_seconds"] == 48
    assert body["shares_total"] == 1
    assert body["share_rate_pct"] == 100.0
    assert body["return_visits"] == 1
    assert body["avg_compatibility_pct"] == 88.0
    assert body["started_by_mode"] == {"couple": 2}
    assert body["shares_by_channel"] == {"card_shared": 1}
