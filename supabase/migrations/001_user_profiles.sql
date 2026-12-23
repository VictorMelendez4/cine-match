-- Kinori optional user accounts: single-row-per-user profile table with strict RLS.
-- Run this migration once in your Supabase project SQL Editor (or via supabase db push).

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 40),
  region text not null default 'MX' check (region in ('MX', 'CO', 'AR', 'CL', 'PE', 'ES', 'US')),
  selected_platforms text[] not null default '{}',
  favorites jsonb not null default '[]'::jsonb,
  watchlist jsonb not null default '[]'::jsonb,
  watched_ids text[] not null default '{}',
  night_history jsonb not null default '[]'::jsonb,
  total_nights integer not null default 0 check (total_nights >= 0),
  updated_at timestamptz not null default now()
);

alter table public.user_profiles enable row level security;

create policy "Users can read own profile"
  on public.user_profiles for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert own profile"
  on public.user_profiles for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update own profile"
  on public.user_profiles for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete own profile"
  on public.user_profiles for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Allows an authenticated user to permanently delete their own auth account.
-- Cascades automatically to public.user_profiles via ON DELETE CASCADE.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;
