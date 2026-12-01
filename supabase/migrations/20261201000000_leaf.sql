-- Leaf cloud (PRD section 9, rules R3, R4, R8; kill criteria K3, K4)
-- Every table has row-level security. The app uses only the public anon key plus the person's sign-in token;
-- the service role key and the shared Gemini key live only in the Edge Function's secrets.

-- ---- people ---------------------------------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "profiles: read own" on public.profiles for select using (id = auth.uid());
create policy "profiles: update own" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- a profile for every new sign-in
create or replace function public.leaf_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, display_name) values (new.id, lower(new.email), coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists leaf_on_auth_user on auth.users;
create trigger leaf_on_auth_user after insert on auth.users for each row execute function public.leaf_new_user();

-- ---- notes and sharing (R8: read-only, revocable) -----------------------------------------------------------
create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  local_id text not null,
  title text not null default '',
  started_at timestamptz,
  notes_md text not null default '',
  transcript jsonb not null default '[]',
  artefacts jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  unique (owner, local_id)
);
create table if not exists public.shares (
  note_id uuid not null references public.notes (id) on delete cascade,
  shared_with_email text not null check (shared_with_email = lower(shared_with_email)),
  created_at timestamptz not null default now(),
  primary key (note_id, shared_with_email)
);
alter table public.notes enable row level security;
alter table public.shares enable row level security;

-- the signed-in person's email, lowercased, from their verified token
create or replace function public.leaf_my_email() returns text language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;
-- security definer so the notes policy can look at shares without the shares policy looking back at notes (no recursion)
create or replace function public.leaf_shared_with_me(n uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shares s where s.note_id = n and s.shared_with_email = public.leaf_my_email() and public.leaf_my_email() <> '')
$$;
create or replace function public.leaf_owns(n uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.notes x where x.id = n and x.owner = auth.uid())
$$;

create policy "notes: owner all" on public.notes for all using (owner = auth.uid()) with check (owner = auth.uid());
create policy "notes: shared read" on public.notes for select using (public.leaf_shared_with_me(id));
create policy "shares: owner manages" on public.shares for all using (public.leaf_owns(note_id)) with check (public.leaf_owns(note_id));
create policy "shares: recipient sees" on public.shares for select using (shared_with_email = public.leaf_my_email());

-- ---- shared AI: caps and audit (R4; numbers in a table, not code) --------------------------------------------
create table if not exists public.usage_limits (key text primary key, value bigint not null);
insert into public.usage_limits (key, value) values
  ('per_user_calls', 40), ('per_user_tokens', 400000), ('global_tokens', 5000000)
on conflict (key) do nothing;
create table if not exists public.usage_daily (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  calls integer not null default 0,
  tokens bigint not null default 0,
  primary key (user_id, day)
);
-- audit: ids and counts only, never prompt or answer text (PRD 11 Q2)
create table if not exists public.ai_calls (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  feature text not null, model text not null,
  tokens_in integer not null default 0, tokens_out integer not null default 0, ms integer not null default 0,
  ok boolean not null, created_at timestamptz not null default now()
);
alter table public.usage_limits enable row level security;
alter table public.usage_daily enable row level security;
alter table public.ai_calls enable row level security;
-- people see their own usage; only the Edge Function (service role, bypasses RLS) writes it
create policy "usage: read own" on public.usage_daily for select using (user_id = auth.uid());
create policy "limits: read" on public.usage_limits for select using (auth.role() = 'authenticated');
create policy "ai_calls: read own" on public.ai_calls for select using (user_id = auth.uid());

-- one atomic check-and-reserve, so a burst of calls can't slip past the cap (K4). Returns null when allowed, else the reason.
create or replace function public.leaf_reserve_call(uid uuid) returns text language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  lim_calls bigint; lim_tokens bigint; lim_global bigint; used public.usage_daily; global_used bigint;
begin
  select value into lim_calls from public.usage_limits where key = 'per_user_calls';
  select value into lim_tokens from public.usage_limits where key = 'per_user_tokens';
  select value into lim_global from public.usage_limits where key = 'global_tokens';
  insert into public.usage_daily (user_id, day) values (uid, today) on conflict do nothing;
  select * into used from public.usage_daily where user_id = uid and day = today for update;
  select coalesce(sum(tokens), 0) into global_used from public.usage_daily where day = today;
  if global_used >= lim_global then return 'Leaf''s shared AI has reached today''s limit for everyone. It resets at 05:30 IST, or add your own Gemini key in Settings → AI.'; end if;
  if used.calls >= lim_calls or used.tokens >= lim_tokens then return 'You''ve used today''s shared AI limit. It resets at 05:30 IST, or add your own Gemini key in Settings → AI.'; end if;
  update public.usage_daily set calls = calls + 1 where user_id = uid and day = today;
  return null;
end $$;
create or replace function public.leaf_record_tokens(uid uuid, n bigint) returns void language sql security definer set search_path = '' as $$
  update public.usage_daily set tokens = tokens + greatest(n, 0) where user_id = uid and day = (now() at time zone 'utc')::date
$$;
-- only the Edge Function may call these
revoke all on function public.leaf_reserve_call(uuid) from public, anon, authenticated;
revoke all on function public.leaf_record_tokens(uuid, bigint) from public, anon, authenticated;
