"""Automated audit tests for catalog.db integrity, safety, and enrichment coverage."""

from __future__ import annotations

import json
import re
import sqlite3
from pathlib import Path

import httpx
import pytest

from app.services import catalog_db
from app.services.url_safety import ALLOWED_POSTER_HOSTS, is_safe_poster_url
from scripts.catalog_enrichment import (
    ALLOWED_WIKIDATA_HOSTS,
    is_spanish_text,
    normalize_imdb_poster_url,
    safe_get_json,
    sanitize_plain_text,
)

DB_PATH = Path(__file__).resolve().parent.parent / "app" / "data" / "catalog.db"
FLAGSHIP_PATH = Path(__file__).resolve().parent.parent / "app" / "data" / "mx_demo_catalog.json"

_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]")
_HTML_TAG_RE = re.compile(r"<(?:p|br|b|i|em|strong|div|span|a)\b[^>]*>", re.IGNORECASE)


def test_catalog_schema_has_is_tmdb_verified_and_helper_works() -> None:
    assert DB_PATH.is_file()
    with sqlite3.connect(DB_PATH) as conn:
        cols = {row[1] for row in conn.execute("PRAGMA table_info(titles)").fetchall()}
        assert "is_tmdb_verified" in cols

        flagship_unverified = conn.execute(
            "SELECT COUNT(*) FROM titles WHERE priority = 100 AND is_tmdb_verified != 1"
        ).fetchone()[0]
        assert flagship_unverified == 0

        synthetic_row = conn.execute(
            "SELECT id, tmdb_id FROM titles WHERE is_tmdb_verified = 0 LIMIT 1"
        ).fetchone()
        assert synthetic_row is not None

    unverified = catalog_db.get_unverified_tmdb_ids()
    assert str(synthetic_row[0]) in unverified
    assert str(synthetic_row[1]) in unverified
    assert "movie:27205" not in unverified
    assert "27205" not in unverified


def test_get_unverified_tmdb_ids_backward_compatible_without_column(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    legacy_db = tmp_path / "legacy_catalog.db"
    with sqlite3.connect(legacy_db) as conn:
        conn.execute(
            """
            CREATE TABLE titles (
                id TEXT PRIMARY KEY,
                tmdb_id INTEGER NOT NULL,
                priority INTEGER NOT NULL DEFAULT 0
            )
            """
        )
        conn.execute("INSERT INTO titles (id, tmdb_id, priority) VALUES ('movie:27205', 27205, 100)")
        conn.execute("INSERT INTO titles (id, tmdb_id, priority) VALUES ('movie:1234567', 1234567, 20)")
        conn.commit()

    monkeypatch.setattr(catalog_db, "DB_PATH", legacy_db)
    unverified = catalog_db.get_unverified_tmdb_ids()
    assert "movie:1234567" in unverified
    assert "1234567" in unverified
    assert "movie:27205" not in unverified
    assert "27205" not in unverified


def test_all_poster_urls_allowlisted_and_flagship_healthy() -> None:
    flagship = json.loads(FLAGSHIP_PATH.read_text(encoding="utf-8"))
    assert len(flagship) == 100
    for row in flagship:
        poster = str(row.get("poster_url") or "")
        assert poster != ""
        assert is_safe_poster_url(poster)

    with sqlite3.connect(DB_PATH) as conn:
        rows = conn.execute("SELECT id, poster_url, priority FROM titles").fetchall()

    assert len(rows) >= 2000
    for tid, poster, priority in rows:
        assert is_safe_poster_url(poster), f"Unsafe poster URL in {tid}: {poster!r}"
        if poster:
            host = poster.split("/", 3)[2].lower()
            assert host in ALLOWED_POSTER_HOSTS
        if priority == 100:
            assert poster != ""

    by_id = {tid: poster for tid, poster, _ in rows}
    # Previously empty The Big Lebowski must be repaired to a safe allowlisted poster
    assert by_id["movie:7463560"] != ""
    assert is_safe_poster_url(by_id["movie:7463560"])


def test_no_control_chars_or_html_tags_in_catalog() -> None:
    with sqlite3.connect(DB_PATH) as conn:
        rows = conn.execute(
            "SELECT id, title, original_title, overview, director, cast_json FROM titles"
        ).fetchall()

    for tid, title, orig, overview, director, cast_json in rows:
        for field_val in (title, orig, overview, director):
            assert not _CONTROL_CHAR_RE.search(field_val), f"Control char in {tid}: {field_val!r}"
            assert not _HTML_TAG_RE.search(field_val), f"HTML tag in {tid}: {field_val!r}"
        for member in json.loads(cast_json):
            assert not _CONTROL_CHAR_RE.search(member), f"Control char in cast {tid}: {member!r}"


def test_fts5_integrity_and_accent_insensitive_search() -> None:
    with sqlite3.connect(DB_PATH) as conn:
        titles_count = conn.execute("SELECT COUNT(*) FROM titles").fetchone()[0]
        fts_count = conn.execute("SELECT COUNT(*) FROM titles_fts").fetchone()[0]
        assert fts_count == titles_count

    cuaron_items, _ = catalog_db.search_catalog_db("cuaron", limit=10)
    assert any(item.id == "movie:426426" for item in cuaron_items)

    gael_items, _ = catalog_db.search_catalog_db("Gael Garcia", limit=10)
    assert any(item.id == "movie:55" for item in gael_items)


def test_measurable_spanish_synopsis_and_tvmaze_credit_improvement() -> None:
    with sqlite3.connect(DB_PATH) as conn:
        rows = conn.execute(
            "SELECT priority, overview, director, cast_json FROM titles"
        ).fetchall()

    spanish_total = sum(1 for _p, ov, _d, _c in rows if is_spanish_text(ov))
    # Baseline was 100 (flagship only); enrichment must deliver substantial Spanish coverage
    assert spanish_total >= 800, f"Expected >= 800 Spanish overviews, got {spanish_total}"

    tvmaze_rows = [(ov, d, json.loads(c)) for p, ov, d, c in rows if p == 10]
    assert len(tvmaze_rows) >= 900
    tvmaze_with_cast = sum(1 for _ov, _d, c in tvmaze_rows if len(c) > 0)
    tvmaze_with_dir = sum(1 for _ov, d, _c in tvmaze_rows if d.strip() != "")
    # Baseline was 0/998 for both TVMaze cast and director
    assert tvmaze_with_cast / len(tvmaze_rows) >= 0.85
    assert tvmaze_with_dir / len(tvmaze_rows) >= 0.70


async def test_enrichment_security_helpers_block_unsafe_urls_and_sanitize() -> None:
    assert normalize_imdb_poster_url("http://m.media-amazon.com/images/M/foo.jpg") == ""
    assert normalize_imdb_poster_url("https://evil.example/images/M/foo.jpg") == ""
    assert (
        sanitize_plain_text("<p>Hola\x00 <b>mundo</b>\n\t!</p>", max_len=100)
        == "Hola mundo !"
    )

    async with httpx.AsyncClient() as client:
        with pytest.raises(ValueError):
            await safe_get_json(
                client,
                "https://evil.example/api",
                allowed_hosts=ALLOWED_WIKIDATA_HOSTS,
            )
        with pytest.raises(ValueError):
            await safe_get_json(
                client,
                "http://www.wikidata.org/w/api.php",
                allowed_hosts=ALLOWED_WIKIDATA_HOSTS,
            )
