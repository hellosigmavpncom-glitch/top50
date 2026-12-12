-- Recover an expired lease only after the matching GitHub production run is cancelled.
-- The run-specific owner prefix prevents a recovery event from clearing a different publisher.
create or replace function public.recover_cancelled_production_stream_lease(
  p_expected_owner_prefix text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lease private.stream_lease%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  if p_expected_owner_prefix is null
     or p_expected_owner_prefix !~ '^production-[0-9]+:$' then
    raise exception 'Recovery requires a run-specific production owner prefix';
  end if;

  select * into v_lease
  from private.stream_lease
  where lock_name = 'youtube-stream'
  for update;

  if not found then
    return jsonb_build_object('recovered', false, 'reason', 'stream lease row was not found');
  end if;

  if v_lease.owner_id is null then
    return jsonb_build_object('recovered', true, 'already_clear', true);
  end if;

  if left(v_lease.owner_id, length(p_expected_owner_prefix)) <> p_expected_owner_prefix then
    return jsonb_build_object('recovered', false, 'reason', 'current owner does not match the cancelled production run');
  end if;

  if v_lease.lease_expires_at is null or v_lease.lease_expires_at >= v_now then
    return jsonb_build_object('recovered', false, 'reason', 'cancelled runner lease has not expired', 'lease_expires_at', v_lease.lease_expires_at);
  end if;

  update private.stream_lease
  set owner_id = null,
      lease_expires_at = null,
      updated_at = v_now
  where lock_name = 'youtube-stream'
    and owner_id = v_lease.owner_id
    and generation = v_lease.generation
    and lease_expires_at < v_now;

  if not found then
    return jsonb_build_object('recovered', false, 'reason', 'lease changed during recovery; no update made');
  end if;

  insert into private.stream_lease_events(event_type, owner_id, generation, details)
  values ('RELEASED', v_lease.owner_id, v_lease.generation,
    jsonb_build_object('reason', 'recovery after matching GitHub production workflow cancellation', 'owner_prefix', p_expected_owner_prefix, 'recovered_at', v_now));

  return jsonb_build_object('recovered', true, 'already_clear', false, 'owner_id', v_lease.owner_id, 'generation', v_lease.generation, 'previous_expires_at', v_lease.lease_expires_at);
end;
$$;

revoke all on function public.recover_cancelled_production_stream_lease(text) from public, anon, authenticated;
grant execute on function public.recover_cancelled_production_stream_lease(text) to service_role;
