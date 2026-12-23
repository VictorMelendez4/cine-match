# Auditoría de Catálogo, Proveedor TMDB en Vivo, Seguridad y Terceros — **Sala**

> **Alcance (R3 + R4):** Métricas comparativas antes/después sobre `backend/app/data/catalog.db`, verificación en vivo HTTP 200 de pósteres, estado de la integración TMDB en vivo, invariantes de seguridad R4 y auditoría completa de dependencias, scripts y recursos externos.

---

## 1. Auditoría y Mejora de `catalog.db` (Antes vs. Después)

### 1.1 Métricas comparativas (`backend/app/data/catalog.db`)

| Métrica | Estado Inicial (`BASELINE.md`) | Estado Final Verificado (M2/M4) | Cambio |
|---|---:|---:|---|
| **Total de títulos** | 2,059 (`1,031` pelis, `1,028` series) | **2,059** (`1,031` pelis, `1,028` series) | Íntegro, `0` duplicados |
| **Índice FTS5 (`titles_fts`)** | 2,059 filas | **2,059 filas** (`unicode61 remove_diacritics 2`) | Sincronizado 1:1 |
| **Tamaño DB** | — | **3,656.0 KB** (`VACUUM` + intercambio atómico `.tmp`) | Optimizado |
| **Columna `is_tmdb_verified`** | Inexistente | **`100` verificados (`priority=100`), `1,959` sintéticos (`0`)** | Nuevo esquema + `get_unverified_tmdb_ids()` |
| **Pósteres en hosts permitidos (`ALLOWED_POSTER_HOSTS`)** | 2,057 / 2,057 no vacíos | **2,056 / 2,056 no vacíos** (`0` fuera de allowlist) | **100% allowlisted** |
| **Pósteres vacíos (`""`)** | 2 (`movie:7463560` *The Big Lebowski*, `tv:2001124` *Becoming Human*) | **3** (los 2 anteriores **reparados**; 3 IMDb irrecuperables limpiados a `""`) | **0 enlaces rotos 404** |
| **Pósteres verificados HTTP 200 en vivo** | Muestra IMDb con **~8.4% HTTP 404** (`9/107`, ej. *Contratiempo*, *Hable con ella*, etc.) | **2,056 / 2,056 HTTP 200 (`image/*`) — 0 fallos** | **100% salud en vivo** |
| **Sinopsis en español (`is_spanish_text`)** | **100 / 2,059 (`4.86%`)** (solo flagship) | **1,703 / 2,059 (`82.71%`)** | **+1,603 sinopsis (+16×)** |
| — Flagship (`priority = 100`) | 100 / 100 (100%) | **100 / 100 (100.0%)** | Sin cambios |
| — IMDb Top 1000 (`priority = 20`) | 0 / 961 (0%) | **888 / 961 (92.40%)** | **+888 en español** |
| — TVMaze (`priority = 10`) | 0 / 998 (0%) | **715 / 998 (71.64%)** | **+715 en español** |
| **TVMaze `director` / creador** | 0 / 998 (`0.0%`) | **909 / 998 (`91.08%`)** | **+909 créditos** |
| **TVMaze `cast` (reparto)** | 0 / 998 (`0.0%`) | **986 / 998 (`98.80%`)** | **+986 elencos** |

### 1.2 Distribución exacta de hosts de póster y verificación en vivo

