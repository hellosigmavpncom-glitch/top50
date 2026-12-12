-- Recover only the specific lease left by cancelled Production Rotation #3.
-- The RPC is safe to retry: it requires the exact owner and generation and refuses
-- recovery until that lease's heartbeat expiry has passed.
create or replace function public.recover_stream_lease(
  p_expected_owner_id text,
  p_expected_generation bigint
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
  if p_expected_owner_id is null or p_expected_owner_id <> 'production:3491:886433e1-3016-4a42-9206-b1e68b4b8154'
     or p_expected_generation is distinct from 27 then
    raise exception 'Recovery is restricted to the verified cancelled production owner and generation';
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

  if v_lease.owner_id is distinct from p_expected_owner_id
     or v_lease.generation is distinct from p_expected_generation then
    return jsonb_build_object(
      'recovered', false,
      'reason', 'current owner does not match the verified cancelled runner',
      'current_generation', v_lease.generation
    );
  end if;

  if v_lease.lease_expires_at is null or v_lease.lease_expires_at >= v_now then
    return jsonb_build_object(
      'recovered', false,
      'reason', 'the verified owner lease has not expired',
      'lease_expires_at', v_lease.lease_expires_at
    );
  end if;

  update private.stream_lease
  set owner_id = null,
      lease_expires_at = null,
      updated_at = v_now
  where lock_name = 'youtube-stream'
    and owner_id = p_expected_owner_id
    and generation = p_expected_generation;

  if not found then
    return jsonb_build_object('recovered', false, 'reason', 'lease changed during recovery; no update made');
  end if;

  insert into private.stream_lease_events(event_type, owner_id, generation, details)
  values (
    'RELEASED',
    p_expected_owner_id,
    p_expected_generation,
    jsonb_build_object('reason', 'operator recovery of confirmed cancelled GitHub Actions runner', 'recovered_at', v_now)
  );

  return jsonb_build_object(
    'recovered', true,
    'already_clear', false,
    'owner_id', p_expected_owner_id,
    'generation', p_expected_generation,
    'previous_expires_at', v_lease.lease_expires_at
  );
end;
$$;

revoke all on function public.recover_stream_lease(text, bigint) from public, anon, authenticated;
grant execute on function public.recover_stream_lease(text, bigint) to service_role;
