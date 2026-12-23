"""Shared, security-audited catalog audit, poster repair, and Spanish enrichment helpers.

All outbound HTTP calls enforce HTTPS, explicit host allowlists, DNS validation,
strict timeouts, descriptive User-Agent headers, safe JSON parsing, HTML/control-char
sanitization, and `is_safe_poster_url` validation.
"""

from __future__ import annotations

import asyncio
import html
import json
import re
import sqlite3
import sys
import time
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import quote, urljoin

import httpx

from app.services.url_safety import (
    ALLOWED_POSTER_HOSTS,
    ALLOWED_TMDB_API_HOSTS,
    POSTER_PATH_RE,
    is_safe_poster_url,
    validate_outbound_url,
)

USER_AGENT = "SalaCatalogAuditor/1.0 (https://github.com/codigo-del-norte/cine-match; cine-match@example.org)"

ALLOWED_ENRICHMENT_HOSTS: frozenset[str] = frozenset(
    {
        "api.tvmaze.com",
        "www.wikidata.org",
        "es.wikipedia.org",
        "v3.sg.media-imdb.com",
        "api.themoviedb.org",
        "image.tmdb.org",
        "static.tvmaze.com",
        "m.media-amazon.com",
    }
)
ALLOWED_TVMAZE_HOSTS: frozenset[str] = frozenset({"api.tvmaze.com"})
ALLOWED_WIKIDATA_HOSTS: frozenset[str] = frozenset({"www.wikidata.org"})
ALLOWED_WIKIPEDIA_HOSTS: frozenset[str] = frozenset({"es.wikipedia.org"})
ALLOWED_IMDB_SUGGEST_HOSTS: frozenset[str] = frozenset({"v3.sg.media-imdb.com"})

_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]")
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")
_IMDB_ID_RE = re.compile(r"^tt\d{5,10}$")

# Wikidata P31 classes considered valid films or TV series/miniseries
_FILM_P31_IDS: frozenset[str] = frozenset(
    {
        "Q11424",     # film
        "Q24862",     # short film
        "Q506240",    # television film
        "Q202866",    # animated film
        "Q93204",     # documentary film
        "Q229390",    # 3D film
        "Q17517379",  # animated feature film
        "Q24856",     # film series
        "Q29168811",  # anime film
    }
)
_TV_P31_IDS: frozenset[str] = frozenset(
    {
        "Q5398426",   # television series
        "Q1259759",   # miniseries
        "Q63952888",  # anime television series
        "Q117467246", # animated television series
        "Q581714",    # animated series
        "Q15416",     # television program
        "Q526877",    # web series
        "Q506240",    # television film
    }
)

_ES_STOPWORDS_RE = re.compile(
    r"\b(el|la|los|las|un|una|unos|unas|de|del|que|en|con|por|para|como|pero|más|"
    r"entre|sobre|tras|durante|hacia|desde|sin|sus|su|se|al|lo|le|les|cuando|donde|"
    r"mientras|quien|quienes|también|después|antes|historia|película|serie|vida|"
    r"años|joven|familia|mujer|hombre|mundo|ciudad|es|son|fue|eran|está|están)\b",
    re.IGNORECASE,
)
_EN_STOPWORDS_RE = re.compile(
    r"\b(the|and|of|to|in|is|it|that|with|for|as|was|on|are|his|her|their|from|"
    r"by|an|who|when|where|after|before|while|into|about|over|between|through|"
    r"life|young|family|woman|man|world|story|he|she|they|this|which|has|have|had)\b",
    re.IGNORECASE,
)
_ES_ACCENT_RE = re.compile(r"[áéíóúüñ¿¡]")


