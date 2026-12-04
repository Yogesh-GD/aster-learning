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
  select session_record.* into session_row
    from public.private_sessions as session_record
    where session_record.id = p_session_id
    for update;
  if not found or session_row.revoked_at is not null or session_row.expires_at <= p_now then
    raise exception using errcode = '28000', message = 'SESSION_INVALID';
  end if;
  select pairing_request.* into pairing
    from public.device_pairing_requests as pairing_request
    where pairing_request.id = p_request_id
      and pairing_request.session_id = p_session_id
      and pairing_request.state = 'pending'
    for update;
  if not found or pairing.expires_at <= p_now then
    raise exception using errcode = '22023', message = 'PAIRING_INVALID';
  end if;
  if session_row.device_id is not null then
    select active_device.participant into slot_name
      from public.paired_devices as active_device
      where active_device.id = session_row.device_id
        and active_device.revoked_at is null;
    if slot_name is not null then
      update public.device_pairing_requests as pairing_request
        set state = 'rejected'
        where pairing_request.id = pairing.id;
      raise exception using errcode = '22023', message = 'SESSION_ALREADY_PAIRED';
    end if;
  end if;
  if exists (
    select 1
      from public.paired_devices as active_device
      where active_device.participant = 'A'
        and active_device.revoked_at is null
  ) then
    slot_name := 'B';
    select exists (
      select 1
        from public.private_sessions as approver_session
        join public.paired_devices as approver_device
          on approver_device.id = approver_session.device_id
        where approver_session.id = p_approver_session_id
          and approver_session.revoked_at is null
          and approver_session.expires_at > p_now
          and approver_device.participant = 'A'
          and approver_device.revoked_at is null
    ) into approver_valid;
    if not coalesce(approver_valid, false) then
      raise exception using errcode = '42501', message = 'APPROVAL_REQUIRED';
    end if;
  else
    slot_name := 'A';
  end if;
  if exists (
    select 1
      from public.paired_devices as occupied_device
      where occupied_device.participant = slot_name
        and occupied_device.revoked_at is null
  ) then
    raise exception using errcode = '23505', message = 'PAIRING_SLOTS_FULL';
  end if;
  insert into public.paired_devices as new_device (participant, credential_hash, label)
    values (slot_name, pairing.credential_hash, pairing.label)
    returning new_device.id into new_device_id;
  update public.private_sessions as session_record
    set device_id = new_device_id, last_seen_at = p_now
    where session_record.id = p_session_id;
  update public.device_pairing_requests as pairing_request
    set state = 'confirmed', confirmed_device_id = new_device_id
    where pairing_request.id = pairing.id;
  return query select new_device_id, slot_name;
end;
$function$;

revoke all on function public.confirm_device_pairing(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.confirm_device_pairing(uuid, uuid, uuid, timestamptz) to service_role;
