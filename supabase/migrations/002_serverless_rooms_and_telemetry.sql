-- Kinori serverless persistence for live game rooms & cookieless validation KPIs.
-- Run this migration once in your Supabase SQL Editor.
-- RLS is enabled with NO public policies: only FastAPI using SUPABASE_SERVICE_ROLE_KEY can read/write.

create table if not exists public.game_rooms (
  code text primary key,
  state jsonb not null,
  version integer not null default 1,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_game_rooms_expires_at on public.game_rooms (expires_at);

alter table public.game_rooms enable row level security;

create table if not exists public.telemetry_events (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  event text not null,
  mode text,
  device_mode text,
  won_by text,
  channel text,
  duration_seconds integer,
  compatibility_pct integer
);

create index if not exists idx_telemetry_events_created_at on public.telemetry_events (created_at);
create index if not exists idx_telemetry_events_event on public.telemetry_events (event);

alter table public.telemetry_events enable row level security;
