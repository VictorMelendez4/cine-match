# Guía de lanzamiento de CineMatch

Resumen operativo para publicar **CineMatch** en producción manteniendo cumplimiento legal, privacidad sin cookies, rendimiento bajo y validación medible en 30 días.

---

## 1. Checklist legal y de producción

- **Licencia TMDB:**
  - La llave gratuita de TMDB es válida para uso no comercial y prototipos. Si activas monetización directa o patrocinios, solicita una licencia comercial en [themoviedb.org/api-terms-of-use](https://www.themoviedb.org/api-terms-of-use).
  - Mantén visible el aviso obligatorio incluido en el footer y en el modal *Privacidad y créditos*:
    > `This product uses the TMDB API but is not endorsed or certified by TMDB.`
- **Atribución JustWatch:**
  - Mantén el crédito de disponibilidad de streaming vía JustWatch en el footer y en *Privacidad y créditos*.
- **Dominio y variables de entorno:**
  - Configura HTTPS obligatorio en tu proxy o plataforma cloud (Cloud Run, Fly.io, Railway, Render).
  - `TMDB_API_KEY`: secreto real (nunca lo subas a git).
  - `DEMO_MODE=false` en producción con TMDB activo.
  - `CORS_ORIGINS`: únicamente el dominio público exacto (sin comodines `*`), p. ej. `https://sala.codigodelnorte.mx`.
  - `TRUSTED_PROXY_IPS`: CIDR del balanceador/reverse proxy para que el rate limiting y HSTS lean correctamente `X-Forwarded-For` / `X-Forwarded-Proto`.
  - `VITE_PUBLIC_URL`: URL canónica para tarjetas PNG y mensajes de WhatsApp (p. ej. `https://sala.codigodelnorte.mx`).
  - `ENABLE_DOCS=false` y `DEBUG=false`.
- **Resiliencia en memoria:**
  - Las salas en vivo viven en RAM del proceso `uvicorn` (1 réplica). Si escalas a múltiples réplicas, habilita *sticky sessions* o migra `GameRoomStore` a Redis.

---

## 2. Analítica privada sin cookies

Usa una herramienta ligera y sin banners de cookies (**Plausible**, **Umami** o **PostHog EU** en modo *cookieless*), respetando que Sala no tiene cuentas ni rastreo personal.

### 7 eventos recomendados
1. `home_vibe_selected` (`mood`, `media_type`) — qué vibras atraen más uso.
2. `solo_pick_used` (`mood`, `region`) — demanda de decisión individual instantánea.
3. `room_created` (`mode`, `device_mode`, `has_watchlist_pin`) — preferencia entre Pareja / Amigos / Familia y 1 vs. varios celulares.
4. `invite_shared` (`channel`: `whatsapp` | `copy` | `qr`) — canal real de adquisición viral.
5. `game_completed` (`mode`, `won_by`, `duration_s`, `used_rescue`) — salud del algoritmo y fricción.
6. `night_card_shared` (`result`: `shared` | `downloaded` | `copied`) — potencial orgánico en Stories/WhatsApp.
7. `platform_clickout` (`platform`, `surface`: `detail` | `reveal` | `watchlist`) — valor real generado hacia streaming.

### Métricas clave (North Star)
- **Tiempo a decisión** (meta: `< 60 s` en Pareja).
- **Completitud de mazo** (partidas iniciadas que llegan a `reveal`).
- **K-factor de sala / tarjeta** (nuevos usuarios que entran por `?game=` o enlace compartido).
- **CTR a plataforma** (usuarios que pulsan *Ver en Netflix/Max/Prime…* tras ganar).

---

## 3. Monetización pragmática (sin dañar el juego base)

1. **Afiliados / click-out transparente:** enlaces de suscripción o renta (Prime Video, Apple TV, MUBI, etc.) donde existan programas locales, siempre sin sesgar el orden justo del mazo.
2. **Mazos editoriales patrocinados:** estrenos de cine, festivales locales (FICM, Ambulante) o distribuidoras indie, claramente etiquetados como *Colección patrocinada*.
3. **Sala Pro (opcional para grupos y comunidades):** salas de más de 5 personas, listas compartidas persistentes entre noches, temas visuales para cineclubes o bares.
4. **Licenciamiento B2B / white-label (Código del Norte):** adaptar el motor de decisión rápida a cineclubes, marcas de snacks/streaming, hoteles o eventos culturales.

---

## 5. Publicar en 5 minutos (Fly.io o Render) y revisar KPIs de 30 días

### Opción A: Fly.io (recomendada para México / LATAM — región `qro`)
El repositorio incluye [fly.toml](../fly.toml) y [Dockerfile](../Dockerfile) listos con HTTPS forzado y `/health`:

```powershell
# 1. Inicia sesión y registra secretos (sustituye tu dominio y llave TMDB)
fly auth login
fly launch --copy-config --no-deploy
fly secrets set `
  TMDB_API_KEY="TU_LLAVE_TMDB" `
  CORS_ORIGINS="https://cinematch.codigodelnorte.mx" `
  TELEMETRY_ADMIN_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(32))')"

