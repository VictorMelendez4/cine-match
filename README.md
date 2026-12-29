# Kinori

> **Recomendador interactivo de películas y series (Solo, Pareja, Amigos y Familia) adaptado al streaming en Latinoamérica, España y EE. UU.** | **Interactive movie & series recommender (Solo, Couple, Friends & Family) tailored to regional streaming catalogs**

[![Python](https://img.shields.io/badge/Python-3.12+-blue.svg)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688.svg)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg)](https://react.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg)](LICENSE)

[Español](#-español) · [English](#-english)

---

## Español

### ¿Qué es Kinori?
**Kinori** resuelve el clásico dilema de *"¿qué vemos hoy?"* tanto en **modo Solo** (mazo rápido de 8 cartas para 1 persona) como en **Pareja, Amigos o Familia** (2 a 5 personas en 1 celular o cada quien desde su teléfono con código y QR). Cada integrante parte de sus **favoritas**, **vibra**, **formato** y **duración máxima**; el motor combina sus perfiles mediante **embeddings vectoriales** (con fallback ligero en NumPy para despliegues serverless como Vercel) y propone la mejor opción disponible en tus plataformas.

### Características principales
- **4 modos de juego:** **Solo** (8 cartas, 1 Súper Sí instantáneo, Final y ruleta), **Pareja** (8 cartas + rescate adaptativo), **Amigos** (12 cartas + veto secreto) y **Familia** (10 cartas sin terror/crimen/thrillers fuertes).
- **Sesión local o multidispositivo en vivo:** Úsalo en una sola pantalla o crea una sala con código de 6 caracteres y **QR** (sincronización WebSocket con fallback automático de polling HTTP cada 2.5 s en entornos serverless como Vercel + Supabase).
- **Cuentas opcionales en la nube (Supabase):** Juega siempre sin cuenta o inicia sesión opcionalmente para sincronizar favoritas, *Por ver*, vistas e historial entre dispositivos.
- **Mercado ampliado (7 países y 9 plataformas):** Selector de región (`MX`, `CO`, `AR`, `CL`, `PE`, `ES`, `US`) y filtro por **Netflix, Amazon Prime Video, Max, Disney+, Apple TV, ViX, Paramount+, Crunchyroll y MUBI**.
- **Cierre rápido de decisión:** Votación secreta, ruleta de desempate, tarjeta PNG compartible y resumen para WhatsApp.
- **TMDB API + Catálogo Local FTS5:** Funciona de inmediato con el catálogo local curado (`catalog.db` + `catalog_embeddings.npz`) o en vivo conectando tu API key gratuita de [TMDB](https://www.themoviedb.org/settings/api).

### Endurecimiento de Seguridad
Kinori endurece API y frontend tanto en modo sin cuenta como con cuentas opcionales de Supabase:
- **Validación estricta (Pydantic v2):** `extra="forbid"`, validación ASCII de IDs (`^(movie|tv):[1-9][0-9]{0,9}$`), rechazo de IDs duplicados por participante y bloqueo de caracteres de control (`422`).
- **Control de tamaño y abuso:** Límite de cuerpo de solicitud de **64 KiB** (`413` / `400` ante `Content-Length` inválido) y limitador de tasa por ventana deslizante (`SlidingWindowRateLimiter`, `429` + `Retry-After`) con soporte explícito de `TRUSTED_PROXY_IPS`.
- **CORS estricto y cabeceras de seguridad:** Orígenes explícitos (`allow_credentials=False`, nunca `*`), `Content-Security-Policy` (`default-src 'none'` en API y CSP estricto inyectado en build de Vite), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `COOP`/`CORP` y `Cache-Control: no-store` en `/api/recommend` y errores.
- **Protección SSRF y URLs seguras:** Validación HTTPS + resolución DNS anti-reencaminamiento hacia `api.themoviedb.org` en llamadas en vivo, allowlist de hosts de pósters en backend y frontend (`isSafePosterUrl` + `referrerPolicy="no-referrer"`), caché LRU acotada de embeddings y respuestas de error seguras sin trazas internas ni fuga de secretos (`SecretStr` para `TMDB_API_KEY`).

### Stack Tecnológico
- **Backend:** Python 3.12, FastAPI, Pydantic v2, `sentence-transformers`, NumPy, HTTPX.
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons.
- **Calidad y Seguridad:** `pytest`, `ruff`, `pip-audit`, `vitest`, `eslint`, `npm audit`.

### Instalación y Ejecución Local (Sin Docker)

#### 1. Clonar el repositorio y configurar variables
```bash
git clone https://github.com/VictorMelendez4/cine-match.git
cd cine-match
cp .env.example .env   # Opcional: agrega tu TMDB_API_KEY o ajusta CORS/límites en .env
```

#### 2. Backend (FastAPI)
```bash
cd backend
python -m venv .venv
# Linux/macOS:
source .venv/bin/activate
# Windows PowerShell:
# .\.venv\Scripts\Activate.ps1

pip install -e ".[dev]"
uvicorn app.main:app --reload --port 8000
```

#### 3. Frontend (Vite + React)
En otra terminal:
```bash
cd frontend
npm install
npm run dev
```
Abre **http://localhost:5173** en tu navegador.

#### Arranque rápido en un solo paso
- **Linux/macOS:** `./scripts/dev.sh`
- **Windows PowerShell:** `.\scripts\dev.ps1`

### Pruebas, Linters y Auditoría de Seguridad
```bash
# Backend
cd backend
pytest
ruff check .
pip-audit

# Frontend
cd frontend
npm test
npm run lint
npm run build
npm audit --audit-level=high
```

---

## English

### What is Kinori?
**Kinori** solves the classic *"what should we watch tonight?"* dilemma across **Solo**, **Couple**, **Friends**, and **Family** modes — on a single shared screen or across multiple phones using a 6-character code and QR. It blends semantic embeddings (with a lightweight pure-NumPy centroid fallback for serverless deployments like Vercel) and filters automatically across 7 regional streaming catalogs.

### Key Features
- **Group Session (2–5 people):** Individual profiles with 2–3 favorite titles, avoided genres, and max runtime (strictest group limit is enforced automatically).
- **Fairness-Aware Vector Similarity:** Powered by the free multilingual `paraphrase-multilingual-MiniLM-L12-v2` model (`sentence-transformers`) and NumPy cosine similarity, blending group average and worst-case member satisfaction (`0.7 * mean + 0.3 * min`).
- **Per-Person Explanations:** Displays overall group match %, individual match %, and a tailored explanation of why each member will enjoy every Top 5 pick.
- **Mexico Streaming Catalog (`watch_region=MX`):** Filters automatically across **Netflix, Amazon Prime Video, Max, Disney+, and Apple TV**.
- **TMDB API + Offline Demo Mode:** Works out-of-the-box with zero API keys using a curated offline Mexico catalog (`mx_demo_catalog.json`), or live using a free [TMDB](https://www.themoviedb.org/settings/api) API key.
- **Unboxed *Consola de Sala Nocturna* Identity:** Custom geometric split-aperture viewfinder mark (`BrandMark`), `Albert Sans` + `JetBrains Mono` typography, hairline-anchored `ParticipantTabs`, unboxed `ParticipantWorkspace` (zero nested cards), editorial `TitleSearch` poster grid, and hairline-divided `Top5Results` with a clean two-row mobile layout (`390px`) and desktop view (`1280px`)—with zero Letterboxd resemblance.

### Stateless Cybersecurity Hardening
Kinori hardens every input, outbound request, and response header across API and UI:
- **Strict Input & Schema Validation (Pydantic v2):** `extra="forbid"`, ASCII-only title ID regex (`^(movie|tv):[1-9][0-9]{0,9}$`), duplicate favorite ID rejection per participant, and ASCII control-character rejection (`422`).
- **Body Size & Rate Limiting:** **64 KiB** request body limit (`413` / `400` on invalid `Content-Length`) and in-memory sliding-window rate limiting (`SlidingWindowRateLimiter`, `429` + `Retry-After`) with explicit `TRUSTED_PROXY_IPS` handling.
- **Strict CORS & Security Headers:** Explicit allowlisted origins (`allow_credentials=False`, never `*`), `Content-Security-Policy` (`default-src 'none'` on API responses; strict CSP injected into Vite production builds), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `COOP`/`CORP`, and `Cache-Control: no-store` on `/api/recommend` and errors.
- **SSRF & Output Safety:** HTTPS + DNS-validated outbound URL allowlisting (`api.themoviedb.org`) on live TMDB calls, client/backend poster host allowlisting (`isSafePosterUrl` + `referrerPolicy="no-referrer"`), bounded LRU embedding cache, and safe error handlers with zero stack traces, internal paths, or secret leakage (`SecretStr` for `TMDB_API_KEY`).

### Tech Stack
- **Backend:** Python 3.12, FastAPI, Pydantic v2, `sentence-transformers`, NumPy, HTTPX.
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons.
- **Quality & Security:** `pytest`, `ruff`, `pip-audit`, `vitest`, `eslint`, `npm audit`.

### Local Setup & Run (No Docker)

#### 1. Clone the repository & configure environment
```bash
git clone https://github.com/VictorMelendez4/cine-match.git
cd cine-match
cp .env.example .env   # Optional: add your TMDB_API_KEY or tune CORS/limits in .env
```

#### 2. Backend (FastAPI)
```bash
cd backend
python -m venv .venv
# Linux/macOS:
source .venv/bin/activate
# Windows PowerShell:
# .\.venv\Scripts\Activate.ps1

pip install -e ".[dev]"
uvicorn app.main:app --reload --port 8000
```

#### 3. Frontend (Vite + React)
In a separate terminal:
```bash
cd frontend
npm install
npm run dev
```
Open **http://localhost:5173** in your browser.

#### One-step dev launcher
- **Linux/macOS:** `./scripts/dev.sh`
- **Windows PowerShell:** `.\scripts\dev.ps1`

### Tests, Linters & Security Audits
```bash
# Backend
cd backend
pytest
ruff check .
pip-audit

# Frontend
cd frontend
npm test
npm run lint
npm run build
npm audit --audit-level=high
```
