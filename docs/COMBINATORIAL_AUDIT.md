# Auditoría Combinatoria, Pruebas E2E en Navegador Real y Resolución de Bugs — **Sala**

> **Alcance (R2):** Matriz combinatoria ejecutada sobre los 3 modos de juego (`couple`, `friends`, `family`), las 2 modalidades (`Cada quien su celular` vía WebSocket y `Un solo celular` local), todas las mecánicas (`Súper Sí`, veto secreto, rescate adaptativo, ruleta de desempate, abandono/reconexión `/leave` + `/me` + `/advance`, `HomeFeed`, `Elige por mí`, `ADN Cinéfilo`, `Mi Sala`, búsqueda y filtros regionales/duración) y ambos viewports (`390×844` móvil y `1280×800` escritorio).

---

## 1. Resumen de Suites Automatizadas y E2E en Vivo

| Capa / Herramienta | Comando ejecutado | Resultado | Cobertura / Notas |
|---|---|---|---|
| Backend Lint | `backend\.venv\Scripts\ruff.exe check backend` | **0 errores** (`All checks passed!`) | `E`, `F`, `I`, `UP`, `B`, `SIM` sobre todo `backend/`. |
| Backend Tests | `backend\.venv\Scripts\python.exe -m pytest backend\tests` | **91 passed, 1 skipped** | `test_api.py` (8), `test_catalog_audit.py` (7), `test_game.py` (17), `test_recommender.py` (7), `test_rooms.py` (3), `test_security.py` (46), `test_tmdb_live.py` (3 passed + 1 skipped porque `TMDB_API_KEY` no está configurada). |
| Frontend Tests | `cd frontend && npm test -- --run` (`vitest`) | **17 passed** (`5.78s`) | `App.test.tsx` (17 pruebas: 4 Home/Game + 2 urlSafety/Poster + 2 Top5/Search + 9 regresiones M3/M4). |
| Frontend Lint & Build | `cd frontend && npm run lint && npm run build` | **0 errores** (`1653` módulos) | `eslint src tests`, `tsc -b && vite build`. |
| Navegador Real (Chrome CDP) | Headless Chrome contra `uvicorn` (`:8000`, config por defecto) + `vite preview` (`:4173`) | **23/23 chequeos de vista** en verde | `0` errores de consola, `0` excepciones JS, `0` respuestas HTTP `5xx`, `0` imágenes rotas (`naturalWidth === 0`), `0` desbordamientos horizontales (`scrollWidth <= innerWidth`), `0` enlaces externos sin `rel="noopener noreferrer"`; handshake WS `:4173` por defecto y recarga del invitado `?game=CODE` verificados en vivo. |

---

## 2. Matriz Combinatoria Ejecutada

### 2.1 Modos × Modalidades × Mecánicas

