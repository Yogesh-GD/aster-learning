-- Phase 4: bind an authenticated session to one of two durable participant slots.
-- Phases 5–7 extend this migration with the call and realtime state used by this project.
alter table public.private_sessions
  add column if not exists device_id uuid;

create table if not exists public.paired_devices (
  id uuid primary key default gen_random_uuid(),
  participant text not null check (participant in ('A', 'B')),
  credential_hash text not null unique check (credential_hash ~ '^[0-9a-f]{64}$'),
  label text not null default 'Paired device' check (char_length(label) between 1 and 80),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index if not exists paired_devices_one_active_per_participant
  on public.paired_devices(participant) where revoked_at is null;
create index if not exists paired_devices_last_seen_idx on public.paired_devices(last_seen_at desc);
alter table public.private_sessions
  add constraint private_sessions_device_id_fkey foreign key (device_id) references public.paired_devices(id) on delete set null;
create index if not exists private_sessions_device_id_idx on public.private_sessions(device_id);

create table if not exists public.device_pairing_requests (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.private_sessions(id) on delete cascade,
  credential_hash text not null check (credential_hash ~ '^[0-9a-f]{64}$'),
  label text not null default 'Paired device' check (char_length(label) between 1 and 80),
  state text not null default 'pending' check (state in ('pending', 'confirmed', 'rejected', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  confirmed_device_id uuid references public.paired_devices(id) on delete set null,
  constraint pairing_request_expiration_after_creation check (expires_at > created_at)
);
create unique index if not exists pairing_requests_one_pending_per_session
  on public.device_pairing_requests(session_id) where state = 'pending';
create index if not exists pairing_requests_pending_expiry_idx
  on public.device_pairing_requests(expires_at) where state = 'pending';

alter table public.paired_devices enable row level security;
alter table public.device_pairing_requests enable row level security;
revoke all on public.paired_devices, public.device_pairing_requests from public, anon, authenticated;
grant select, insert, update, delete on public.paired_devices, public.device_pairing_requests to service_role;
-- Short-lived Realtime JWTs can inspect only their own active device/session row.
grant select on public.paired_devices to authenticated;
grant select on public.private_sessions to authenticated;
create policy paired_devices_read_self on public.paired_devices for select to authenticated
  using (id = auth.uid() and revoked_at is null);
create policy private_sessions_read_self on public.private_sessions for select to authenticated
  using (id = ((auth.jwt() ->> 'sid')::uuid) and device_id = auth.uid() and revoked_at is null and expires_at > now());

create table if not exists public.participant_presence (
  device_id uuid primary key references public.paired_devices(id) on delete cascade,
  state text not null check (state in ('available','away','connecting')),
  session_id uuid not null references public.private_sessions(id) on delete cascade,
  updated_at timestamptz not null default now()
);
alter table public.participant_presence enable row level security;
revoke all on public.participant_presence from public, anon, authenticated;
grant select, insert, update, delete on public.participant_presence to service_role;

-- The row lock serializes all slot assignment and confirmation. At most one active
-- device per A/B slot is additionally enforced by the partial unique index.
create or replace function public.confirm_device_pairing(p_session_id uuid, p_request_id uuid, p_approver_session_id uuid, p_now timestamptz)
returns table(device_id uuid, participant text)
language plpgsql security definer set search_path = '' as $function$
declare
  pairing public.device_pairing_requests%rowtype;
  session_row public.private_sessions%rowtype;
  slot_name text;
  new_device_id uuid;
  approver_valid boolean;
begin
  perform pg_catalog.pg_advisory_xact_lock(728044201);
  select * into session_row from public.private_sessions where id = p_session_id for update;
  if not found or session_row.revoked_at is not null or session_row.expires_at <= p_now then
    raise exception using errcode = '28000', message = 'SESSION_INVALID';
  end if;
  select * into pairing from public.device_pairing_requests
    where id = p_request_id and session_id = p_session_id and state = 'pending' for update;
  if not found or pairing.expires_at <= p_now then
    raise exception using errcode = '22023', message = 'PAIRING_INVALID';
  end if;
  if session_row.device_id is not null then
    select participant into slot_name from public.paired_devices where id = session_row.device_id and revoked_at is null;
    if slot_name is not null then
      update public.device_pairing_requests set state = 'rejected' where id = pairing.id;
      raise exception using errcode = '22023', message = 'SESSION_ALREADY_PAIRED';
    end if;
  end if;
  if exists (select 1 from public.paired_devices where participant = 'A' and revoked_at is null) then
    slot_name := 'B';
    select exists (
      select 1 from public.private_sessions s
      join public.paired_devices d on d.id = s.device_id
      where s.id = p_approver_session_id and s.revoked_at is null and s.expires_at > p_now
        and d.participant = 'A' and d.revoked_at is null
    ) into approver_valid;
    if not coalesce(approver_valid, false) then
      raise exception using errcode = '42501', message = 'APPROVAL_REQUIRED';
    end if;
  else
    slot_name := 'A';
  end if;
  if exists (select 1 from public.paired_devices where participant = slot_name and revoked_at is null) then
    raise exception using errcode = '23505', message = 'PAIRING_SLOTS_FULL';
  end if;
  insert into public.paired_devices(participant, credential_hash, label)
    values (slot_name, pairing.credential_hash, pairing.label) returning id into new_device_id;
  update public.private_sessions set device_id = new_device_id, last_seen_at = p_now where id = p_session_id;
  update public.device_pairing_requests set state = 'confirmed', confirmed_device_id = new_device_id where id = pairing.id;
  return query select new_device_id, slot_name;
end;
$function$;
revoke all on function public.confirm_device_pairing(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.confirm_device_pairing(uuid, uuid, uuid, timestamptz) to service_role;

create or replace function public.revoke_paired_device(p_device_id uuid, p_now timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $function$
begin
  perform pg_catalog.pg_advisory_xact_lock(728044201);
  update public.paired_devices set revoked_at = p_now where id = p_device_id and revoked_at is null;
  if not found then return false; end if;
  update public.private_sessions set revoked_at = p_now where device_id = p_device_id and revoked_at is null;
  return true;
end;
$function$;
revoke all on function public.revoke_paired_device(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.revoke_paired_device(uuid, timestamptz) to service_role;

create or replace function public.set_participant_presence(p_session_id uuid, p_state text, p_now timestamptz)
returns text language plpgsql security definer set search_path = '' as $function$
declare
  device_row public.paired_devices%rowtype;
begin
  if p_state not in ('available','away','connecting') then
    raise exception using errcode = '22023', message = 'PRESENCE_STATE_INVALID';
  end if;
  select d.* into device_row from public.private_sessions s
    join public.paired_devices d on d.id = s.device_id
    where s.id = p_session_id and s.revoked_at is null and s.expires_at > p_now and d.revoked_at is null
    for update of s, d;
  if not found then raise exception using errcode = '28000', message = 'SESSION_INVALID'; end if;
  if exists (select 1 from public.call_sessions c where c.ended_at is null and c.state in ('initiating','ringing','accepted','connecting','active') and c.expires_at > p_now) then
    return 'busy';
  end if;
  insert into public.participant_presence(device_id, state, session_id, updated_at)
    values (device_row.id, p_state, p_session_id, p_now)
    on conflict (device_id) do update set state = excluded.state, session_id = excluded.session_id, updated_at = excluded.updated_at;
  return p_state;
end;
$function$;
revoke all on function public.set_participant_presence(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.set_participant_presence(uuid, text, timestamptz) to service_role;

-- Phase 5 state is persisted, while transient SDP/ICE payloads stay ephemeral.
create table if not exists public.call_sessions (
  id uuid primary key default gen_random_uuid(),
  caller text not null check (caller in ('A', 'B')),
  callee text not null check (callee in ('A', 'B') and callee <> caller),
  state text not null check (state in ('initiating','ringing','accepted','connecting','active','declined','missed','ended','failed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  updated_at timestamptz not null default now(),
  ended_at timestamptz,
  constraint call_expiration_after_creation check (expires_at > created_at)
);
create unique index if not exists call_sessions_one_live_call
  on public.call_sessions ((true)) where state in ('initiating','ringing','accepted','connecting','active');
create index if not exists call_sessions_expiry_idx on public.call_sessions(expires_at) where ended_at is null;
alter table public.call_sessions enable row level security;
revoke all on public.call_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.call_sessions to service_role;

create or replace function public.transition_call_state(p_session_id uuid, p_call_id uuid, p_action text, p_now timestamptz)
returns table(call_id uuid, caller text, callee text, state text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $function$
declare
  current_session public.private_sessions%rowtype;
  current_device public.paired_devices%rowtype;
  current_call public.call_sessions%rowtype;
  actor text;
begin
  select s.* into current_session from public.private_sessions s
    where s.id = p_session_id and s.revoked_at is null and s.expires_at > p_now for update;
  if not found or current_session.device_id is null then raise exception using errcode = '28000', message = 'SESSION_INVALID'; end if;
  select d.* into current_device from public.paired_devices d
    where d.id = current_session.device_id and d.revoked_at is null for update;
  if not found then raise exception using errcode = '28000', message = 'DEVICE_INVALID'; end if;
  actor := current_device.participant;

  update public.call_sessions c set state = 'missed', ended_at = p_now, updated_at = p_now
    where c.state in ('initiating','ringing') and c.expires_at <= p_now and c.ended_at is null;
  update public.call_sessions c set state = 'failed', ended_at = p_now, updated_at = p_now
    where c.state in ('accepted','connecting','active') and c.expires_at <= p_now and c.ended_at is null;

  if p_action = 'initiate' then
    insert into public.call_sessions(caller, callee, state, created_at, expires_at, updated_at)
      values (actor, case actor when 'A' then 'B' else 'A' end, 'ringing', p_now, p_now + interval '45 seconds', p_now)
      returning * into current_call;
    return query select current_call.id, current_call.caller, current_call.callee, current_call.state, current_call.expires_at;
    return;
  end if;
  if p_call_id is null then raise exception using errcode = '22023', message = 'CALL_INVALID'; end if;
  select c.* into current_call from public.call_sessions c where c.id = p_call_id for update;
  if not found or actor not in (current_call.caller, current_call.callee) then raise exception using errcode = '42501', message = 'CALL_UNAUTHORIZED'; end if;
  if current_call.ended_at is not null or current_call.state in ('declined','missed','ended','failed') then
    return query select current_call.id, current_call.caller, current_call.callee, current_call.state, current_call.expires_at;
    return;
  end if;
  if current_call.expires_at <= p_now then
    update public.call_sessions set state = case when state = 'ringing' then 'missed' else 'failed' end, ended_at = p_now, updated_at = p_now
      where id = current_call.id returning * into current_call;
    return query select current_call.id, current_call.caller, current_call.callee, current_call.state, current_call.expires_at;
    return;
  end if;
  if p_action in ('accept','decline') then
    if actor <> current_call.callee or current_call.state <> 'ringing' then raise exception using errcode = '22023', message = 'CALL_TRANSITION_INVALID'; end if;
    current_call.state := case p_action when 'accept' then 'accepted' else 'declined' end;
    current_call.ended_at := case when p_action = 'decline' then p_now else null end;
  elsif p_action = 'cancel' then
    if actor <> current_call.caller or current_call.state <> 'ringing' then raise exception using errcode = '22023', message = 'CALL_TRANSITION_INVALID'; end if;
    current_call.state := 'ended'; current_call.ended_at := p_now;
  elsif p_action = 'connecting' then
    if current_call.state <> 'accepted' then raise exception using errcode = '22023', message = 'CALL_TRANSITION_INVALID'; end if;
    current_call.state := 'connecting';
  elsif p_action = 'active' then
    if current_call.state <> 'connecting' then raise exception using errcode = '22023', message = 'CALL_TRANSITION_INVALID'; end if;
    current_call.state := 'active';
  elsif p_action = 'failed' then
    if current_call.state not in ('accepted','connecting','active') then raise exception using errcode = '22023', message = 'CALL_TRANSITION_INVALID'; end if;
    current_call.state := 'failed'; current_call.ended_at := p_now;
  elsif p_action = 'end' then
    current_call.state := 'ended'; current_call.ended_at := p_now;
  else
    raise exception using errcode = '22023', message = 'CALL_TRANSITION_INVALID';
  end if;
  current_call.updated_at := p_now;
  if current_call.state in ('accepted','connecting','active') then current_call.expires_at := p_now + interval '4 hours'; end if;
  update public.call_sessions c set state = current_call.state, ended_at = current_call.ended_at, updated_at = current_call.updated_at, expires_at = current_call.expires_at
    where c.id = current_call.id returning * into current_call;
  return query select current_call.id, current_call.caller, current_call.callee, current_call.state, current_call.expires_at;
end;
$function$;
revoke all on function public.transition_call_state(uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.transition_call_state(uuid, uuid, text, timestamptz) to service_role;

create or replace function public.cleanup_call_sessions(p_now timestamptz)
returns integer language plpgsql security definer set search_path = '' as $function$
declare changed integer;
begin
  update public.call_sessions set state = case when state = 'ringing' then 'missed' when state in ('accepted','connecting','active') then 'failed' else state end,
    ended_at = p_now, updated_at = p_now
    where ended_at is null and expires_at <= p_now;
  get diagnostics changed = row_count;
  delete from public.call_sessions where ended_at < p_now - interval '30 days';
  return changed;
end;
$function$;
revoke all on function public.cleanup_call_sessions(timestamptz) from public, anon, authenticated;
grant execute on function public.cleanup_call_sessions(timestamptz) to service_role;

create policy paired_devices_realtime_authorized on realtime.messages for all to authenticated
  using (
    realtime.topic() = 'aster:participants'
    and exists (
      select 1 from public.paired_devices d
      join public.private_sessions s on s.device_id = d.id
      where d.id = auth.uid() and d.revoked_at is null
        and s.id = ((auth.jwt() ->> 'sid')::uuid)
        and s.revoked_at is null and s.expires_at > now()
    )
  )
  with check (
    realtime.topic() = 'aster:participants'
    and exists (
      select 1 from public.paired_devices d
      join public.private_sessions s on s.device_id = d.id
      where d.id = auth.uid() and d.revoked_at is null
        and s.id = ((auth.jwt() ->> 'sid')::uuid)
        and s.revoked_at is null and s.expires_at > now()
    )
  );
