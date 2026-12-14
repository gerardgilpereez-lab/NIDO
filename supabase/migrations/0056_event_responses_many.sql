-- PERF-05: respuestas de varios eventos compartidos en una sola llamada (antes: un RPC por evento).
create function public.event_responses_many(p_events uuid[])
returns table (event_id uuid, household_name text, response text, guests smallint)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  return query
    select r.event_id, h.name, r.response, r.guests
    from public.event_rsvps r
    join public.households h on h.id = r.household_id
    join public.events e on e.id = r.event_id
    where r.event_id = any(p_events)
      and public.has_permission(e.household_id, 'calendar', 'view')
    order by r.event_id, h.name;
end;
$$;

revoke all on function public.event_responses_many(uuid[]) from public, anon;
grant execute on function public.event_responses_many(uuid[]) to authenticated;
