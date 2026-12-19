# Tanda MX

> **Recomendador grupal de películas y series adaptado al catálogo de streaming en México** | **Group movie & series recommender tailored to the Mexican streaming catalog**

[![CI](https://github.com/VictorMelendez4/cine-match/actions/workflows/ci.yml/badge.svg)](https://github.com/VictorMelendez4/cine-match/actions/workflows/ci.yml)
[![Python](https://img.shields.io/badge/Python-3.12+-blue.svg)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688.svg)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg)](https://react.dev/)
[![PWA](https://img.shields.io/badge/PWA-Installable-E89B3C.svg)](frontend/public/manifest.webmanifest)
[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg)](LICENSE)

[Español](#-español) · [English](#-english)

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/mobile-picker.png" alt="Tanda MX — Sesión grupal y plataformas" width="240" /><br /><sub><b>Sesión y plataformas (MX)</b></sub></td>
    <td align="center"><img src="docs/screenshots/mobile-room-qr.png" alt="Tanda MX — Sala en vivo con código QR" width="240" /><br /><sub><b>Sala en vivo + QR</b></sub></td>
    <td align="center"><img src="docs/screenshots/mobile-top5.png" alt="Tanda MX — Top 5 Premiere y votación" width="240" /><br /><sub><b>Top 5 Premiere + votación</b></sub></td>
  </tr>
</table>

---

## Español

### ¿Qué es Tanda MX?
**Tanda MX** (*"Tanda"*: función de cine y toma de turnos en sala) resuelve el clásico dilema de *"¿qué vemos hoy?"* cuando hay de **2 a 5 personas** en el sillón con gustos distintos. Cada integrante elige **2–3 títulos que ama**, indica los **géneros que quiere evitar** y su **duración máxima**. El motor combina sus perfiles mediante **embeddings vectoriales** y propone el **Top 5** que mejor satisface a todo el grupo, filtrado automáticamente por las plataformas disponibles en **México**.

### Características principales
- **Sesión local o multidispositivo en vivo (2 a 5 personas):** Úsalo en una sola pantalla o toca **Sala en vivo** para generar un código corto y **QR** y que cada persona elija sus favoritos desde su propio teléfono con sincronización por WebSocket (sin cuentas, expira a las 2 h).
- **Motor de gustos v2 con equidad (*Fairness-Aware*):** Usa `paraphrase-multilingual-MiniLM-L12-v2` enriquecido con director, reparto, década, idioma y vibra; combina similitud híbrida (`0.55 * centroide + 0.45 * favorito más cercano`), puntaje justo de grupo (`0.7 * promedio + 0.3 * mínimo`) y ajuste por **Vibra de hoy** (*Ligera, Tensa, Para pensar, Épica, Clásico/Nostalgia*).
- **Mercado ampliado (7 países y 9 plataformas):** Selector de región (`MX`, `CO`, `AR`, `CL`, `PE`, `ES`, `US`) y filtro por **Netflix, Amazon Prime Video, Max, Disney+, Apple TV, ViX, Paramount+, Crunchyroll y MUBI**.
- **Cierre rápido de decisión:** Votación `👍` / `👎` por título, botón **Ya la vimos** para reemplazar al instante, **Ruleta de desempate** y botón **Copiar para WhatsApp**.
- **TMDB API + Modo Demo Offline:** Funciona de inmediato sin API key gracias al catálogo curado offline de 62 títulos (`mx_demo_catalog.json`), o en vivo conectando tu API key gratuita de [TMDB](https://www.themoviedb.org/settings/api) (incluyendo créditos y expansión de `/recommendations`).
- **Identidad y diseño *Consola de Sala Nocturna* (sin tarjetas anidadas):** Emblema geométrico propio de apertura dividida (`BrandMark`), tipografía `Albert Sans` + `JetBrains Mono`, navegación por pestañas con línea base (`ParticipantTabs`), espacio abierto sin tarjetas anidadas (`ParticipantWorkspace`), cuadrícula editorial (`TitleSearch`) y lista `Top5Results` dividida por líneas finas con diseño móvil en dos filas (`390px`) y escritorio (`1280px`), sin similitud visual con Letterboxd.

- **PWA instalable y CI automático:** Lista para instalar en pantalla de inicio en Android/iOS (`manifest.webmanifest` + Service Worker sin cachear `/api/*`) y validada en cada push con GitHub Actions (`pytest`, `ruff`, `vitest`, `eslint` y `vite build`).

### Endurecimiento de Seguridad (Sin Cuentas de Usuario)
Tanda MX mantiene una arquitectura **100% sin estado y sin cuentas ni inicio de sesión**, endurecida en backend y frontend:
- **Validación estricta (Pydantic v2):** `extra="forbid"`, validación ASCII de IDs (`^(movie|tv):[1-9][0-9]{0,9}$`), rechazo de IDs duplicados por participante y bloqueo de caracteres de control (`422`).
- **Control de tamaño y abuso:** Límite de cuerpo de solicitud de **64 KiB** (`413` / `400` ante `Content-Length` inválido) y limitador de tasa por ventana deslizante (`SlidingWindowRateLimiter`, `429` + `Retry-After`) con soporte explícito de `TRUSTED_PROXY_IPS`.
- **CORS estricto y cabeceras de seguridad:** Orígenes explícitos (`allow_credentials=False`, nunca `*`), `Content-Security-Policy` (`default-src 'none'` en API y CSP estricto inyectado en build de Vite), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `COOP`/`CORP` y `Cache-Control: no-store` en `/api/recommend` y errores.
- **Protección SSRF y URLs seguras:** Validación HTTPS + resolución DNS anti-reencaminamiento hacia `api.themoviedb.org` en llamadas en vivo, allowlist de hosts de pósters en backend y frontend (`isSafePosterUrl` + `referrerPolicy="no-referrer"`), caché LRU acotada de embeddings y respuestas de error seguras sin trazas internas ni fuga de secretos (`SecretStr` para `TMDB_API_KEY`).

### Stack Tecnológico
- **Backend:** Python 3.12, FastAPI, Pydantic v2, `sentence-transformers`, NumPy, HTTPX.
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, PWA.
- **Calidad, CI y Seguridad:** GitHub Actions, `pytest`, `ruff`, `pip-audit`, `vitest`, `eslint`, `npm audit`.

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

### What is Tanda MX?
**Tanda MX** (*"Tanda"*: cinema screening and taking turns together) solves the classic *"what should we watch tonight?"* dilemma for groups of **2 to 5 people** sharing a living-room screen. Each participant picks **2–3 titles they love**, optional **genres to avoid**, and an optional **maximum runtime**. The engine combines their taste profiles using **vector embeddings** and recommends the **Top 5** movies or series that best satisfy the entire group, automatically filtered by streaming availability in **Mexico**.

### Key Features
- **Group Session (2–5 people):** Individual profiles with 2–3 favorite titles, avoided genres, and max runtime (strictest group limit is enforced automatically).
- **Fairness-Aware Vector Similarity:** Powered by the free multilingual `paraphrase-multilingual-MiniLM-L12-v2` model (`sentence-transformers`) and NumPy cosine similarity, blending group average and worst-case member satisfaction (`0.7 * mean + 0.3 * min`).
- **Per-Person Explanations:** Displays overall group match %, individual match %, and a tailored explanation of why each member will enjoy every Top 5 pick.
- **Mexico Streaming Catalog (`watch_region=MX`):** Filters automatically across **Netflix, Amazon Prime Video, Max, Disney+, and Apple TV**.
- **TMDB API + Offline Demo Mode:** Works out-of-the-box with zero API keys using a curated offline Mexico catalog (`mx_demo_catalog.json`), or live using a free [TMDB](https://www.themoviedb.org/settings/api) API key.
- **Unboxed *Consola de Sala Nocturna* Identity:** Custom geometric split-aperture viewfinder mark (`BrandMark`), `Albert Sans` + `JetBrains Mono` typography, hairline-anchored `ParticipantTabs`, unboxed `ParticipantWorkspace` (zero nested cards), editorial `TitleSearch` poster grid, and hairline-divided `Top5Results` with a clean two-row mobile layout (`390px`) and desktop view (`1280px`)—with zero Letterboxd resemblance.

- **Installable Mobile PWA & CI:** Ready to add to Android/iOS home screens (`manifest.webmanifest` + app-shell Service Worker that never caches `/api/*`) with automated GitHub Actions CI (`pytest`, `ruff`, `vitest`, `eslint`, and `vite build`).

### Stateless Cybersecurity Hardening (No User Accounts)
Tanda MX remains **100% stateless with zero user accounts or logins**, hardened across API and UI:
- **Strict Input & Schema Validation (Pydantic v2):** `extra="forbid"`, ASCII-only title ID regex (`^(movie|tv):[1-9][0-9]{0,9}$`), duplicate favorite ID rejection per participant, and ASCII control-character rejection (`422`).
- **Body Size & Rate Limiting:** **64 KiB** request body limit (`413` / `400` on invalid `Content-Length`) and in-memory sliding-window rate limiting (`SlidingWindowRateLimiter`, `429` + `Retry-After`) with explicit `TRUSTED_PROXY_IPS` handling.
- **Strict CORS & Security Headers:** Explicit allowlisted origins (`allow_credentials=False`, never `*`), `Content-Security-Policy` (`default-src 'none'` on API responses; strict CSP injected into Vite production builds), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `COOP`/`CORP`, and `Cache-Control: no-store` on `/api/recommend` and errors.
- **SSRF & Output Safety:** HTTPS + DNS-validated outbound URL allowlisting (`api.themoviedb.org`) on live TMDB calls, client/backend poster host allowlisting (`isSafePosterUrl` + `referrerPolicy="no-referrer"`), bounded LRU embedding cache, and safe error handlers with zero stack traces, internal paths, or secret leakage (`SecretStr` for `TMDB_API_KEY`).

### Tech Stack
- **Backend:** Python 3.12, FastAPI, Pydantic v2, `sentence-transformers`, NumPy, HTTPX.
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, PWA.
- **Quality, CI & Security:** GitHub Actions, `pytest`, `ruff`, `pip-audit`, `vitest`, `eslint`, `npm audit`.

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

## Despliegue gratuito (todo en un solo servicio)

El repositorio incluye [`render.yaml`](render.yaml) para desplegar **frontend + backend + WebSockets en una sola URL** (sin Docker) en el plan gratuito de Render:

1. Entra a [render.com/deploy](https://render.com/deploy?repo=https://github.com/VictorMelendez4/cine-match) con tu cuenta de GitHub.
2. Render detectará `render.yaml`, compilará `frontend/dist`, instalará el backend Python y levantará `uvicorn` con `SERVE_FRONTEND=true`.
3. (Opcional) Agrega `TMDB_API_KEY` en las variables de entorno si quieres usar el catálogo en vivo de TMDB en lugar del modo demo (`DEMO_MODE=true`).