def sanitize_plain_text(raw: str, max_len: int = 500) -> str:
    """Strip HTML tags and control characters, collapse whitespace, and trim cleanly."""
    if not isinstance(raw, str):
        return ""
    unescaped = html.unescape(raw)
    no_tags = _HTML_TAG_RE.sub(" ", unescaped)
    no_ctrl = _CONTROL_CHAR_RE.sub(" ", no_tags)
    collapsed = re.sub(r"\s+", " ", no_ctrl).strip()
    if len(collapsed) <= max_len:
        return collapsed
    # Prefer ending on a clean sentence boundary if reasonably long
    window = collapsed[:max_len]
    last_dot = window.rfind(". ")
    if last_dot >= max(80, max_len // 2):
        return window[: last_dot + 1].strip()
    cut = window[: max_len - 1].rsplit(" ", 1)[0].rstrip(" ,;:-")
    return f"{cut}…" if cut else window[:max_len]


def normalize_title_key(title: str) -> str:
    """Return accent-folded lowercase alphanumeric string for strict title matching."""
    folded = unicodedata.normalize("NFKD", title or "")
    ascii_only = "".join(ch for ch in folded if not unicodedata.combining(ch))
    return _NON_ALNUM_RE.sub("", ascii_only.lower())


def is_spanish_text(text: str) -> bool:
    """Return True if text appears to be Spanish prose rather than English."""
    cleaned = sanitize_plain_text(text, max_len=2000)
    if len(cleaned) < 20:
        return False
    es_hits = len(_ES_STOPWORDS_RE.findall(cleaned))
    en_hits = len(_EN_STOPWORDS_RE.findall(cleaned))
    has_accent = bool(_ES_ACCENT_RE.search(cleaned))
    return (es_hits >= 3 and es_hits > en_hits) or (
        has_accent and es_hits >= 2 and es_hits >= en_hits
    )


def normalize_imdb_poster_url(raw_url: str) -> str:
    """Normalize an Amazon/IMDb poster URL to 500px portrait and validate via allowlist."""
    url = (raw_url or "").strip()
    if not url.startswith("https://m.media-amazon.com/images/M/"):
        return ""
    idx = url.find("._V1_")
    if idx != -1:
        url = url[:idx] + "._V1_QL75_UX500_.jpg"
    return url if is_safe_poster_url(url) else ""


class AsyncRateLimiter:
    """Simple async sliding-window / interval rate limiter for polite API usage."""

    def __init__(self, max_calls: int, period_seconds: float) -> None:
        self._max_calls = max(1, max_calls)
        self._period = max(0.1, period_seconds)
        self._timestamps: list[float] = []
        self._lock = asyncio.Lock()

    async def acquire(self) -> None:
        while True:
            async with self._lock:
                now = time.monotonic()
                cutoff = now - self._period
                self._timestamps = [t for t in self._timestamps if t > cutoff]
                if len(self._timestamps) < self._max_calls:
                    self._timestamps.append(now)
                    return
                wait_for = self._timestamps[0] + self._period - now + 0.02
            await asyncio.sleep(max(0.05, wait_for))


async def validate_enrichment_dns() -> None:
    """Pre-validate DNS resolution for all allowlisted enrichment/poster hosts."""
    for host in sorted(ALLOWED_ENRICHMENT_HOSTS):
        await asyncio.to_thread(
            validate_outbound_url,
            f"https://{host}/",
            ALLOWED_ENRICHMENT_HOSTS,
            True,
        )


async def safe_get_json(
    client: httpx.AsyncClient,
    url: str,
    *,
    allowed_hosts: frozenset[str],
    params: dict[str, Any] | None = None,
    allow_same_host_redirects: bool = False,
    rate_limiter: AsyncRateLimiter | None = None,
    retries: int = 2,
) -> dict[str, Any] | list[Any] | None:
    """Fetch JSON over HTTPS with strict host allowlist validation and 429/5xx retry."""
    current_url = validate_outbound_url(url, allowed_hosts, resolve_dns=False)
    current_params = params

    for attempt in range(retries + 1):
        if rate_limiter is not None:
            await rate_limiter.acquire()
        try:
            hops = 0
            while True:
                validate_outbound_url(current_url, allowed_hosts, resolve_dns=False)
                resp = await client.get(current_url, params=current_params)
                if (
                    allow_same_host_redirects
                    and resp.status_code in (301, 302, 307, 308)
                    and resp.headers.get("location")
                    and hops < 2
                ):
                    next_url = urljoin(current_url, resp.headers["location"])
                    current_url = validate_outbound_url(next_url, allowed_hosts, resolve_dns=False)
                    current_params = None
                    hops += 1
                    continue
                break

            if resp.status_code == 429 or resp.status_code >= 500:
                if attempt < retries:
                    retry_after = resp.headers.get("Retry-After", "").strip()
                    delay = float(retry_after) if retry_after.isdigit() else 1.5 * (attempt + 1)
                    await asyncio.sleep(min(max(delay, 0.5), 25.0))
                    continue
                return None

            if resp.status_code != 200:
                return None

            text = resp.content.decode("utf-8", errors="replace")
            parsed = json.loads(text)
            if isinstance(parsed, (dict, list)):
                return parsed
            return None
        except (httpx.HTTPError, ValueError, json.JSONDecodeError):
            if attempt < retries:
                await asyncio.sleep(0.8 * (attempt + 1))
                continue
            return None
    return None


async def check_poster_live(
    client: httpx.AsyncClient,
    url: str,
    *,
    sem: asyncio.Semaphore,
    retries: int = 1,
) -> tuple[bool, int, str]:
    """Verify poster URL passes allowlist and responds HTTP 200/206 with image/* content-type."""
    if url == "":
        return False, 0, "empty"
    if not is_safe_poster_url(url):
        return False, 0, "unsafe"

    try:
        validate_outbound_url(url, ALLOWED_POSTER_HOSTS, resolve_dns=False)
    except ValueError:
        return False, 0, "unsafe"

    async with sem:
        for attempt in range(retries + 1):
            try:
                resp = await client.head(url)
                if resp.status_code in (403, 405, 501):
                    resp = await client.get(url, headers={"Range": "bytes=0-0"})
                if resp.status_code in (429, 500, 502, 503, 504) and attempt < retries:
                    await asyncio.sleep(0.75 * (attempt + 1))
                    continue
                ct = (resp.headers.get("content-type") or "").lower()
                if resp.status_code in (200, 206) and ct.startswith("image/"):
                    return True, resp.status_code, "ok"
                return False, resp.status_code, f"http_{resp.status_code}"
            except httpx.HTTPError as exc:
                if attempt < retries:
                    await asyncio.sleep(0.5 * (attempt + 1))
                    continue
                return False, 0, type(exc).__name__
    return False, 0, "failed"


async def lookup_imdb_suggestion(
    client: httpx.AsyncClient,
    title: str,
    original_title: str,
    year: int,
    media_type: str,
    *,
    sem: asyncio.Semaphore,
    rate_limiter: AsyncRateLimiter | None = None,
    cast: list[str] | None = None,
    director: str = "",
) -> tuple[str | None, str | None]:
    """Look up exact title + exact release year on IMDb suggestion API.

    Returns (imdb_id, safe_unverified_poster_candidate).
    """
    candidates_to_try: list[str] = []
    for raw_t in (original_title, title):
        cleaned = sanitize_plain_text(raw_t, max_len=120)
        if not cleaned:
            continue
        if cleaned not in candidates_to_try:
            candidates_to_try.append(cleaned)
        no_parens = re.sub(r"\s*\([^)]*\)\s*", " ", cleaned).strip()
        if no_parens and no_parens not in candidates_to_try:
            candidates_to_try.append(no_parens)
        folded = "".join(
            ch for ch in unicodedata.normalize("NFKD", no_parens or cleaned) if not unicodedata.combining(ch)
        )
        if folded and folded not in candidates_to_try:
            candidates_to_try.append(folded)

    target_norms = {normalize_title_key(t) for t in candidates_to_try if normalize_title_key(t)}
    if not target_norms:
        return None, None

    credit_tokens: set[str] = set()
    for person in (*(cast or []), director):
        norm_p = normalize_title_key(person)
        if len(norm_p) >= 4:
            credit_tokens.add(norm_p)
        for part in re.split(r"\s+", sanitize_plain_text(person, max_len=80)):
            np_part = normalize_title_key(part)
            if len(np_part) >= 4:
                credit_tokens.add(np_part)

    expected_q = (
        {"feature", "tv movie", "video", ""}
        if media_type == "movie"
        else {"tv series", "tv mini series", "tv mini-series", ""}
    )

    def _extract_result(hit: dict[str, Any]) -> tuple[str, str | None]:
        raw_img = ""
        img_obj = hit.get("i")
        if isinstance(img_obj, dict):
            raw_img = str(img_obj.get("imageUrl") or "").strip()
        poster = normalize_imdb_poster_url(raw_img)
        if not poster and is_safe_poster_url(raw_img):
            poster = raw_img
        return str(hit["id"]), poster or None

    for query in candidates_to_try[:2]:
        slug = quote(query.lower().replace(" ", "_"), safe="")
        if not slug:
            continue
        url = f"https://v3.sg.media-imdb.com/suggestion/x/{slug}.json"
        async with sem:
            data = await safe_get_json(
                client,
                url,
                allowed_hosts=ALLOWED_IMDB_SUGGEST_HOSTS,
                rate_limiter=rate_limiter,
                retries=1,
            )
        if not isinstance(data, dict):
            continue
        hits = data.get("d")
        if not isinstance(hits, list):
            continue

        year_q_hits: list[dict[str, Any]] = []
        for hit in hits:
            if not isinstance(hit, dict):
                continue
            hit_id = str(hit.get("id") or "")
            if not _IMDB_ID_RE.fullmatch(hit_id):
                continue
            hit_year = hit.get("y")
            if not isinstance(hit_year, int) or hit_year != year:
                continue
            hit_q = str(hit.get("q") or "").strip().lower()
            if hit_q and hit_q not in expected_q:
                continue
            year_q_hits.append(hit)
            hit_title = str(hit.get("l") or "")
            if normalize_title_key(hit_title) in target_norms:
                return _extract_result(hit)

        # Pass 2: exact year + media type + (title prefix/substring OR cast/director overlap in `s`)
        for hit in year_q_hits:
            hit_norm = normalize_title_key(str(hit.get("l") or ""))
            stars_norm = normalize_title_key(str(hit.get("s") or ""))
            title_overlap = any(
                len(tn) >= 5 and (hit_norm.startswith(tn) or tn.startswith(hit_norm))
                for tn in target_norms
            )
            credit_overlap = any(tok in stars_norm for tok in credit_tokens)
            if title_overlap or credit_overlap:
                return _extract_result(hit)

    return None, None


def extract_tvmaze_director_and_cast(show: dict[str, Any]) -> tuple[str, list[str], str | None, str]:
    """Extract sanitized director/creator, cast list, IMDb ID, and poster candidate from TVMaze payload."""
    embedded = show.get("_embedded") if isinstance(show.get("_embedded"), dict) else {}
    crew = embedded.get("crew") if isinstance(embedded.get("crew"), list) else []
    cast_raw = embedded.get("cast") if isinstance(embedded.get("cast"), list) else []

    by_role: dict[str, list[str]] = {
        "Creator": [],
        "Showrunner": [],
        "Director": [],
        "Executive Producer": [],
    }
    for entry in crew:
        if not isinstance(entry, dict):
            continue
        role = str(entry.get("type") or "").strip()
        person = entry.get("person")
        name = sanitize_plain_text(str(person.get("name") or ""), max_len=60) if isinstance(person, dict) else ""
        if role in by_role and name and name not in by_role[role]:
            by_role[role].append(name)

    director = ""
    for role in ("Creator", "Showrunner", "Director"):
        if by_role[role]:
            director = ", ".join(by_role[role][:2])[:80]
            break
    if not director and by_role["Executive Producer"]:
        director = by_role["Executive Producer"][0][:80]

    cast: list[str] = []
    for entry in cast_raw:
        if not isinstance(entry, dict):
            continue
        person = entry.get("person")
        name = sanitize_plain_text(str(person.get("name") or ""), max_len=60) if isinstance(person, dict) else ""
        if name and name not in cast:
            cast.append(name)
        if len(cast) >= 6:
            break

    externals = show.get("externals") if isinstance(show.get("externals"), dict) else {}
    imdb_raw = str(externals.get("imdb") or "").strip()
    imdb_id = imdb_raw if _IMDB_ID_RE.fullmatch(imdb_raw) else None

    image_obj = show.get("image") if isinstance(show.get("image"), dict) else {}
    poster_candidate = ""
    for key in ("medium", "original"):
        cand = str(image_obj.get(key) or "").strip()
        if cand and is_safe_poster_url(cand):
            poster_candidate = cand
            break

    return director, cast, imdb_id, poster_candidate


def _extract_wikidata_claim_ids(claims: dict[str, Any], prop: str) -> list[str]:
    out: list[str] = []
    for claim in claims.get(prop, []) or []:
        if not isinstance(claim, dict):
            continue
        dv = (claim.get("mainsnak") or {}).get("datavalue") or {}
        val = dv.get("value")
        if isinstance(val, dict) and isinstance(val.get("id"), str):
            out.append(val["id"])
        elif isinstance(val, str):
            out.append(val)
    return out


def _extract_wikidata_years(claims: dict[str, Any], prop: str) -> list[int]:
    years: list[int] = []
    for claim in claims.get(prop, []) or []:
        if not isinstance(claim, dict):
            continue
        dv = (claim.get("mainsnak") or {}).get("datavalue") or {}
        val = dv.get("value")
        if isinstance(val, dict) and isinstance(val.get("time"), str):
            m = re.match(r"^[+-]?(\d{4})-", val["time"])
            if m:
                years.append(int(m.group(1)))
    return years


def _entity_matches_item(
    entity: dict[str, Any],
    *,
    media_type: str,
    year: int,
    expected_imdb_id: str | None = None,
) -> bool:
    claims = entity.get("claims") if isinstance(entity.get("claims"), dict) else {}
    if expected_imdb_id:
        p345_vals = _extract_wikidata_claim_ids(claims, "P345")
        if expected_imdb_id not in p345_vals:
            return False

    p31_vals = set(_extract_wikidata_claim_ids(claims, "P31"))
    valid_p31 = _FILM_P31_IDS if media_type == "movie" else _TV_P31_IDS
    if not (p31_vals & valid_p31):
        return False

    if not expected_imdb_id:
        wd_years = (
            _extract_wikidata_years(claims, "P577")
            + _extract_wikidata_years(claims, "P580")
            + _extract_wikidata_years(claims, "P571")
        )
        if not wd_years or not any(abs(y - year) <= 1 for y in wd_years):
            return False
    return True


async def resolve_wikidata_eswiki_batch(
    client: httpx.AsyncClient,
    items: list[dict[str, Any]],
    *,
    rate_limiter: AsyncRateLimiter,
    sem: asyncio.Semaphore,
) -> dict[str, str]:
    """Resolve verified Wikidata entities -> exact `eswiki` article titles.

    Each entry in `items` has keys: `id`, `title`, `original_title`, `year`,
    `media_type`, `imdb_id` (optional).
    Returns mapping `{item_id: eswiki_title}`.
    """
    eswiki_map: dict[str, str] = {}
    imdb_to_item: dict[str, dict[str, Any]] = {}
    fallback_items: list[dict[str, Any]] = []

    for it in items:
        imdb_id = it.get("imdb_id")
        if isinstance(imdb_id, str) and _IMDB_ID_RE.fullmatch(imdb_id):
            imdb_to_item[imdb_id] = it
        else:
            fallback_items.append(it)

    # 1. Batch resolve via P345 (IMDb ID) using CirrusSearch pipe syntax
    imdb_ids = list(imdb_to_item.keys())
    candidate_qids: set[str] = set()
    for start in range(0, len(imdb_ids), 20):
        chunk = imdb_ids[start : start + 20]
        expr = "|".join(f"P345={iid}" for iid in chunk)
        async with sem:
            data = await safe_get_json(
                client,
                "https://www.wikidata.org/w/api.php",
                allowed_hosts=ALLOWED_WIKIDATA_HOSTS,
                params={
                    "action": "query",
                    "list": "search",
                    "srsearch": f"haswbstatement:{expr}",
                    "srlimit": 50,
                    "format": "json",
                },
                rate_limiter=rate_limiter,
            )
        if isinstance(data, dict):
            hits = (data.get("query") or {}).get("search") or []
            for h in hits:
                if isinstance(h, dict) and isinstance(h.get("title"), str):
                    candidate_qids.add(h["title"])

    # Fetch entity claims + sitelinks in batches of 50
    matched_imdb_items: set[str] = set()
    qid_list = sorted(candidate_qids)
    for start in range(0, len(qid_list), 50):
        chunk_qids = qid_list[start : start + 50]
        async with sem:
            data = await safe_get_json(
                client,
                "https://www.wikidata.org/w/api.php",
                allowed_hosts=ALLOWED_WIKIDATA_HOSTS,
                params={
                    "action": "wbgetentities",
                    "ids": "|".join(chunk_qids),
                    "props": "claims|sitelinks",
                    "sitefilter": "eswiki",
                    "format": "json",
                },
                rate_limiter=rate_limiter,
            )
        if not isinstance(data, dict):
            continue
        entities = data.get("entities") or {}
        for ent in entities.values():
            if not isinstance(ent, dict):
                continue
            claims = ent.get("claims") or {}
            p345s = _extract_wikidata_claim_ids(claims, "P345")
            for iid in p345s:
                it = imdb_to_item.get(iid)
                if not it:
                    continue
                if _entity_matches_item(
                    ent,
                    media_type=it["media_type"],
                    year=int(it["year"]),
                    expected_imdb_id=iid,
                ):
                    matched_imdb_items.add(it["id"])
                    eswiki = ((ent.get("sitelinks") or {}).get("eswiki") or {}).get("title")
                    if isinstance(eswiki, str) and eswiki.strip():
                        eswiki_map[it["id"]] = eswiki.strip()

    # Add items whose P345 search yielded no match into fallback title+year search
    for it in imdb_to_item.values():
        if it["id"] not in matched_imdb_items:
            fallback_items.append(it)

    # 2. Fallback: wbsearchentities -> wbgetentities with strict P31 + year (+ label match)
    async def _search_one(it: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
        search_title = sanitize_plain_text(it.get("original_title") or it["title"], max_len=120)
        if not search_title:
            return it, []
        async with sem:
            data = await safe_get_json(
                client,
                "https://www.wikidata.org/w/api.php",
                allowed_hosts=ALLOWED_WIKIDATA_HOSTS,
                params={
                    "action": "wbsearchentities",
                    "search": search_title,
                    "language": "en",
                    "type": "item",
                    "limit": 6,
                    "format": "json",
                },
                rate_limiter=rate_limiter,
            )
        if not isinstance(data, dict):
            return it, []
        qids = [
            str(entry["id"])
            for entry in (data.get("search") or [])
            if isinstance(entry, dict) and isinstance(entry.get("id"), str)
        ]
        return it, qids

    search_results = await asyncio.gather(*(_search_one(it) for it in fallback_items))
    item_by_qid_candidates: list[tuple[dict[str, Any], list[str]]] = [
        (it, qids) for it, qids in search_results if qids
    ]
    all_fb_qids: list[str] = []
    seen_fb_qids: set[str] = set()
    for _, qids in item_by_qid_candidates:
        for qid in qids:
            if qid not in seen_fb_qids:
                seen_fb_qids.add(qid)
                all_fb_qids.append(qid)

    fb_entities: dict[str, dict[str, Any]] = {}
    for start in range(0, len(all_fb_qids), 50):
        chunk_qids = all_fb_qids[start : start + 50]
        async with sem:
            data = await safe_get_json(
                client,
                "https://www.wikidata.org/w/api.php",
                allowed_hosts=ALLOWED_WIKIDATA_HOSTS,
                params={
                    "action": "wbgetentities",
                    "ids": "|".join(chunk_qids),
                    "props": "claims|sitelinks|labels|aliases",
                    "languages": "en|es",
                    "sitefilter": "eswiki",
                    "format": "json",
                },
                rate_limiter=rate_limiter,
            )
        if isinstance(data, dict):
            for qid, ent in (data.get("entities") or {}).items():
                if isinstance(ent, dict):
                    fb_entities[qid] = ent

    for it, qids in item_by_qid_candidates:
        target_norms = {
            normalize_title_key(it.get("title") or ""),
            normalize_title_key(it.get("original_title") or ""),
        } - {""}
        for qid in qids:
            ent = fb_entities.get(qid)
            if not ent:
                continue
            if not _entity_matches_item(
                ent,
                media_type=it["media_type"],
                year=int(it["year"]),
                expected_imdb_id=None,
            ):
                continue
            # Require normalized label or alias match in en/es
            labels = ent.get("labels") or {}
            aliases = ent.get("aliases") or {}
            ent_titles: set[str] = set()
            for lang in ("en", "es"):
                lbl = (labels.get(lang) or {}).get("value")
                if isinstance(lbl, str):
                    ent_titles.add(normalize_title_key(lbl))
                for al in aliases.get(lang, []) or []:
                    if isinstance(al, dict) and isinstance(al.get("value"), str):
                        ent_titles.add(normalize_title_key(al["value"]))
            if not (target_norms & ent_titles):
                continue
            eswiki = ((ent.get("sitelinks") or {}).get("eswiki") or {}).get("title")
            if isinstance(eswiki, str) and eswiki.strip():
                eswiki_map[it["id"]] = eswiki.strip()
                break

    return eswiki_map


async def fetch_eswiki_summaries(
    client: httpx.AsyncClient,
    eswiki_map: dict[str, str],
    *,
    sem: asyncio.Semaphore,
    rate_limiter: AsyncRateLimiter,
) -> dict[str, str]:
    """Fetch and sanitize Spanish Wikipedia REST summaries for verified eswiki titles."""
    summaries: dict[str, str] = {}

    async def _fetch_one(item_id: str, article_title: str) -> None:
        slug = quote(article_title.replace(" ", "_"), safe="()!,'_-.")
        url = f"https://es.wikipedia.org/api/rest_v1/page/summary/{slug}"
        async with sem:
            data = await safe_get_json(
                client,
                url,
                allowed_hosts=ALLOWED_WIKIPEDIA_HOSTS,
                allow_same_host_redirects=True,
                rate_limiter=rate_limiter,
                retries=1,
            )
        if not isinstance(data, dict):
            return
        if data.get("type") == "disambiguation":
            return
        extract = data.get("extract")
        if not isinstance(extract, str):
            return
        cleaned = sanitize_plain_text(extract, max_len=500)
        if len(cleaned) < 40:
            return
        if "puede referirse a" in cleaned.lower():
            return
        if not is_spanish_text(cleaned):
            return
        summaries[item_id] = cleaned

    await asyncio.gather(*(_fetch_one(iid, title) for iid, title in eswiki_map.items()))
    return summaries


async def repair_poster_tmdb(
    client: httpx.AsyncClient,
    *,
    api_key: str,
    title: str,
    original_title: str,
    year: int,
    media_type: str,
    sem: asyncio.Semaphore,
) -> tuple[str | None, int | None, str | None]:
    """Search TMDB for exact title/year match and return (poster_url, tmdb_id, es_overview)."""
    if not api_key or media_type not in ("movie", "tv"):
        return None, None, None
    query = sanitize_plain_text(original_title or title, max_len=120)
    if not query:
        return None, None, None

    params: dict[str, Any] = {
        "api_key": api_key,
        "query": query,
        "language": "es-MX",
        "include_adult": "false",
    }
    if media_type == "movie":
        params["year"] = year
    else:
        params["first_air_date_year"] = year

    async with sem:
        data = await safe_get_json(
            client,
            f"https://api.themoviedb.org/3/search/{media_type}",
            allowed_hosts=ALLOWED_TMDB_API_HOSTS,
            params=params,
            retries=1,
        )
    if not isinstance(data, dict):
        return None, None, None
    target_norms = {normalize_title_key(title), normalize_title_key(original_title)} - {""}
    for hit in data.get("results") or []:
        if not isinstance(hit, dict):
            continue
        hit_id = hit.get("id")
        if not isinstance(hit_id, int) or hit_id <= 0:
            continue
        date_str = str(hit.get("release_date") or hit.get("first_air_date") or "")
        if len(date_str) < 4 or not date_str[:4].isdigit():
            continue
        if abs(int(date_str[:4]) - year) > 1:
            continue
        hit_norms = {
            normalize_title_key(str(hit.get("title") or hit.get("name") or "")),
            normalize_title_key(str(hit.get("original_title") or hit.get("original_name") or "")),
        } - {""}
        if not (target_norms & hit_norms):
            continue

        poster_path = hit.get("poster_path")
        poster_url: str | None = None
        if isinstance(poster_path, str) and POSTER_PATH_RE.fullmatch(poster_path):
            candidate = f"https://image.tmdb.org/t/p/w500{poster_path}"
            if is_safe_poster_url(candidate):
                ok, _, _ = await check_poster_live(client, candidate, sem=sem)
                if ok:
                    poster_url = candidate

        ov = sanitize_plain_text(str(hit.get("overview") or ""), max_len=500)
        es_ov = ov if len(ov) >= 40 and is_spanish_text(ov) else None
        return poster_url, hit_id, es_ov

    return None, None, None


@dataclass
class EnrichmentStats:
    total_rows: int = 0
    posters_audited: int = 0
    posters_ok_before: int = 0
    posters_broken_before: int = 0
    posters_empty_before: int = 0
    posters_unsafe_before: int = 0
    posters_repaired: int = 0
    posters_cleared_to_empty: int = 0
    posters_ok_after: int = 0
    posters_broken_after: int = 0
    posters_empty_after: int = 0
    posters_unsafe_after: int = 0
    tvmaze_enriched_director: int = 0
    tvmaze_enriched_cast: int = 0
    spanish_overviews_before: int = 0
    spanish_overviews_after: int = 0
    missing_director_before: int = 0
    missing_director_after: int = 0
    missing_cast_before: int = 0
    missing_cast_after: int = 0
    tmdb_verified_before: int = 0
    tmdb_verified_after: int = 0
    notes: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "total_rows": self.total_rows,
            "posters": {
                "audited": self.posters_audited,
                "before": {
                    "ok": self.posters_ok_before,
                    "broken_http": self.posters_broken_before,
                    "empty": self.posters_empty_before,
                    "unsafe": self.posters_unsafe_before,
                },
                "repaired": self.posters_repaired,
                "cleared_to_empty": self.posters_cleared_to_empty,
                "after": {
                    "ok": self.posters_ok_after,
                    "broken_http": self.posters_broken_after,
                    "empty": self.posters_empty_after,
                    "unsafe": self.posters_unsafe_after,
                },
            },
            "spanish_overviews": {
                "before": self.spanish_overviews_before,
                "after": self.spanish_overviews_after,
                "delta": self.spanish_overviews_after - self.spanish_overviews_before,
            },
            "metadata_completeness": {
                "missing_director_before": self.missing_director_before,
                "missing_director_after": self.missing_director_after,
                "tvmaze_director_filled": self.tvmaze_enriched_director,
                "missing_cast_before": self.missing_cast_before,
                "missing_cast_after": self.missing_cast_after,
                "tvmaze_cast_filled": self.tvmaze_enriched_cast,
            },
            "is_tmdb_verified": {
                "before": self.tmdb_verified_before,
                "after": self.tmdb_verified_after,
            },
            "notes": self.notes,
        }


async def enrich_and_repair_records(
    records: list[dict[str, Any]],
    *,
    tmdb_api_key: str = "",
    enrich_tvmaze: bool = True,
    enrich_spanish: bool = True,
    max_tvmaze_fetches: int | None = None,
    max_spanish_candidates: int | None = None,
    checkpoint_fn: Callable[[list[dict[str, Any]]], None] | None = None,
) -> EnrichmentStats:
    """Audit posters, repair broken URLs, enrich TVMaze credits, and add Spanish synopses.

    Mutates each dict in `records` in-place. Each dict follows the SQLite `titles`
    column model (`id`, `tmdb_id`, `title`, `original_title`, `media_type`, `year`,
    `overview`, `director`, `cast`, `poster_url`, `priority`, `is_tmdb_verified`).
    """
    stats = EnrichmentStats(total_rows=len(records))
    if not records:
        return stats

    def _log(msg: str) -> None:
        print(f"[catalog_enrichment] {msg}", file=sys.stderr, flush=True)

    await validate_enrichment_dns()

    stats.spanish_overviews_before = sum(1 for r in records if is_spanish_text(r["overview"]))
    stats.missing_director_before = sum(1 for r in records if not (r.get("director") or "").strip())
    stats.missing_cast_before = sum(1 for r in records if not r.get("cast"))
    stats.tmdb_verified_before = sum(1 for r in records if int(r.get("is_tmdb_verified") or 0) == 1)

    limits = httpx.Limits(max_connections=30, max_keepalive_connections=20)
    timeout = httpx.Timeout(connect=5.0, read=10.0, write=5.0, pool=10.0)
    headers = {"User-Agent": USER_AGENT}

    poster_sem = asyncio.Semaphore(16)
    imdb_sem = asyncio.Semaphore(8)
    wikidata_sem = asyncio.Semaphore(3)
    wikipedia_sem = asyncio.Semaphore(6)
    tmdb_sem = asyncio.Semaphore(6)
    tvmaze_sem = asyncio.Semaphore(4)

    imdb_limiter = AsyncRateLimiter(max_calls=12, period_seconds=1.0)
    tvmaze_limiter = AsyncRateLimiter(max_calls=17, period_seconds=10.0)
    wikidata_limiter = AsyncRateLimiter(max_calls=3, period_seconds=1.0)
    wikipedia_limiter = AsyncRateLimiter(max_calls=8, period_seconds=1.0)

    imdb_id_by_record: dict[str, str] = {}

    async with httpx.AsyncClient(
        headers=headers,
        timeout=timeout,
        follow_redirects=False,
        limits=limits,
    ) as client:
        # ------------------------------------------------------------------
        # Phase 1: Live audit EVERY poster URL in catalog
        # ------------------------------------------------------------------
        _log(f"Phase 1: Auditing {len(records)} poster URLs...")
        poster_checks = await asyncio.gather(
            *(check_poster_live(client, r["poster_url"], sem=poster_sem) for r in records)
        )
        stats.posters_audited = len(records)

        broken_indices: list[int] = []
        for idx, (_rec, (ok, _code, reason)) in enumerate(zip(records, poster_checks, strict=True)):
            if reason == "empty":
                stats.posters_empty_before += 1
                broken_indices.append(idx)
            elif reason == "unsafe":
                stats.posters_unsafe_before += 1
                broken_indices.append(idx)
            elif ok:
                stats.posters_ok_before += 1
            else:
                stats.posters_broken_before += 1
                broken_indices.append(idx)
        _log(
            f"Phase 1 done: ok={stats.posters_ok_before}, broken={stats.posters_broken_before}, "
            f"empty={stats.posters_empty_before}, unsafe={stats.posters_unsafe_before}"
        )

        # ------------------------------------------------------------------
        # Phase 2: TVMaze enrichment (director, cast, externals.imdb, poster fallback)
        # ------------------------------------------------------------------
        tvmaze_targets: list[tuple[int, int]] = []
        if enrich_tvmaze:
            for idx, rec in enumerate(records):
                if (
                    rec["media_type"] == "tv"
                    and int(rec["priority"]) < 100
                    and 2_000_000 < int(rec["tmdb_id"]) < 3_000_000
                    and (not (rec.get("director") or "").strip() or not rec.get("cast"))
                ):
                    tvmaze_targets.append((idx, int(rec["tmdb_id"]) - 2_000_000))
            if max_tvmaze_fetches is not None:
                tvmaze_targets = tvmaze_targets[:max_tvmaze_fetches]

        repaired_in_phase2: set[int] = set()
        tvmaze_done = 0

        async def _enrich_tvmaze_one(idx: int, tvmaze_id: int) -> None:
            nonlocal tvmaze_done
            url = f"https://api.tvmaze.com/shows/{tvmaze_id}?embed[]=cast&embed[]=crew"
            async with tvmaze_sem:
                data = await safe_get_json(
                    client,
                    url,
                    allowed_hosts=ALLOWED_TVMAZE_HOSTS,
                    rate_limiter=tvmaze_limiter,
                    retries=2,
                )
            tvmaze_done += 1
            if tvmaze_done % 200 == 0:
                _log(f"Phase 2 TVMaze progress: {tvmaze_done}/{len(tvmaze_targets)}")
            if not isinstance(data, dict):
                return
            rec = records[idx]
            director, cast, imdb_id, poster_cand = extract_tvmaze_director_and_cast(data)
            if director and not (rec.get("director") or "").strip():
                rec["director"] = director
                stats.tvmaze_enriched_director += 1
            if cast and not rec.get("cast"):
                rec["cast"] = cast
                stats.tvmaze_enriched_cast += 1
            if imdb_id:
                imdb_id_by_record[rec["id"]] = imdb_id
            if idx in broken_indices and poster_cand:
                ok, _, _ = await check_poster_live(client, poster_cand, sem=poster_sem)
                if ok:
                    rec["poster_url"] = poster_cand
                    repaired_in_phase2.add(idx)

        if tvmaze_targets:
            _log(f"Phase 2: Enriching {len(tvmaze_targets)} TVMaze shows...")
            await asyncio.gather(*(_enrich_tvmaze_one(idx, tid) for idx, tid in tvmaze_targets))
            _log(
                f"Phase 2 done: director+={stats.tvmaze_enriched_director}, "
                f"cast+={stats.tvmaze_enriched_cast}, imdb_ids={len(imdb_id_by_record)}"
            )

        # ------------------------------------------------------------------
        # Phase 3: Repair all broken / empty / unsafe posters
        # ------------------------------------------------------------------
        async def _repair_poster_one(idx: int) -> None:
            if idx in repaired_in_phase2:
                stats.posters_repaired += 1
                return

            rec = records[idx]
            # 1. Try TMDB if key is configured
            if tmdb_api_key:
                tmdb_poster, verified_id, es_ov = await repair_poster_tmdb(
                    client,
                    api_key=tmdb_api_key,
                    title=rec["title"],
                    original_title=rec["original_title"],
                    year=int(rec["year"]),
                    media_type=rec["media_type"],
                    sem=tmdb_sem,
                )
                if verified_id is not None:
                    rec["tmdb_id"] = verified_id
                    rec["is_tmdb_verified"] = 1
                if es_ov and not is_spanish_text(rec["overview"]):
                    rec["overview"] = es_ov
                if tmdb_poster:
                    rec["poster_url"] = tmdb_poster
                    stats.posters_repaired += 1
                    return

            # 2. For TVMaze shows not yet checked via TVMaze API, check show endpoint directly
            if rec["media_type"] == "tv" and 2_000_000 < int(rec["tmdb_id"]) < 3_000_000:
                show_id = int(rec["tmdb_id"]) - 2_000_000
                show_data = await safe_get_json(
                    client,
                    f"https://api.tvmaze.com/shows/{show_id}",
                    allowed_hosts=ALLOWED_TVMAZE_HOSTS,
                    rate_limiter=tvmaze_limiter,
                    retries=1,
                )
                if isinstance(show_data, dict):
                    _, _, imdb_id, cand = extract_tvmaze_director_and_cast(show_data)
                    if imdb_id:
                        imdb_id_by_record[rec["id"]] = imdb_id
                    if cand:
                        ok, _, _ = await check_poster_live(client, cand, sem=poster_sem)
                        if ok:
                            rec["poster_url"] = cand
                            stats.posters_repaired += 1
                            return

            # 3. Year-verified IMDb suggestion lookup
            imdb_id, poster_cand = await lookup_imdb_suggestion(
                client,
                rec["title"],
                rec["original_title"],
                int(rec["year"]),
                rec["media_type"],
                sem=imdb_sem,
                rate_limiter=imdb_limiter,
                cast=rec.get("cast") or [],
                director=rec.get("director") or "",
            )
            if imdb_id:
                imdb_id_by_record.setdefault(rec["id"], imdb_id)
            if poster_cand:
                ok, _, _ = await check_poster_live(client, poster_cand, sem=poster_sem)
                if ok:
                    rec["poster_url"] = poster_cand
                    stats.posters_repaired += 1
                    return

            # 4. Still broken -> clear to "" so zero 404 URLs remain
            if rec["poster_url"]:
                stats.posters_cleared_to_empty += 1
            rec["poster_url"] = ""

        if broken_indices:
            _log(f"Phase 3: Repairing {len(broken_indices)} broken/empty posters...")
            await asyncio.gather(*(_repair_poster_one(idx) for idx in broken_indices))
            _log(
                f"Phase 3 done: repaired={stats.posters_repaired}, "
                f"cleared_to_empty={stats.posters_cleared_to_empty}"
            )

        if checkpoint_fn is not None:
            _log("Saving post-Phase-3 checkpoint...")
            checkpoint_fn(records)

        # ------------------------------------------------------------------
        # Phase 4: Spanish synopsis enrichment via TMDB or Wikidata -> eswiki
        # ------------------------------------------------------------------
        if enrich_spanish:
            non_es_records = [
                r for r in records if int(r["priority"]) < 100 and not is_spanish_text(r["overview"])
            ]
            if max_spanish_candidates is not None:
                non_es_records = non_es_records[:max_spanish_candidates]
            _log(f"Phase 4: Enriching Spanish synopses for {len(non_es_records)} candidates...")

            # For IMDb movies without an IMDb tt-ID yet, resolve via year-verified IMDb suggestion
            movie_need_imdb = [
                r
                for r in non_es_records
                if r["media_type"] == "movie" and r["id"] not in imdb_id_by_record
            ]

            async def _resolve_movie_imdb(rec: dict[str, Any]) -> None:
                imdb_id, _ = await lookup_imdb_suggestion(
                    client,
                    rec["title"],
                    rec["original_title"],
                    int(rec["year"]),
                    "movie",
                    sem=imdb_sem,
                    rate_limiter=imdb_limiter,
                    cast=rec.get("cast") or [],
                    director=rec.get("director") or "",
                )
                if imdb_id:
                    imdb_id_by_record[rec["id"]] = imdb_id

            if movie_need_imdb:
                await asyncio.gather(*(_resolve_movie_imdb(r) for r in movie_need_imdb))
            _log(f"Phase 4a: Resolved {len(imdb_id_by_record)} IMDb tt-IDs total")

            # If TMDB key is configured, try TMDB es-MX overview first
            if tmdb_api_key:
                async def _try_tmdb_es(rec: dict[str, Any]) -> None:
                    _, verified_id, es_ov = await repair_poster_tmdb(
                        client,
                        api_key=tmdb_api_key,
                        title=rec["title"],
                        original_title=rec["original_title"],
                        year=int(rec["year"]),
                        media_type=rec["media_type"],
                        sem=tmdb_sem,
                    )
                    if verified_id is not None:
                        rec["tmdb_id"] = verified_id
                        rec["is_tmdb_verified"] = 1
                    if es_ov:
                        rec["overview"] = es_ov

                await asyncio.gather(*(_try_tmdb_es(r) for r in non_es_records))
                non_es_records = [r for r in non_es_records if not is_spanish_text(r["overview"])]

            if non_es_records:
                wd_input = [
                    {
                        "id": r["id"],
                        "title": r["title"],
                        "original_title": r["original_title"],
                        "year": int(r["year"]),
                        "media_type": r["media_type"],
                        "imdb_id": imdb_id_by_record.get(r["id"]),
                    }
                    for r in non_es_records
                ]
                eswiki_map = await resolve_wikidata_eswiki_batch(
                    client,
                    wd_input,
                    rate_limiter=wikidata_limiter,
                    sem=wikidata_sem,
                )
                _log(f"Phase 4b: Wikidata resolved {len(eswiki_map)} eswiki articles")
                summaries = await fetch_eswiki_summaries(
                    client,
                    eswiki_map,
                    sem=wikipedia_sem,
                    rate_limiter=wikipedia_limiter,
                )
                _log(f"Phase 4c: Wikipedia REST returned {len(summaries)} Spanish synopses")
                rec_by_id = {r["id"]: r for r in records}
                for rid, summary in summaries.items():
                    if rid in rec_by_id:
                        rec_by_id[rid]["overview"] = summary

        # ------------------------------------------------------------------
        # Phase 5: Final live verification of all non-empty posters + metrics
        # ------------------------------------------------------------------
        _log("Phase 5: Final live verification of all posters...")
        final_checks = await asyncio.gather(
            *(check_poster_live(client, r["poster_url"], sem=poster_sem) for r in records)
        )
        for rec, (ok, _code, reason) in zip(records, final_checks, strict=True):
            if reason == "empty":
                stats.posters_empty_after += 1
            elif reason == "unsafe":
                rec["poster_url"] = ""
                stats.posters_empty_after += 1
                stats.posters_cleared_to_empty += 1
            elif ok:
                stats.posters_ok_after += 1
            else:
                # Guarantee zero broken poster URLs remain
                rec["poster_url"] = ""
                stats.posters_empty_after += 1
                stats.posters_cleared_to_empty += 1

    stats.spanish_overviews_after = sum(1 for r in records if is_spanish_text(r["overview"]))
    stats.missing_director_after = sum(1 for r in records if not (r.get("director") or "").strip())
    stats.missing_cast_after = sum(1 for r in records if not r.get("cast"))
    stats.tmdb_verified_after = sum(1 for r in records if int(r.get("is_tmdb_verified") or 0) == 1)
    return stats


def load_catalog_records(db_path: Path) -> list[dict[str, Any]]:
    """Load all rows from an existing catalog.db as mutable record dicts."""
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        cols = {str(r[1]) for r in conn.execute("PRAGMA table_info(titles)").fetchall()}
        has_verified = "is_tmdb_verified" in cols
        rows = conn.execute("SELECT * FROM titles ORDER BY priority DESC, rating DESC, id ASC").fetchall()
        records: list[dict[str, Any]] = []
        for row in rows:
            prio = int(row["priority"])
            verified = int(row["is_tmdb_verified"]) if has_verified else (1 if prio >= 100 else 0)
            records.append(
                {
                    "id": str(row["id"]),
                    "tmdb_id": int(row["tmdb_id"]),
                    "title": str(row["title"]),
                    "original_title": str(row["original_title"]),
                    "media_type": str(row["media_type"]),
                    "year": int(row["year"]),
                    "runtime_minutes": int(row["runtime_minutes"]),
                    "genres": json.loads(row["genres_json"]),
                    "overview": str(row["overview"]),
                    "keywords": json.loads(row["keywords_json"]),
                    "director": str(row["director"]),
                    "cast": json.loads(row["cast_json"]),
                    "mood_tags": json.loads(row["mood_tags_json"]),
                    "original_language": str(row["original_language"]),
                    "rating": float(row["rating"]),
                    "poster_url": str(row["poster_url"]),
                    "platforms_mx": json.loads(row["platforms_json"]),
                    "priority": prio,
                    "is_tmdb_verified": verified,
                }
            )
        return records
    finally:
        conn.close()


def write_catalog_db(db_path: Path, records: list[dict[str, Any]]) -> None:
    """Write records to a fresh SQLite FTS5 catalog database and swap atomically."""
    tmp_path = db_path.with_suffix(".db.tmp")
    if tmp_path.exists():
        tmp_path.unlink()

    conn = sqlite3.connect(tmp_path)
    try:
        conn.executescript(
            """
            PRAGMA journal_mode=OFF;
            PRAGMA synchronous=OFF;

            CREATE TABLE titles (
                id TEXT PRIMARY KEY,
                tmdb_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                original_title TEXT NOT NULL,
                media_type TEXT NOT NULL,
                year INTEGER NOT NULL,
                runtime_minutes INTEGER NOT NULL,
                genres_json TEXT NOT NULL,
                overview TEXT NOT NULL,
                keywords_json TEXT NOT NULL,
                director TEXT NOT NULL,
                cast_json TEXT NOT NULL,
                mood_tags_json TEXT NOT NULL,
                original_language TEXT NOT NULL,
                rating REAL NOT NULL,
                poster_url TEXT NOT NULL,
                platforms_json TEXT NOT NULL,
                priority INTEGER NOT NULL DEFAULT 0,
                is_tmdb_verified INTEGER NOT NULL DEFAULT 0
            );

            CREATE INDEX idx_titles_browse ON titles (media_type, priority DESC, rating DESC);
            CREATE INDEX idx_titles_priority_rating ON titles (priority DESC, rating DESC);

            CREATE VIRTUAL TABLE titles_fts USING fts5(
                id UNINDEXED,
                title,
                original_title,
                director,
                cast_text,
                genres_text,
                keywords_text,
                overview,
                tokenize='unicode61 remove_diacritics 2'
            );
            """
        )

        with conn:
            for rec in records:
                poster = rec["poster_url"] if is_safe_poster_url(rec["poster_url"]) else ""
                clean_title = sanitize_plain_text(rec["title"], max_len=160)
                clean_orig = sanitize_plain_text(rec["original_title"], max_len=160)
                clean_overview = sanitize_plain_text(rec["overview"], max_len=600)
                clean_director = sanitize_plain_text(rec["director"], max_len=120)
                clean_genres = [
                    g for g in (sanitize_plain_text(str(x), max_len=60) for x in rec["genres"]) if g
                ]
                clean_keywords = [
                    k for k in (sanitize_plain_text(str(x), max_len=60) for x in rec["keywords"]) if k
                ]
                clean_cast = [
                    c for c in (sanitize_plain_text(str(x), max_len=80) for x in rec["cast"]) if c
                ]
                clean_moods = [
                    m for m in (sanitize_plain_text(str(x), max_len=60) for x in rec["mood_tags"]) if m
                ]
                conn.execute(
                    """
                    INSERT INTO titles (
                        id, tmdb_id, title, original_title, media_type, year,
                        runtime_minutes, genres_json, overview, keywords_json,
                        director, cast_json, mood_tags_json, original_language,
                        rating, poster_url, platforms_json, priority, is_tmdb_verified
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        rec["id"],
                        int(rec["tmdb_id"]),
                        clean_title,
                        clean_orig,
                        rec["media_type"],
                        int(rec["year"]),
                        int(rec["runtime_minutes"]),
                        json.dumps(clean_genres, ensure_ascii=False),
                        clean_overview,
                        json.dumps(clean_keywords, ensure_ascii=False),
                        clean_director,
                        json.dumps(clean_cast, ensure_ascii=False),
                        json.dumps(clean_moods, ensure_ascii=False),
                        rec["original_language"],
                        float(rec["rating"]),
                        poster,
                        json.dumps(rec["platforms_mx"], ensure_ascii=False),
                        int(rec["priority"]),
                        int(rec.get("is_tmdb_verified") or 0),
                    ),
                )
                conn.execute(
                    """
                    INSERT INTO titles_fts (
                        id, title, original_title, director, cast_text,
                        genres_text, keywords_text, overview
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        rec["id"],
                        clean_title,
                        clean_orig,
                        clean_director,
                        " ".join(clean_cast),
                        " ".join(clean_genres),
                        " ".join(clean_keywords),
                        clean_overview,
                    ),
                )

        conn.execute("INSERT INTO titles_fts(titles_fts) VALUES ('optimize');")
        conn.commit()
        conn.isolation_level = None
        conn.execute("VACUUM;")
    finally:
        conn.close()

    for attempt in range(4):
        try:
            tmp_path.replace(db_path)
            return
        except PermissionError:
            if attempt < 3:
                time.sleep(0.3 * (attempt + 1))
                continue
            src = sqlite3.connect(tmp_path)
            dst = sqlite3.connect(db_path)
            try:
                src.backup(dst)
            finally:
                dst.close()
                src.close()
            tmp_path.unlink(missing_ok=True)
            return
