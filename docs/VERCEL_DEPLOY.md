# Desplegar Kinori GRATIS en Vercel + Supabase (\$0/mes)

Guía paso a paso para publicar **Kinori** sin administrar servidores Linux ni tarjetas en Oracle Cloud:
- **Frontend + API Python (FastAPI):** Vercel Hobby (**\$0/mes**, HTTPS automático).
- **Cuentas opcionales, Salas en vivo y Telemetría KPI:** Supabase (**\$0/mes**).

---

## 1. Preparar Supabase (1 sola vez)
1. En tu proyecto de Supabase → **SQL Editor**, ejecuta:
   - [001_user_profiles.sql](../supabase/migrations/001_user_profiles.sql) (si aún no la corriste).
   - [002_serverless_rooms_and_telemetry.sql](../supabase/migrations/002_serverless_rooms_and_telemetry.sql) (crea `game_rooms` y `telemetry_events` bloqueadas por RLS para uso exclusivo del servidor).
2. En **Project Settings → API Keys**, copia tu **`service_role` / `secret` key** (SOLO para Vercel servidor, **nunca** la pongas con prefijo `VITE_`).

## 2. Importar en Vercel (sin terminal)
1. Entra a [vercel.com/new](https://vercel.com/new) e importa tu repositorio de GitHub (`VictorMelendez4/cine-match`, rama `main`).
2. Vercel detectará automáticamente [vercel.json](../vercel.json) (`frontend/dist` + `/api/index.py`).
3. En **Environment Variables**, agrega:
   - `TMDB_API_KEY` = tu llave TMDB
   - `DEMO_MODE` = `false`
   - `CORS_ORIGINS` = `https://tu-proyecto.vercel.app` *(y tu dominio propio cuando lo conectes)*
   - `VITE_PUBLIC_URL` = `https://tu-proyecto.vercel.app`
   - `VITE_DISABLE_WS` = `true` *(activa sincronización HTTP cada 2 s para salas en vivo)*
   - `VITE_SUPABASE_URL` = `https://ffdxnoavsxsojwhydbqs.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = tu llave `publishable` / `anon`
   - `SUPABASE_URL` = `https://ffdxnoavsxsojwhydbqs.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY` = tu llave `service_role` / `secret`
   - `TELEMETRY_ADMIN_TOKEN` = un token largo aleatorio para leer `/api/game/telemetry/summary`
4. Pulsa **Deploy**.

## 3. Agregar tu dominio propio y URLs en Supabase
1. En Vercel → **Settings → Domains**, agrega tu dominio (ej. `kinori.app`) y apunta tu DNS como te indique Vercel (HTTPS automático).
2. En **Supabase → Authentication → URL Configuration**, agrega `https://tu-proyecto.vercel.app` y tu dominio final en **Site URL / Redirect URLs**.
3. Actualiza `CORS_ORIGINS` y `VITE_PUBLIC_URL` en Vercel con el dominio final y haz **Redeploy**.