| Dimensión | Caso / Variante | Cobertura Automatizada (Backend / Frontend) | Verificación en Navegador Real (Chrome CDP) | Estado |
|---|---|---|---|---|
| **Modo `couple`** | Mazo de 8 cartas, máx. 2 en sala | `test_game.py::test_couple_mode_super_yes_anonymous_proposal_and_instant_match` | E2E Local (Mobile + Desktop) y E2E WebSocket (2 contextos) | **OK** |
| **Modo `friends`** | Mazo de 12 cartas, 3–5 jugadores, veto + votación | `test_game.py::test_friends_mode_veto_strict_secret_vote_and_roulette_tiebreaker` | Modo seleccionado y preservación de Jugador 3 en `PlayRoomModal` | **OK** |
| **Modo `family`** | Mazo de 10 cartas, excluye `Terror`/`Crimen`/`Thriller` | `test_game.py::test_family_mode_local_deck_excludes_sensitive_genres` | Selector disponible en `PlayRoomModal` | **OK** |
| **Modalidad Local (`Un solo celular`)** | Pantallas privadas de pase, swipes, match, reveal y `"Jugar otra ronda"` | `App.test.tsx` (local Couple match + `LocalGameFlow` seen/auto-skip/rematch) | E2E completo Mobile (`390×844`) y Desktop (`1280×800`) hasta `RevealCard` y revancha | **OK** |
| **Modalidad Remota (`Cada quien su celular`)** | Lobby QR + código, `?game=CODE`, propuesta anónima, `/start`, WS sync, match, final_vote, reveal, `/leave` | `test_game.py` + `test_security.py` + `App.test.tsx` (`useGameRoom`) | E2E 2 contextos Chrome aislados (Host Mobile + Guest Desktop) hasta `RevealCard` y `/leave` con config por defecto (`:4173`) | **OK** |
| **Mecánica `Súper Sí`** | 1 uso por jugador en `couple`; 2º intento rechazado (`400`) | `test_game.py::test_couple_mode_super_yes_anonymous_proposal_and_instant_match` | Botón `Súper Sí` -> `Usado` tras 1er uso en E2E Local | **OK** |
| **Mecánica Veto Secreto** | Veto único, paso (`None`), desempate justo (`secrets.choice` / `crypto.getRandomValues`) | `test_game.py::test_fair_veto_tiebreak_uses_secrets_choice_across_tied_finalists` | Cubierto en backend y `LocalGameFlow` | **OK** |
| **Mecánica Rescate Adaptativo** | 0 matches en `couple` -> 6 cartas en punto medio + `/skip-rescue` | `test_game.py::test_couple_mode_triggers_adaptive_6_card_rescue_when_zero_matches`, `test_phase_guards_*` | Cubierto por pruebas backend | **OK** |
| **Mecánica Empate / Ruleta** | Empate en `final_vote` -> fase `roulette` -> `secrets.choice` | `test_game.py::test_friends_mode_veto_strict_secret_vote_and_roulette_tiebreaker` | Cubierto en backend y `LocalGameFlow` | **OK** |
| **Mecánica `"Ya la vi"` (`seen`)** | Exclusión instantánea grupal sin *soft-lock* (`remaining === 0`), persistencia en `restart_lobby` | `test_game.py::test_seen_exclusions_persist_across_finalize_and_restart_lobby`, `App.test.tsx` | Verificado en vivo: P1 marca `"Ya la vi"` en Carta 1/8 -> P2 recibe exactamente `7 cartas` | **OK** |
| **Abandono y Avance (`/leave`, `/advance`)** | Reasignación de anfitrión, regreso a `lobby` con `1` jugador, cierre forzado de fase rezagada | `test_game.py::test_leave_room_*`, `test_advance_phase_*`, `App.test.tsx` | Verificado en vivo: Guest pulsa `"Salir"` -> Host vuelve a `Jugadores en sala (1/2)` | **OK** |
| **Reconexión (`/me` + `sessionStorage`)** | Recuperación de asiento y `mySwipes` tras recarga; cierre WS `1008` | `test_game.py::test_get_member_me_*`, `App.test.tsx` (`useGameRoom`) | Verificado en vivo: Guest entra por `/?game=CODE`, limpia `?game=`, desliza Carta 1, recarga la página y recupera `Carta 2 de 8` vía `sessionStorage` + `/me` | **OK** |
| **Portada, `Elige por mí`, `ADN Cinéfilo`, `Mi Sala`** | Hero, carruseles, refresco dinámico tras `"Me encanta"`, `Escape` en modales/drawer | `test_game.py::test_home_feed_and_solo_pick_*`, `App.test.tsx` | E2E completo Mobile + Desktop: `"Me encanta"` activa fila `"Afinadas a tu ADN"`, `Elige por mí` -> `"Armar Sala con esta vibra"` | **OK** |
| **Búsqueda y Filtros** | `TitlePickerModal` (`maxLength=100`, `Escape`, backdrop), región `ES` excluye `vix`, `Duración máxima` | `test_api.py::test_recommend_es_region_filters_out_vix`, `test_game.py::test_max_runtime_*`, `App.test.tsx` | E2E Mobile + Desktop: búsqueda `"Inception"`, bloqueo `< 105 min` | **OK** |

### 2.2 Verificación de Viewports en Navegador Real (Chrome CDP)

Todos los chequeos registraron `overflow: false` (`scrollWidth <= innerWidth`), `brokenImgs: []` y `badLinks: []`:

| Viewport | Superficies verificadas en vivo | `scrollWidth / innerWidth` | `brokenImgs` | Errores Consola / `5xx` |
|---|---|---|---|---|
| **Mobile (`390×844`)** | `HomeFeed`, `WatchlistDrawer`, `TitlePickerModal`, `TitleDetailModal`, `PlayRoomModal`, `LocalSwipeDeck`, `LocalMatchOverlay`, `LocalRevealCard`, `WS Lobby`, `WS SwipeDeck`, `WS RevealCard` | `390 / 390` en todas | `0` | `0` / `0` |
| **Desktop (`1280×800`)** | `HomeFeed`, `WatchlistDrawer`, `TitlePickerModal`, `TitleDetailModal`, `PlayRoomModal`, `LocalSwipeDeck`, `LocalMatchOverlay`, `LocalRevealCard`, `WS Lobby`, `WS SwipeDeck`, `WS FinalVote`, `WS RevealCard` | `1270–1280 / 1280` en todas | `0` | `0` / `0` |

