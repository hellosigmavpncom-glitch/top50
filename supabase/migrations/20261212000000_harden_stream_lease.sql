-- Harden the shared stream lease so expiry never silently transfers ownership.
-- A crashed runner leaves a stale lease that requires operator verification and manual recovery.
-- This is intentional: a timeout cannot prove that an old FFmpeg process has stopped.
create or replace function public.acquire_stream_lease(
  p_owner_id text,
  p_ttl_seconds integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_generation bigint;
  v_expires timestamptz;
begin
  if p_owner_id is null or length(p_owner_id) < 8 or length(p_owner_id) > 200
     or p_ttl_seconds < 15 or p_ttl_seconds > 120 then
    raise exception 'Invalid owner ID or lease duration';
  end if;

  update private.stream_lease
  set owner_id = p_owner_id,
      generation = generation + 1,
      lease_expires_at = clock_timestamp() + make_interval(secs => p_ttl_seconds),
      updated_at = clock_timestamp()
  where lock_name = 'youtube-stream'
    and owner_id is null
  returning generation, lease_expires_at
  into v_generation, v_expires;

  if v_generation is not null then
    insert into private.stream_lease_events(event_type, owner_id, generation)
    values ('ACQUIRED', p_owner_id, v_generation);
    return jsonb_build_object('acquired', true, 'owner_id', p_owner_id, 'generation', v_generation, 'expires_at', v_expires);
  end if;

  insert into private.stream_lease_events(event_type, owner_id, details)
  values ('REJECTED', p_owner_id, '{"reason":"lease is still owned; expiry does not transfer ownership"}'::jsonb);
  return jsonb_build_object('acquired', false, 'reason', 'lease is still owned; operator recovery is required if the owner is gone');
end;
$$;

revoke all on function public.acquire_stream_lease(text, integer) from public, anon, authenticated;
grant execute on function public.acquire_stream_lease(text, integer) to service_role;
