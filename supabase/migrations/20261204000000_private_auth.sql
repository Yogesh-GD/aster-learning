create table if not exists public.private_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_seen_at timestamptz not null default now(),
  constraint private_sessions_expiration_after_creation check (expires_at > created_at)
);

create index if not exists private_sessions_expires_at_idx on public.private_sessions (expires_at);
create index if not exists private_sessions_revoked_at_idx on public.private_sessions (revoked_at) where revoked_at is not null;

alter table public.private_sessions enable row level security;
revoke all on table public.private_sessions from public, anon, authenticated;
grant select, insert, update, delete on table public.private_sessions to service_role;

create table if not exists public.auth_rate_limits (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  blocked_until timestamptz
);

create index if not exists auth_rate_limits_window_started_at_idx on public.auth_rate_limits (window_started_at);

alter table public.auth_rate_limits enable row level security;
revoke all on table public.auth_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.auth_rate_limits to service_role;

create or replace function public.consume_auth_login_attempt(
  p_key_hash text,
  p_now timestamptz,
  p_max_attempts integer,
  p_window_seconds integer,
  p_block_seconds integer
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_limit public.auth_rate_limits%rowtype;
  retry_seconds integer;
begin
  if p_key_hash !~ '^[0-9a-f]{64}$'
    or p_max_attempts < 1
    or p_window_seconds < 60
    or p_block_seconds < 60 then
    return query select false, greatest(coalesce(p_block_seconds, 60), 1);
    return;
  end if;

  delete from public.auth_rate_limits
  where window_started_at < p_now - pg_catalog.make_interval(secs => p_window_seconds * 2)
    and (blocked_until is null or blocked_until <= p_now);

  insert into public.auth_rate_limits (key_hash, window_started_at, attempt_count)
  values (p_key_hash, p_now, 0)
  on conflict (key_hash) do nothing;

  select * into current_limit
  from public.auth_rate_limits
  where key_hash = p_key_hash
  for update;

  if current_limit.blocked_until is not null and current_limit.blocked_until > p_now then
    retry_seconds := pg_catalog.ceil(extract(epoch from current_limit.blocked_until - p_now))::integer;
    return query select false, greatest(retry_seconds, 1);
    return;
  end if;

  if current_limit.window_started_at <= p_now - pg_catalog.make_interval(secs => p_window_seconds) then
    update public.auth_rate_limits
    set window_started_at = p_now, attempt_count = 1, blocked_until = null
    where key_hash = p_key_hash;
    return query select true, 0;
    return;
  end if;

  if current_limit.attempt_count >= p_max_attempts then
    update public.auth_rate_limits
    set blocked_until = p_now + pg_catalog.make_interval(secs => p_block_seconds)
    where key_hash = p_key_hash;
    return query select false, p_block_seconds;
    return;
  end if;

  update public.auth_rate_limits
  set attempt_count = current_limit.attempt_count + 1
  where key_hash = p_key_hash;

  return query select true, 0;
end;
$function$;

create or replace function public.reset_auth_login_attempt(p_key_hash text)
returns void
language sql
security definer
set search_path = ''
as $function$
  delete from public.auth_rate_limits where key_hash = p_key_hash;
$function$;

revoke all on function public.consume_auth_login_attempt(text, timestamptz, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.reset_auth_login_attempt(text) from public, anon, authenticated;
grant execute on function public.consume_auth_login_attempt(text, timestamptz, integer, integer, integer) to service_role;
grant execute on function public.reset_auth_login_attempt(text) to service_role;
