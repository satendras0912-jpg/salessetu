-- Match the PostgREST connection identity. Its selected API role alone
-- must not qualify it for the JWT-free direct-maintenance path.
begin;
set local role service_role;
do $$ begin
  if session_user <> 'authenticator' or current_user <> 'service_role' or auth.role() is not null then
    raise exception 'Wrong API connection context';
  end if;
  begin
    perform public.retry_lead_capture_intakes(1);
    raise exception 'Missing service claim was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Only service_role may retry lead capture intake' then raise; end if;
  end;
end $$;
rollback;
