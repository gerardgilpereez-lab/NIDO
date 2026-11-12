-- Eventos de todo el día: aviso el mismo día a partir de las 8:00 (hora del hogar), una sola vez por persona.
create function public.remind_all_day_events(p_hour int default 8) returns int
language plpgsql security definer set search_path = public as $$
declare r record; total int := 0;
begin
  for r in
    select e.id, e.household_id, e.title, p.user_id, (e.start_at at time zone h.timezone)::date as d
    from public.events e
    join public.households h on h.id = e.household_id
    join public.event_participants p on p.event_id = e.id
    where e.status = 'active' and e.all_day and e.recurrence is null and p.response <> 'declined'
      and (e.start_at at time zone h.timezone)::date = (now() at time zone h.timezone)::date
      and extract(hour from (now() at time zone h.timezone)) >= p_hour
  loop
    perform public.remind('event.soon', r.id, r.user_id, 'allday:' || r.d::text, r.household_id, r.title);
    total := total + 1;
  end loop;
  return total;
end;
$$;
revoke all on function public.remind_all_day_events(int) from public, anon, authenticated;

do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('nido-allday', '*/15 * * * *', 'select public.remind_all_day_events()');
exception when others then
  raise notice 'pg_cron no disponible (entorno de pruebas)';
end $$;
