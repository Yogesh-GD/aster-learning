-- Run after the Phase 3 and Phase 4 migrations in a disposable Supabase project:
--   supabase test db
-- This transaction rolls back every fixture row.
begin;
do $test$
declare
  at_time timestamptz := now();
  session_a uuid := gen_random_uuid();
  session_b uuid := gen_random_uuid();
  session_c uuid := gen_random_uuid();
  session_replacement uuid := gen_random_uuid();
  session_b2 uuid := gen_random_uuid();
  session_untrusted uuid := gen_random_uuid();
  session_expired uuid := gen_random_uuid();
  request_a uuid := gen_random_uuid();
  request_a_again uuid := gen_random_uuid();
  request_b uuid := gen_random_uuid();
  request_c uuid := gen_random_uuid();
  request_replacement uuid := gen_random_uuid();
  request_untrusted uuid := gen_random_uuid();
  request_expired uuid := gen_random_uuid();
  active_call_id uuid;
  stale_call_id uuid;
  call_state text;
  device_a uuid;
  device_b uuid;
  assigned_device uuid;
  assigned_participant text;
  seen_participant text;
  failed boolean := false;
begin
  insert into public.private_sessions(id, token_hash, created_at, last_seen_at, expires_at)
    values
      (session_a, md5(random()::text) || md5(random()::text), at_time, at_time, at_time + interval '2 hours'),
      (session_b, md5(random()::text) || md5(random()::text), at_time, at_time, at_time + interval '2 hours'),
      (session_c, md5(random()::text) || md5(random()::text), at_time, at_time, at_time + interval '2 hours'),
      (session_replacement, md5(random()::text) || md5(random()::text), at_time, at_time, at_time + interval '2 hours'),
      (session_b2, md5(random()::text) || md5(random()::text), at_time, at_time, at_time + interval '2 hours'),
      (session_untrusted, md5(random()::text) || md5(random()::text), at_time, at_time, at_time + interval '2 hours'),
      (session_expired, md5(random()::text) || md5(random()::text), at_time - interval '1 hour', at_time - interval '1 hour', at_time - interval '1 second');

  insert into public.device_pairing_requests(id, session_id, credential_hash, label, created_at, expires_at)
    values
      (request_a, session_a, md5(random()::text) || md5(random()::text), 'Test A', at_time, at_time + interval '5 minutes'),
      (request_a_again, session_a, md5(random()::text) || md5(random()::text), 'Already paired A', at_time, at_time + interval '5 minutes'),
      (request_b, session_b, md5(random()::text) || md5(random()::text), 'Test B', at_time, at_time + interval '5 minutes'),
      (request_c, session_c, md5(random()::text) || md5(random()::text), 'Test C', at_time, at_time + interval '5 minutes'),
      (request_replacement, session_replacement, md5(random()::text) || md5(random()::text), 'Replacement B', at_time, at_time + interval '5 minutes'),
      (request_untrusted, session_untrusted, md5(random()::text) || md5(random()::text), 'Untrusted request', at_time, at_time + interval '5 minutes'),
      (request_expired, session_expired, md5(random()::text) || md5(random()::text), 'Expired session', at_time, at_time + interval '5 minutes');

  select device_id, participant into device_a, assigned_participant
    from public.confirm_device_pairing(session_a, request_a, null, at_time);
  if assigned_participant <> 'A' then raise exception 'first paired device must be Participant A'; end if;

  failed := false;
  begin
    perform * from public.confirm_device_pairing(session_a, request_a_again, null, at_time);
  exception when invalid_parameter_value then
    failed := sqlerrm = 'SESSION_ALREADY_PAIRED';
  end;
  if not failed then raise exception 'an already paired session must be rejected'; end if;

  select device_id, participant into device_b, assigned_participant
    from public.confirm_device_pairing(session_b, request_b, session_a, at_time);
  if assigned_participant <> 'B' then raise exception 'second paired device must be Participant B'; end if;

  begin
    perform * from public.confirm_device_pairing(session_c, request_c, session_a, at_time);
  exception when unique_violation then
    failed := sqlerrm = 'PAIRING_SLOTS_FULL';
  end;
  if not failed then raise exception 'a third active device must be rejected'; end if;

  insert into public.private_sessions(id, token_hash, device_id, created_at, last_seen_at, expires_at)
    values (gen_random_uuid(), md5(random()::text) || md5(random()::text), device_a, at_time, at_time, at_time + interval '2 hours');
  select d.participant into seen_participant from public.private_sessions s
    join public.paired_devices d on d.id = s.device_id where d.id = device_a order by s.created_at desc limit 1;
  if seen_participant <> 'A' then raise exception 'a refreshed session must retain Participant A identity'; end if;

  failed := false;
  begin
    perform * from public.confirm_device_pairing(session_c, request_c, session_a, at_time + interval '6 minutes');
  exception when invalid_parameter_value then
    failed := sqlerrm = 'PAIRING_INVALID';
  end;
  if not failed then raise exception 'an expired pairing request must be rejected'; end if;

  failed := false;
  begin
    perform * from public.confirm_device_pairing(session_expired, request_expired, session_a, at_time);
  exception when sqlstate '28000' then failed := true;
  end;
  if not failed then raise exception 'an expired session must not pair'; end if;

  if not public.revoke_paired_device(device_b, at_time + interval '7 minutes') then raise exception 'active device revocation must succeed'; end if;
  if exists (select 1 from public.private_sessions where device_id = device_b and revoked_at is null) then raise exception 'revoked device sessions must be revoked'; end if;

  select device_id, participant into assigned_device, assigned_participant
    from public.confirm_device_pairing(session_replacement, request_replacement, session_a, at_time + interval '8 minutes');
  if assigned_device = device_b or assigned_participant <> 'B' then raise exception 'replacement must restore the permanent Participant B slot'; end if;

  update public.private_sessions set device_id = assigned_device where id = session_b2;
  failed := false;
  begin
    perform * from public.confirm_device_pairing(session_untrusted, request_untrusted, session_b2, at_time + interval '9 minutes');
  exception when insufficient_privilege then
    failed := sqlerrm = 'APPROVAL_REQUIRED';
  end;
  if not failed then raise exception 'Participant B must not approve another device'; end if;

  select call_id, state into active_call_id, call_state from public.transition_call_state(session_a, null, 'initiate', at_time);
  if call_state <> 'ringing' then raise exception 'call initiation must enter ringing'; end if;
  failed := false;
  begin
    perform * from public.transition_call_state(session_a, active_call_id, 'accept', at_time + interval '1 second');
  exception when invalid_parameter_value then failed := sqlerrm = 'CALL_TRANSITION_INVALID';
  end;
  if not failed then raise exception 'the caller must not accept its own call'; end if;
  select state into call_state from public.transition_call_state(session_b2, active_call_id, 'accept', at_time + interval '2 seconds');
  if call_state <> 'accepted' then raise exception 'only the callee can accept'; end if;
  select state into call_state from public.transition_call_state(session_a, active_call_id, 'connecting', at_time + interval '3 seconds');
  if call_state <> 'connecting' then raise exception 'accepted call must transition to connecting'; end if;
  select state into call_state from public.transition_call_state(session_b2, active_call_id, 'active', at_time + interval '4 seconds');
  if call_state <> 'active' then raise exception 'connecting call must transition to active'; end if;
  failed := false;
  begin
    perform * from public.transition_call_state(session_b2, null, 'initiate', at_time + interval '5 seconds');
  exception when unique_violation then failed := true;
  end;
  if not failed then raise exception 'a second active call must be rejected'; end if;
  select state into call_state from public.transition_call_state(session_b2, active_call_id, 'end', at_time + interval '6 seconds');
  if call_state <> 'ended' then raise exception 'either participant must be able to end a call'; end if;
  select call_id into stale_call_id from public.transition_call_state(session_b2, null, 'initiate', at_time + interval '10 seconds');
  select state into call_state from public.transition_call_state(session_a, stale_call_id, 'end', at_time + interval '60 seconds');
  if call_state <> 'missed' then raise exception 'an expired ringing call must become missed'; end if;
  failed := false;
  begin
    perform * from public.transition_call_state(session_untrusted, null, 'initiate', at_time + interval '11 minutes');
  exception when sqlstate '28000' then failed := true;
  end;
  if not failed then raise exception 'an unpaired session must not initiate a call'; end if;

  failed := false;
  begin
    insert into public.paired_devices(participant, credential_hash, label)
      values ('A', md5(random()::text) || md5(random()::text), 'Duplicate A');
  exception when unique_violation then failed := true;
  end;
  if not failed then raise exception 'the database must enforce one active device per participant slot'; end if;
end;
$test$;
rollback;