---

## 3. Bugs detectados y resueltos en los hitos M1–M3

| # | Severidad | Defecto original detectado | Resolución aplicada | Test de regresión |
|---|---|---|---|---|
| 1 | **CRÍTICA** | Salir de sala en vivo (`useGameRoom.leave`) no notificaba al servidor, dejando jugadores fantasma que bloqueaban `swiping`/`veto`/`final_vote`. | Nuevo `POST /api/game/rooms/{code}/leave` + `GameRoomStore.leave_room` (reasigna anfitrión, reevalúa fase activa con `>= 2` y vuelve a `lobby` si queda `1`), conectado en `useGameRoom.ts`. | `test_leave_room_reassigns_host_re_evaluates_phase_and_falls_back_to_lobby`, `test_leave_room_with_two_remaining_completes_active_phase`, `App.test.tsx`. |
| 2 | **ALTA** | Recargar navegador perdía `member_token` y `mySwipes` en sala en vivo. | Persistencia en `sessionStorage("sala.activeRoom.v1")` + `GET /api/game/rooms/{code}/me` con `X-Room-Token` (solo secretos del llamante) + parada inmediata de reconexión ante cierre WS `1008`. | `test_get_member_me_returns_only_caller_secrets_and_enforces_token`, `App.test.tsx`. |
| 3 | **ALTA** | Condiciones de carrera en `/start`, `/skip-rescue`, `/restart` y `/swipe` concurrentes, retención huérfana en `_room_op_locks`, bloqueo si `"seen"` dejaba `0` finalistas y falta de límite WS `>512` bytes UTF-8. | `room_op_lock(code)` con conteo de referencias y poda `_prune_orphan_op_locks_locked` (sin fuga en `404`/`leave`); serialización de `/restart` frente a `/swipe` en vuelo + guardas de fase; retorno seguro a `lobby` si `finalists` queda vacío tras todo `"seen"`; rechazo WS `code=1009` si `len(msg.encode("utf-8")) > 512` en `routers/game.py` y `main.py`. | `test_phase_guards_duplicate_start_skip_rescue_and_neutral_deck_reasons`, `test_concurrent_final_swipes_do_not_double_trigger_rescue`, `test_restart_during_inflight_final_swipe_does_not_overwrite_lobby`, `test_all_seen_with_zero_remaining_candidates_does_not_deadlock_in_final_vote`, `test_room_op_locks_do_not_leak_on_404_or_leave`, `test_game_room_ws_enforces_origin_and_512_frame_limit`, `test_game_room_ws_enforces_512_utf8_byte_limit_on_multibyte_frames`. |
| 4 | **MEDIA** | Desempate determinista sesgado en vetos empatados (`Counter.most_common(1)` / `c > topCount`). | Selección aleatoria criptográfica entre empatados (`secrets.choice` en `game_rooms.py`, `crypto.getRandomValues` en `LocalGameFlow.tsx`). | `test_fair_veto_tiebreak_uses_secrets_choice_across_tied_finalists`. |
| 5 | **MEDIA** | En modo local, `"Jugar otra ronda"` expulsaba a portada; `"seen"` de P1 aún se mostraba a P2 o causaba *soft-lock* si no quedaban cartas. | `LocalGameFlow.tsx` oculta cartas `"seen"` en turnos posteriores (`getVisibleDeckForPlayer`), salta turnos con `0` cartas (`findNextSwipeablePlayer`) y reinicia ronda con el mismo grupo (`handlePlayAgainSameGroup`). | `App.test.tsx` (M3 `LocalGameFlow` regression). |
| 6 | **MEDIA** | `HomeFeed` no se refrescaba al marcar vistas; errores en `HomeFeed`/`Elige por mí` quedaban silenciosos; cambiar modo a `couple` borraba Jugador 3–5. | `App.tsx` incluye `watchedKey` en dependencias, muestra alertas visibles (`homeError` / `soloNotice`) y conserva `localPlayers` en estado sin truncar al alternar modos. | `App.test.tsx` (M3 `PlayRoomModal` & `HomeFeed`/`Elige por mí` tests). |
| 7 | **MEDIA** | `TMDBCatalogClient` enviaba IDs sintéticos de SQLite a `/recommendations`, `home_feed.py` ignoraba TMDB en vivo y `_fetch_title_details` corría secuencialmente. | `get_unverified_tmdb_ids()` basado en columna `is_tmdb_verified`; `async def build_home_feed`/`pick_solo_title` integrados con `get_trending_and_discover`; caché LRU+TTL y `asyncio.Semaphore(6)` en `tmdb_client.py`. | `test_tmdb_live.py` (3 pruebas). |
| 8 | **MEDIA** | Rutas `/api/game/*` caían en bucket `"fallback"` de rate limit y faltaba `Cache-Control: no-store` en respuestas sensibles de juego. | Reglas explícitas `resolve_bucket` en `rate_limit.py` y `Cache-Control: no-store` para `/api/game/rooms`, `/deck`, `/rescue`, `/finalize` en `security.py`. | `test_game_rate_limit_buckets_and_no_store_headers`. |
| 9 | **BAJA** | Modales sin cierre con `Escape`, `TitlePickerModal` sin clic de fondo ni `maxLength={100}` en búsqueda. | `Escape` agregado a `PlayRoomModal`, `TitleDetailModal`, `TitlePickerModal`, `WatchlistDrawer`; clic en backdrop y `maxLength={100}` añadidos en `TitlePickerModal`. | `App.test.tsx` (M3 modal tests). |

