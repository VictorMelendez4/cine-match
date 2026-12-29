"""Privacy-first, cookieless SQLite telemetry store for 30-day product validation KPIs.

Stores strictly anonymous aggregate events (no IPs, no user IDs, no cookies, no player names).
"""

from __future__ import annotations

import sqlite3
import statistics
import threading
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx

from app.config import settings

DEFAULT_TELEMETRY_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "telemetry.db"

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS telemetry_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at INTEGER NOT NULL,
    event TEXT NOT NULL,
    mode TEXT,
    device_mode TEXT,
    won_by TEXT,
    channel TEXT,
    duration_seconds INTEGER,
    compatibility_pct INTEGER
);
CREATE INDEX IF NOT EXISTS idx_telemetry_created_at ON telemetry_events(created_at);
CREATE INDEX IF NOT EXISTS idx_telemetry_event ON telemetry_events(event);
"""


class TelemetryStore:
    """Thread-safe anonymous event store backed by SQLite."""

    def __init__(self, db_path: Path | None = None) -> None:
        self._explicit_db_path = db_path is not None
        configured = settings.telemetry_db_path.strip()
        self.db_path = db_path or (Path(configured) if configured else DEFAULT_TELEMETRY_DB_PATH)
        self._lock = threading.Lock()
        self._initialized = False

    def _use_supabase(self) -> bool:
        return not self._explicit_db_path and settings.has_supabase_service

    def _supabase_headers(self) -> dict[str, str]:
        key = settings.supabase_service_role_key.get_secret_value().strip()
        return {
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }

    def _connect(self) -> sqlite3.Connection:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), timeout=5.0)
        conn.row_factory = sqlite3.Row
        if not self._initialized:
            conn.executescript(_SCHEMA_SQL)
            conn.commit()
            self._initialized = True
        return conn

    def record(
        self,
        *,
        event: str,
        mode: str | None = None,
        device_mode: str | None = None,
        won_by: str | None = None,
        channel: str | None = None,
        duration_seconds: int | None = None,
        compatibility_pct: int | None = None,
    ) -> None:
        if self._use_supabase():
            payload = {
                "event": event,
                "mode": mode,
                "device_mode": device_mode,
                "won_by": won_by,
                "channel": channel,
                "duration_seconds": duration_seconds,
                "compatibility_pct": compatibility_pct,
            }
            try:
                with httpx.Client(timeout=4.0) as client:
                    client.post(
                        f"{settings.supabase_url.strip()}/rest/v1/telemetry_events",
                        headers=self._supabase_headers(),
                        json=payload,
                    )
            except Exception:
                pass
            return

        now = int(time.time())
        with self._lock:
            conn = self._connect()
            try:
                conn.execute(
                    """
                    INSERT INTO telemetry_events (
                        created_at, event, mode, device_mode, won_by,
                        channel, duration_seconds, compatibility_pct
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        now,
                        event,
                        mode,
                        device_mode,
                        won_by,
                        channel,
                        duration_seconds,
                        compatibility_pct,
                    ),
                )
                conn.commit()
            finally:
                conn.close()

    def get_summary(self, days: int = 30) -> dict[str, Any]:
        bounded_days = max(1, min(365, days))
        if self._use_supabase():
            cutoff_iso = (datetime.now(UTC) - timedelta(days=bounded_days)).isoformat()
            rows: list[dict[str, Any]] = []
            try:
                with httpx.Client(timeout=5.0) as client:
                    resp = client.get(
                        f"{settings.supabase_url.strip()}/rest/v1/telemetry_events",
                        headers=self._supabase_headers(),
                        params={
                            "select": "event,mode,device_mode,won_by,channel,duration_seconds,compatibility_pct",
                            "created_at": f"gte.{cutoff_iso}",
                            "limit": "10000",
                        },
                    )
                    if resp.is_success:
                        data = resp.json()
                        if isinstance(data, list):
                            rows = data
            except Exception:
                rows = []
            return self._summarize_rows(rows, bounded_days)

        cutoff = int(time.time()) - bounded_days * 86_400
        with self._lock:
            conn = self._connect()
            try:
                db_rows = conn.execute(
                    """
                    SELECT event, mode, device_mode, won_by, channel,
                           duration_seconds, compatibility_pct
                    FROM telemetry_events
                    WHERE created_at >= ?
                    """,
                    (cutoff,),
                ).fetchall()
            finally:
                conn.close()
        return self._summarize_rows([dict(r) for r in db_rows], bounded_days)

    @staticmethod
    def _summarize_rows(rows: list[Any], bounded_days: int) -> dict[str, Any]:

        games_started = 0
        games_completed = 0
        shares_total = 0
        return_visits = 0
        durations: list[int] = []
        compat_scores: list[int] = []
        by_mode: dict[str, int] = {}
        by_channel: dict[str, int] = {}

        for row in rows:
            ev = row["event"]
            if ev == "game_started":
                games_started += 1
                if row["mode"]:
                    by_mode[row["mode"]] = by_mode.get(row["mode"], 0) + 1
            elif ev == "game_completed":
                games_completed += 1
                if row["duration_seconds"] is not None:
                    durations.append(int(row["duration_seconds"]))
                if row["compatibility_pct"] is not None:
                    compat_scores.append(int(row["compatibility_pct"]))
            elif ev == "share_triggered":
                shares_total += 1
                if row["channel"]:
                    by_channel[row["channel"]] = by_channel.get(row["channel"], 0) + 1
            elif ev == "return_visit":
                return_visits += 1

        completion_rate = (
            round((games_completed / games_started) * 100, 1) if games_started > 0 else 0.0
        )
        share_rate = (
            round((shares_total / games_completed) * 100, 1) if games_completed > 0 else 0.0
        )
        median_duration = int(round(statistics.median(durations))) if durations else None
        avg_compat = round(sum(compat_scores) / len(compat_scores), 1) if compat_scores else None

        return {
            "window_days": bounded_days,
            "games_started": games_started,
            "games_completed": games_completed,
            "completion_rate_pct": completion_rate,
            "median_decision_seconds": median_duration,
            "shares_total": shares_total,
            "share_rate_pct": share_rate,
            "return_visits": return_visits,
            "avg_compatibility_pct": avg_compat,
            "started_by_mode": by_mode,
            "shares_by_channel": by_channel,
        }