# 2. Despliega el contenedor unificado (Frontend + Backend + WebSockets)
fly deploy --build-arg VITE_PUBLIC_URL="https://cinematch.codigodelnorte.mx"

# 3. Conecta tu dominio propio con certificado TLS automático
fly certs create cinematch.codigodelnorte.mx
```

### Opción B: Render Blueprint (sin CLI)
1. Sube el repositorio a GitHub y entra a `https://dashboard.render.com/blueprints`.
2. Render detectará automáticamente [render.yaml](../render.yaml) y generará `TELEMETRY_ADMIN_TOKEN`.
3. Rellena `TMDB_API_KEY`, `CORS_ORIGINS` y `VITE_PUBLIC_URL` con tu dominio HTTPS y haz clic en **Apply**.

### Consultar los 4 KPIs de validación (sin cookies ni datos personales)
CineMatch registra automáticamente en SQLite local (`backend/app/data/telemetry.db`) los 4 eventos anónimos (`game_started`, `game_completed`, `share_triggered`, `return_visit`) y también los reenvía a `window.plausible` / `window.umami` si agregas su script.

Para consultar el resumen de los últimos 30 días:

```powershell
curl.exe -s -H "X-Telemetry-Token: TU_TELEMETRY_ADMIN_TOKEN" `
  "https://cinematch.codigodelnorte.mx/api/game/telemetry/summary?days=30"
```

> Si `TELEMETRY_ADMIN_TOKEN` está vacío, el endpoint devuelve `404` por defecto para no exponer métricas internas.

---

## 4. Build, despliegue con Docker y actualización del catálogo

### Construir y ejecutar el contenedor unificado
```bash
docker build --build-arg VITE_PUBLIC_URL=https://sala.codigodelnorte.mx -t sala:latest .
docker run --rm -p 8000:8000 \
  -e TMDB_API_KEY="TU_LLAVE" \
  -e DEMO_MODE=false \
  -e CORS_ORIGINS="https://sala.codigodelnorte.mx" \
  sala:latest
```

### Actualizar catálogo local y embeddings `float16`
Ejecuta estos comandos periódicamente (p. ej. una vez por semana en CI o local) antes de reconstruir la imagen:

```powershell
Set-Location backend
.\.venv\Scripts\python.exe scripts\build_catalog_db.py
.\.venv\Scripts\python.exe scripts\precompute_embeddings.py
```

El archivo `backend/app/data/catalog_embeddings.npz` almacena vectores normalizados en `float16` y es cargado de forma segura (`allow_pickle=False`) al arrancar `EmbeddingEngine`, evitando recomputar los 2,000+ títulos en cada *cold start*.
