-- Phase 8: device-bound, encrypted Web Push subscriptions and delivery dedupe.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null unique references public.paired_devices(id) on delete cascade,
  participant text not null check (participant in ('A','B')),
  endpoint_hash text not null unique check (endpoint_hash ~ '^[0-9a-f]{64}$'),
  ciphertext text not null,
  iv text not null,
  auth_tag text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz
);
create index if not exists push_subscriptions_valid_idx on public.push_subscriptions(expires_at) where revoked_at is null;

-- Keep a minimal success timestamp for diagnostics; no media or SDP is stored.
alter table public.call_sessions add column if not exists connected_at timestamptz;
create or replace function public.mark_call_connected_at()
returns trigger language plpgsql set search_path = '' as $function$
begin
  if new.state='active' and old.state is distinct from 'active' then new.connected_at=coalesce(new.connected_at,new.updated_at); end if;
  return new;
end;$function$;
drop trigger if exists call_sessions_connected_at on public.call_sessions;
create trigger call_sessions_connected_at before update on public.call_sessions for each row execute function public.mark_call_connected_at();
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;

create table if not exists public.push_deliveries (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.call_sessions(id) on delete cascade,
  recipient_device_id uuid not null references public.paired_devices(id) on delete cascade,
  subscription_id uuid references public.push_subscriptions(id) on delete set null,
  state text not null check (state in ('sending','sent','failed')),
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(call_id, recipient_device_id)
);
alter table public.push_deliveries enable row level security;
revoke all on public.push_deliveries from public, anon, authenticated;
grant select, insert, update, delete on public.push_deliveries to service_role;