- **`image.tmdb.org`**: `45` (flagship)
- **`m.media-amazon.com`**: `1,011` (`52` flagship + `958` IMDb + `1` reparado TVMaze)
- **`static.tvmaze.com`**: `1,000` (`3` flagship + `997` TVMaze)
- **Vacío (`""`, fallback tipográfico `Poster.tsx`)**: `3` (`movie:8083244` *Uri: The Surgical Strike*, `movie:1118057` *Baby*, `movie:1868363` *Tky goddofzzu*)
- **Verificación HTTP en vivo ejecutada en M4** (2,056 solicitudes concurrentes vía `check_poster_live`, HTTPS sin redirecciones):
  - **2,056 / 2,056** respondieron HTTP `200`/`206` con `Content-Type: image/*` (**0 fallos**).
  - Confirmados reparados con HTTP 200: `movie:4086885` (*Contratiempo*), `movie:5371556` (*Rosemary's Baby*), `movie:8533376` (*Hable con ella*), `movie:2654410` (*The Hustler*), `movie:4648729` (*The Verdict*), `movie:4490374` (*Spoorloos*), `movie:1804463` (*Badhaai ho*), `movie:6306479` (*Forushande*), `movie:4338893` (*Majo no takkybin*), `movie:7463560` (*The Big Lebowski*) y `tv:2001124` (*Becoming Human*).
- **Pruebas automatizadas de catálogo (`backend/tests/test_catalog_audit.py`):** 7/7 pruebas en verde verificando esquema `is_tmdb_verified`, compatibilidad retroactiva, 0 URLs fuera de allowlist, 0 caracteres de control / etiquetas HTML residuales, integridad FTS5 (`cuaron` -> *Roma*, `Gael Garcia` -> *Amores Perros*) y umbrales mínimos de español/créditos.

---

## 2. Integración y Verificación del Proveedor Externo en Vivo (TMDB)

- **Estado del entorno actual:** `TMDB_API_KEY` **no está configurada** en el entorno de ejecución (`tmdb_api_key_configured: false`, `DEMO_MODE=true`), por lo que en vivo la aplicación opera en modo seguro `"demo"` respaldado por `catalog.db`.
- **Arquitectura de la integración (`backend/app/services/tmdb_client.py` + `home_feed.py` + `routers/game.py`):**
  - Activación estricta: solo cuando `not settings.demo_mode and bool(settings.tmdb_api_key.get_secret_value().strip())`.
  - Seguridad SSRF/egreso: todas las llamadas validan URL contra `ALLOWED_TMDB_API_HOSTS = {"api.themoviedb.org"}` con `resolve_dns=True` (bloqueo de IP privadas/loopback/link-local), `follow_redirects=False` y timeouts explícitos (`connect=3.0s, read=5.0s`).
  - Rendimiento y cuotas: caché LRU en memoria acotada (`_detail_cache_max = 1024`, TTL `900s` por `(media_type, tmdb_id, region)`) y concurrencia acotada (`asyncio.Semaphore(6)`) en `_fetch_details_batch`.
  - Protección contra IDs sintéticos: `get_candidate_pool` consulta `catalog_db.get_unverified_tmdb_ids()` (basado en la columna `is_tmdb_verified = 0`, no en heurísticas numéricas) para no consultar `/recommendations` con IDs locales de IMDb/TVMaze.
  - Cobertura de endpoints: `/api/search` (`/search/multi`), `/api/recommend`, `/api/game/deck`, `/api/game/rescue` (`/discover/{movie|tv}` + `/recommendations`) y `/api/game/home` + `/api/game/solo-pick` (`get_trending_and_discover` en `home_feed.py` con mezcla regional y degradación limpia ante timeout/error).
- **Verificación automatizada (`backend/tests/test_tmdb_live.py` + `test_security.py`):**
  - **3 pruebas simuladas (`httpx` mock) en verde:** caché LRU+TTL+semáforo, omisión de IDs `is_tmdb_verified=0`, integración de `home_feed` / `solo_pick` en vivo y degradación segura a `catalog.db` ante `ReadTimeout` o redirecciones SSRF `302`.
  - **1 prueba real (`test_tmdb_live_smoke_when_api_key_present`):** omitida limpiamente (`skipped`) al no existir `TMDB_API_KEY` en el entorno.

---

## 3. Verificación de Invariantes de Seguridad y Privacidad (R4)

| Invariante R4 | Mecanismo verificado en código | Evidencia automatizada / E2E |
|---|---|---|
| **Validación estricta `extra="forbid"`** | Todos los modelos de entrada en `backend/app/models/schemas.py` y `game_schemas.py` declaran `ConfigDict(extra="forbid")`, regex `TITLE_ID_RE`, `ROOM_CODE_RE` y `clean_no_control_chars`. | `test_security.py` (46 tests), `test_game.py::test_max_runtime_*` (`422` ante campos extra). |
| **Allowlist de pósteres y CSP** | Backend `url_safety.py`: `ALLOWED_POSTER_HOSTS = {"image.tmdb.org", "static.tvmaze.com", "m.media-amazon.com"}` (HTTPS, sin puertos/credenciales/query/fragmento). Frontend `urlSafety.ts` + `vite.config.ts` (`PRODUCTION_CSP` y `PREVIEW_CSP`) replican exactamente los mismos hosts; `<img referrerPolicy="no-referrer">` en `Poster.tsx` y `ParticipantTabs.tsx`. | `test_security.py`, `test_catalog_audit.py`, `App.test.tsx`, E2E Chrome (`0` violaciones CSP / `0` imgs rotas). |
| **Enlaces externos seguros** | Todos los `<a target="_blank">` en `Top5Results.tsx`, `RevealCard.tsx`, `TitleDetailModal.tsx`, `WatchlistDrawer.tsx` llevan `rel="noopener noreferrer"`. | `App.test.tsx` + verificación DOM en vivo en los 23 estados Chrome CDP (`badLinks: []`). |
| **Secreto de voto y propuesta en servidor hasta `reveal`** | `GameRoomPublicState.to_public()` fuerza `reveal = None` mientras `phase != "reveal"`; `GameMemberPublic` solo expone booleanos (`has_proposed`, `has_vetoed`, `has_voted`, `swiped_count`, `used_super_yes`); `deck_reasons` es estrictamente neutral; `GET /rooms/{code}/me` requiere `X-Room-Token` validado con `hmac.compare_digest` y devuelve únicamente los secretos del llamante. | `test_game.py` (`test_friends_mode_*`, `test_get_member_me_*`, `test_phase_guards_*`), E2E WS (`FinalVote` no filtra ganador ni votos). |
| **Cero cuentas y cero PII en servidor** | Sin registro, correo, contraseña ni base de datos de usuarios; salas efímeras LRU en memoria (`max_rooms=500`, `ttl=7200s`) con locks por sala acotados por refcount (`room_op_lock` + `_prune_orphan_op_locks_locked`); `Cache-Control: no-store` en `/api/recommend`, `/api/rooms*`, `/api/game/rooms*`, `/api/game/deck`, `/api/game/rescue`, `/api/game/finalize` y respuestas `>= 400`. | `test_security.py::test_game_rate_limit_buckets_and_no_store_headers`, `test_game.py::test_room_op_locks_do_not_leak_on_404_or_leave`. |
| **Rate limiting y límites de carga / WS** | `SlidingWindowRateLimiter` con buckets explícitos para todas las rutas `/api/game/*`, `MaxBodySizeMiddleware` (`65,536` bytes incluso en `chunked`), límite WS `<= 512` bytes UTF-8 (`len(msg.encode("utf-8")) > 512` -> `code=1009`) y validación de `Origin` (permitiendo dev `:5173` y preview `:4173`, rechazando orígenes externos) en `/api/rooms/{code}/ws` y `/api/game/rooms/{code}/ws`. | `test_security.py` (payload `413`, chunked `413`, `Content-Length` inválido `400`, rate limit `429`, WS `1009` incluso multibyte, rechazo `Origin` y `test_default_cors_origins_allow_vite_preview_ws_and_reject_untrusted_origin`). |

---

## 4. Auditoría de Dependencias, Scripts y Recursos Externos (Cero Puertas Traseras)

### 4.1 Dependencias de terceros (Backend y Frontend)

- **Backend (`backend/pyproject.toml`):** No se añadió **ningún paquete nuevo** respecto a la línea base (`fastapi`, `uvicorn[standard]`, `pydantic`, `pydantic-settings`, `httpx`, `numpy`, `sentence-transformers`; dev: `pytest`, `pytest-asyncio`, `ruff`).
  - **Auditoría ejecutada:** `backend\.venv\Scripts\pip-audit.exe --local --progress-spinner=off` -> **`No known vulnerabilities found`** (único aviso esperado: el paquete editable local `tanda-mx-backend 0.1.0` no está publicado en PyPI).
- **Frontend (`frontend/package.json`):** No se añadió **ningún paquete nuevo** respecto a la línea base (`react`, `react-dom`, `lucide-react`, `qrcode`, `@types/qrcode`; dev: `vite`, `vitest`, `eslint`, `typescript`, `@tailwindcss/vite`, `@testing-library/*`).
  - **Auditoría ejecutada:** `cd frontend && npm audit --omit=dev` -> **`found 0 vulnerabilities`**.
- **Fuentes estáticas en `frontend/index.html`:** Solo Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`) permitidas explícitamente en `style-src` y `font-src` de `PRODUCTION_CSP` y `PREVIEW_CSP`. No existen scripts externos de analítica, tracking ni SDKs de terceros.

### 4.2 Scripts propios y fuentes externas de enriquecimiento (`backend/scripts/`)

Todos los scripts de enriquecimiento fueron escritos internamente en `backend/scripts/` sin ejecutar instaladores ni scripts externos:

| Archivo | Propósito | Fuentes externas consultadas | Controles de seguridad verificados |
|---|---|---|---|
| `backend/scripts/catalog_enrichment.py` | Reparación de pósteres, créditos TVMaze y resúmenes `eswiki`. | `api.tvmaze.com`, `www.wikidata.org`, `es.wikipedia.org`, `v3.sg.media-imdb.com`, `api.themoviedb.org` (opcional), CDN `image.tmdb.org`, `static.tvmaze.com`, `m.media-amazon.com`. | Listas blancas explícitas (`ALLOWED_*_HOSTS`), validación HTTPS + DNS (`validate_outbound_url`), sin ejecución de código remoto, parsing estricto `json.loads`, `AsyncRateLimiter`, sanitización `sanitize_plain_text` (elimina HTML y caracteres de control) y validación `is_safe_poster_url`. |
| `backend/scripts/audit_and_repair_catalog.py` | Orquestación CLI de auditoría/reparación de `catalog.db`. | Mismas vía `catalog_enrichment.py`. | Solo lectura/escritura atómica local de `catalog.db`; respeta `TMDB_API_KEY` vía `SecretStr` sin imprimir secretos. |
| `backend/scripts/build_catalog_db.py` | Reconstrucción completa de `catalog.db` + `titles_fts`. | Además de las anteriores: `raw.githubusercontent.com/krishna-koly/IMDB_TOP_1000/main/imdb_top_1000.csv`. | `validate_outbound_url(..., ALLOWED_GITHUB_RAW_HOSTS, resolve_dns=True)`, `follow_redirects=False`, parsing CSV seguro (`csv.DictReader`) sin `eval`/`pickle`. |
| `scripts/dev.ps1`, `scripts/dev.sh` | Arranque local de desarrollo (`uvicorn` + `vite`). | Ninguna. | Solo invocan los binarios locales del `.venv` y `npm run dev` en `127.0.0.1`. |

**Conclusión de auditoría:** No se detectó código malicioso, dependencias vulnerables, exfiltración de datos, backdoors ni accesos de terceros en el repositorio ni en las dependencias instaladas.
