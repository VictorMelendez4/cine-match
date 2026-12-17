# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Groups of 2 to 5 people (friends, couples, or family) in Mexico during movie night in the living room, passing a single phone or laptop around on the couch to decide quickly what to watch together.

## Product Purpose

Resolve *"¿qué vemos hoy?"* in under two minutes by collecting 2–3 favorite titles, optional avoided genres, and optional maximum runtime per participant, then computing a fair Top 5 streaming shortlist available in Mexico with per-person match scores and explanations.

## Positioning

Fairness-aware group movie and series recommender tailored to 7 regional catalogs (`MX`, `CO`, `AR`, `CL`, `PE`, `ES`, `US`) across 9 streaming platforms (Netflix, Prime Video, Max, Disney+, Apple TV, ViX, Paramount+, Crunchyroll, MUBI). Uses hybrid semantic embeddings (`paraphrase-multilingual-MiniLM-L12-v2` enriched with director, cast, decade, language, and mood tags), group fairness scoring (`0.7 * mean + 0.3 * min`), ephemeral multi-device QR/WebSocket rooms, and decision closers (voting, instant replacement, tie-breaker roulette, WhatsApp summary) without user accounts.

## Operating Context

Evening living-room movie night under dim or mixed ambient light; fast turn-taking on a shared mobile phone or laptop. Users toggle active Mexico streaming platforms, switch across 2–5 hairline-anchored participant tabs (`ParticipantTabs`), configure each person's picks and optional filters inside an unboxed workspace (`ParticipantWorkspace` + `TitleSearch`), and inspect the Top 5 consensus results (`Top5Results`) rendered cleanly on both desktop (`1280px`) and mobile (`390px`, two-row item header + body). Runs in Offline Demo Mode (50 curated MX titles) or live with a TMDB API key, with stateless API/UI cybersecurity protections and zero user accounts.

## Capabilities and Constraints

- Preserve the two-view flow:
  1. **Group session setup**: Unboxed Mexico platform switches (`PlatformSelector`), hairline-anchored 2–5 participant tabs (`ParticipantTabs`), open workspace (`ParticipantWorkspace` with bottom-bordered editable name, 3 direct `2:3` favorite slots, and open `Filtros opcionales` disclosure), unboxed searchable/filterable poster grid (`TitleSearch` with `AbortController` race-condition protection and `maxLength={100}`), and sticky bottom action bar.
  2. **Top 5 results view**: Unboxed hairline-divided ranked list (`Top5Results` with subtle `#1A1512` band on `#01`, inline metadata strip, strictest runtime limit note, borderless `3px` match rail, inline platform dot + label pairs, per-person match % and explanation, and two-row layout on `< 640px` viewports), plus return-to-edit action.
- Preserve all working behavior and accessible labels verified by `frontend/tests/App.test.tsx` (`Tanda`, `role="tab"` for participant tabs `Persona 1`/`Persona 2`/`Persona 3`, `Agregar persona`, `Ver Top 5`, validation message `Cada integrante necesita nombre y al menos 2 títulos elegidos.`, `Filtros opcionales`, `Duración máxima`, `Géneros a evitar`, `1 de 3 elegidos`, and `Top5Results` headings/percentages/platform labels/explanations).
- Stateless cybersecurity hardening without user accounts: strict Pydantic v2 schema validation (`extra="forbid"`, ASCII title ID regex, duplicate-ID rejection, control-char rejection), 64 KiB max request body middleware, sliding-window IP rate limiting with trusted-proxy handling, strict explicit-origin CORS (`allow_credentials=False`), security headers & CSP (`default-src 'none'` on API; production build CSP + `referrerPolicy="no-referrer"` + poster host allowlisting on frontend), SSRF outbound URL/DNS validation, bounded LRU embedding cache, and safe `4xx`/`500` responses without stack traces or secret leakage.
- Existing web stack: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide icons, FastAPI backend (`useGroupSession` hook, `urlSafety` utility, modular components).

## Brand Commitments

- Name: **Tanda MX** (primary wordmark **Tanda** with `MX` badge; Spanish UI). *"Tanda"* evokes both a cinema screening and taking turns (*"por tandas"*) on the living-room couch.
- Brand mark: Bespoke geometric split-aperture viewfinder (`BrandMark`) in tungsten amber (`#E89B3C`) and warm bone (`#F5EFE6`) centering a `5×5` amber square on `#1C1714` ground.
- Explicit user constraint: **Must NOT look like a Letterboxd copy** — zero 3-dot/circle marks (`#FF8000` / `#00E054` / `#40BCF4`), zero `#14181C` slate-blue dark ground, and zero `#00E054` green accent palette.

## Evidence on Hand

- Curated offline streaming catalog of 62 movies and series (`backend/app/data/mx_demo_catalog.json`), plus live TMDB API integration when `TMDB_API_KEY` is configured.
- Real multilingual vector recommendation engine (`backend/app/services/embeddings.py`, `backend/app/services/recommender.py`).
- No external testimonials, pricing, user counts, or marketing claims exist; do not fabricate any.

## Product Principles

- **Couch-first speed:** Passing one phone or laptop among 2–5 people must stay frictionless, scannable, and clear at a glance.
- **Unboxed visual discipline:** Zero nested cards ("cards within cards"); hierarchy relies on `1px` warm hairlines, open typographic rhythm, and restrained tonal banding.
- **Visible fairness:** Every participant's picks, vetoes, and individual match score remain legible so the group trusts the verdict.
- **Mexico-native catalog clarity:** Availability across Netflix, Prime Video, Max, Disney+, and Apple TV is primary operational data.
- **Stateless safety by default:** Harden every input, outbound request, and response header without introducing login friction or personal data retention.
- **Unmistakable own identity:** Purpose-built for group movie-night consensus, never borrowing Letterboxd's or a solo cinephile diary's visual signature.