---

## 4. Hallazgos detectados durante la verificación E2E en navegador real y su resolución (M4)

Durante la primera ejecución en vivo contra `uvicorn` (`:8000`) + `vite preview` (`:4173`) en Chrome headless se detectaron **3 hallazgos** que quedaron **100% resueltos, cubiertos con pruebas de regresión y reverificados en navegador real**:

1. **[RESUELTO — ALTA — Backend Config] Origen de `vite preview` (`:4173`) rechazado en WebSocket por defecto (`backend/app/config.py:42`):**
   - *Hallazgo inicial:* `Settings.cors_origins` solo incluía `:5173`, provocando rechazo HTTP `403` en `/api/game/rooms/{code}/ws` y `/api/rooms/{code}/ws` al correr `npm run preview -- --port 4173` sin sobreescribir `CORS_ORIGINS`.
   - *Resolución:* `backend/app/config.py` ahora incluye `http://localhost:4173,http://127.0.0.1:4173` en el valor por defecto de `cors_origins`, cubierto por `backend/tests/test_security.py::test_default_cors_origins_allow_vite_preview_ws_and_reject_untrusted_origin` y reverificado en Chrome CDP sin `CORS_ORIGINS` en entorno (`default_4173_ws_verified: true`).

2. **[RESUELTO — ALTA — Frontend Reconexión] Invitado que entra vía `/?game=CODE` perdía la recuperación `/me` al recargar (`frontend/src/hooks/useGameRoom.ts`):**
   - *Hallazgo inicial:* `useGameRoom.join()` limpiaba `pendingCode` en React sin limpiar `?game=` / `?room=` de `window.location.search`, por lo que al recargar la pestaña `getInitialJoinCode()` anulaba la restauración desde `sessionStorage` + `/me`.
   - *Resolución:* `useGameRoom.ts` ahora limpia `?game=` / `?room=` mediante `window.history.replaceState` tras persistir la sesión en `sessionStorage`, cubierto por regresión en `frontend/tests/App.test.tsx` y reverificado en Chrome CDP recargando al invitado en vivo (`guest_reload_via_me_verified: true` en `Carta 2 de 8`).

3. **[RESUELTO — BAJA — Frontend A11y y Visibilidad de Errores] `App.tsx` & `PlayRoomModal.tsx`:**
   - *Hallazgo inicial:* El botón `"Mi Sala"` ocultaba su texto por debajo de `640px` (`hidden sm:inline`) sin `aria-label` explícito, y `localError` se renderizaba detrás de `PlayRoomModal`.
   - *Resolución:* `frontend/src/App.tsx` añade `aria-label="Mi Sala"` al botón del encabezado y `frontend/src/components/home/PlayRoomModal.tsx` muestra `localError` visible dentro del diálogo, cubierto por `frontend/tests/App.test.tsx` y verificado en viewport móvil `390×844`.
