"""Audit, repair broken posters, and enrich Spanish synopses & TVMaze credits in catalog.db."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.config import settings  # noqa: E402
from app.services.url_safety import is_safe_poster_url  # noqa: E402
from scripts.catalog_enrichment import (  # noqa: E402
    enrich_and_repair_records,
    load_catalog_records,
    write_catalog_db,
)

DB_PATH = BACKEND_DIR / "app" / "data" / "catalog.db"
FLAGSHIP_PATH = BACKEND_DIR / "app" / "data" / "mx_demo_catalog.json"


def _audit_flagship_json() -> dict[str, int]:
    raw = json.loads(FLAGSHIP_PATH.read_text(encoding="utf-8"))
    unsafe = sum(1 for row in raw if not is_safe_poster_url(str(row.get("poster_url") or "")))
    empty = sum(1 for row in raw if not str(row.get("poster_url") or "").strip())
    return {"total": len(raw), "unsafe": unsafe, "empty": empty}


async def run_audit_and_repair(
    *,
    dry_run: bool = False,
    enrich_tvmaze: bool = True,
    enrich_spanish: bool = True,
) -> dict[str, object]:
    flagship_check = _audit_flagship_json()
    records = load_catalog_records(DB_PATH)
    tmdb_key = settings.tmdb_api_key.get_secret_value().strip()

    stats = await enrich_and_repair_records(
        records,
        tmdb_api_key=tmdb_key,
        enrich_tvmaze=enrich_tvmaze,
        enrich_spanish=enrich_spanish,
        checkpoint_fn=None if dry_run else (lambda recs: write_catalog_db(DB_PATH, recs)),
    )

    if not dry_run:
        write_catalog_db(DB_PATH, records)

    summary = {
        "dry_run": dry_run,
        "tmdb_api_configured": bool(tmdb_key),
        "flagship_json": flagship_check,
        "db_size_kb": round(DB_PATH.stat().st_size / 1024, 1),
        "metrics": stats.to_dict(),
    }
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Audit and repair Sala catalog.db")
    parser.add_argument("--dry-run", action="store_true", help="Do not write catalog.db")
    parser.add_argument("--skip-tvmaze", action="store_true", help="Skip TVMaze cast/crew enrichment")
    parser.add_argument("--skip-spanish", action="store_true", help="Skip Wikidata/eswiki Spanish synopses")
    args = parser.parse_args()

    summary = asyncio.run(
        run_audit_and_repair(
            dry_run=args.dry_run,
            enrich_tvmaze=not args.skip_tvmaze,
            enrich_spanish=not args.skip_spanish,
        )
    )
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