create or replace function public.register_push_subscription(p_session_id uuid, p_endpoint_hash text, p_ciphertext text, p_iv text, p_tag text, p_expires_at timestamptz, p_now timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $function$
declare d public.paired_devices%rowtype;
begin
  select dev.* into d from public.private_sessions s join public.paired_devices dev on dev.id=s.device_id
    where s.id=p_session_id and s.revoked_at is null and s.expires_at>p_now and dev.revoked_at is null for update of s,dev;
  if not found then raise exception using errcode='28000', message='DEVICE_INVALID'; end if;
  if p_endpoint_hash !~ '^[0-9a-f]{64}$' or length(p_ciphertext)>10000 or length(p_iv)>64 or length(p_tag)>64 then raise exception using errcode='22023', message='PUSH_INVALID'; end if;
  if exists(select 1 from public.push_subscriptions where endpoint_hash=p_endpoint_hash and device_id<>d.id and revoked_at is null) then raise exception using errcode='42501', message='PUSH_UNAUTHORIZED'; end if;
  delete from public.push_subscriptions where endpoint_hash=p_endpoint_hash and revoked_at is not null;
  insert into public.push_subscriptions(device_id,participant,endpoint_hash,ciphertext,iv,auth_tag,expires_at,updated_at,revoked_at)
    values(d.id,d.participant,p_endpoint_hash,p_ciphertext,p_iv,p_tag,p_expires_at,p_now,null)
    on conflict(device_id) do update set participant=excluded.participant,endpoint_hash=excluded.endpoint_hash,ciphertext=excluded.ciphertext,iv=excluded.iv,auth_tag=excluded.auth_tag,expires_at=excluded.expires_at,updated_at=p_now,revoked_at=null;
  return true;
end;$function$;
revoke all on function public.register_push_subscription(uuid,text,text,text,text,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.register_push_subscription(uuid,text,text,text,text,timestamptz,timestamptz) to service_role;

create or replace function public.delete_push_subscription(p_session_id uuid,p_now timestamptz)
returns integer language plpgsql security definer set search_path = '' as $function$
declare changed integer;
begin
  update public.push_subscriptions ps set revoked_at=p_now,updated_at=p_now from public.private_sessions s join public.paired_devices d on d.id=s.device_id
    where s.id=p_session_id and s.revoked_at is null and s.expires_at>p_now and d.revoked_at is null and ps.device_id=d.id and ps.revoked_at is null;
  get diagnostics changed=row_count; return changed;
end;$function$;
revoke all on function public.delete_push_subscription(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.delete_push_subscription(uuid,timestamptz) to service_role;

create or replace function public.reserve_call_push_delivery(p_session_id uuid,p_call_id uuid,p_now timestamptz)
returns table(delivery_id uuid,device_id uuid,ciphertext text,iv text,tag text,endpoint_hash text)
language plpgsql security definer set search_path = '' as $function$
declare caller_device public.paired_devices%rowtype; c public.call_sessions%rowtype; target public.push_subscriptions%rowtype; delivery uuid;
begin
  select d.* into caller_device from public.private_sessions s join public.paired_devices d on d.id=s.device_id where s.id=p_session_id and s.revoked_at is null and s.expires_at>p_now and d.revoked_at is null;
  if not found then raise exception using errcode='28000',message='DEVICE_INVALID'; end if;
  select * into c from public.call_sessions where id=p_call_id for update;
  if not found or c.state<>'ringing' or c.expires_at<=p_now or c.caller<>caller_device.participant then raise exception using errcode='42501',message='CALL_UNAUTHORIZED'; end if;
  select ps.* into target from public.push_subscriptions ps join public.paired_devices d on d.id=ps.device_id
    where ps.participant=c.callee and d.participant=c.callee and d.revoked_at is null and ps.revoked_at is null and (ps.expires_at is null or ps.expires_at>p_now) for update of ps;
  if not found then return; end if;
  insert into public.push_deliveries(call_id,recipient_device_id,subscription_id,state,created_at,updated_at)
    values(c.id,target.device_id,target.id,'sending',p_now,p_now) on conflict(call_id,recipient_device_id) do nothing returning id into delivery;
  if delivery is null then return; end if;
  return query select delivery,target.device_id,target.ciphertext,target.iv,target.auth_tag,target.endpoint_hash;
end;$function$;
revoke all on function public.reserve_call_push_delivery(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.reserve_call_push_delivery(uuid,uuid,timestamptz) to service_role;

create or replace function public.finish_call_push_delivery(p_delivery_id uuid,p_state text,p_error_code text,p_now timestamptz)
returns void language plpgsql security definer set search_path = '' as $function$
begin
  if p_state not in ('sent','failed') then raise exception using errcode='22023',message='PUSH_INVALID'; end if;
  update public.push_deliveries set state=p_state,error_code=left(p_error_code,64),updated_at=p_now where id=p_delivery_id and state='sending';
end;$function$;
revoke all on function public.finish_call_push_delivery(uuid,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.finish_call_push_delivery(uuid,text,text,timestamptz) to service_role;

create or replace function public.cleanup_push_records(p_now timestamptz)
returns integer language plpgsql security definer set search_path = '' as $function$
declare changed integer;
begin
  update public.push_subscriptions set revoked_at=p_now,updated_at=p_now where revoked_at is null and expires_at is not null and expires_at<=p_now;
  get diagnostics changed=row_count;
  delete from public.push_deliveries where created_at<p_now-interval '30 days';
  return changed;
end;$function$;
revoke all on function public.cleanup_push_records(timestamptz) from public,anon,authenticated;
grant execute on function public.cleanup_push_records(timestamptz) to service_role;

-- If Supabase pg_cron is enabled, schedule daily expiry/retention cleanup.
do $schedule$
declare job record;
begin
  if to_regnamespace('cron') is not null then
    for job in execute 'select jobid from cron.job where jobname = ''aster-push-cleanup''' loop
      execute 'select cron.unschedule($1)' using job.jobid;
    end loop;
    execute $cron$select cron.schedule('aster-push-cleanup','15 3 * * *','select public.cleanup_push_records(now());')$cron$;
  end if;
end;
$schedule$;

-- Device revocation also disables any endpoint registered by that device.
create or replace function public.revoke_paired_device(p_device_id uuid, p_now timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $function$
begin
  perform pg_catalog.pg_advisory_xact_lock(728044201);
  update public.paired_devices set revoked_at=p_now where id=p_device_id and revoked_at is null;
  if not found then return false; end if;
  update public.private_sessions set revoked_at=p_now where device_id=p_device_id and revoked_at is null;
  update public.push_subscriptions set revoked_at=p_now,updated_at=p_now where device_id=p_device_id and revoked_at is null;
  return true;
end;$function$;
revoke all on function public.revoke_paired_device(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.revoke_paired_device(uuid,timestamptz) to service_role;
