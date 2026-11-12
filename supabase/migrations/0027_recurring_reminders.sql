-- Avisos de eventos que se repiten: misma lógica que los puntuales, ocurrencia a ocurrencia.
-- La aritmética mensual y anual (31 de enero + 1 mes = 28 de febrero) coincide con la que usa el calendario.
create or replace function public.remind_recurring_events() returns int
language plpgsql security definer set search_path = public as $$
declare
  e record; base timestamp; s timestamptz; i int; k int; unit text; step interval;
  m int; total int := 0; u record;
begin
  for e in
    select ev.id, ev.household_id, ev.title, ev.start_at, ev.recurrence, ev.remind_minutes, h.timezone as tz
    from public.events ev join public.households h on h.id = ev.household_id
    where ev.status = 'active' and ev.recurrence is not null and not ev.all_day
  loop
    k := coalesce((e.recurrence ->> 'interval')::int, 1);
    base := e.start_at at time zone e.tz;
    i := 0;
    if e.recurrence ->> 'freq' in ('daily', 'weekly') then
      i := greatest(0, floor(extract(epoch from (now() - e.start_at)) / (86400 * k * case when e.recurrence ->> 'freq' = 'weekly' then 7 else 1 end)) - 1)::int;
    end if;
    loop
      exit when i >= 20000;
      exit when e.recurrence ? 'count' and i >= (e.recurrence ->> 'count')::int;
      step := case e.recurrence ->> 'freq'
        when 'daily' then make_interval(days => k * i)
        when 'weekly' then make_interval(days => 7 * k * i)
        when 'monthly' then make_interval(months => k * i)
        else make_interval(years => k * i) end;
      exit when e.recurrence ->> 'until' is not null and (base + step)::date > (e.recurrence ->> 'until')::date;
      s := (base + step) at time zone e.tz;
      exit when s > now() + interval '3 days';
      if s > now() and not exists (select 1 from public.event_exceptions x where x.event_id = e.id and x.occurrence_index = i) then
        select min(x) into m from unnest(e.remind_minutes) x where s - x * interval '1 minute' <= now();
        if m is not null then
          for u in select p.user_id from public.event_participants p where p.event_id = e.id and p.response <> 'declined' loop
            perform public.remind('event.soon', e.id, u.user_id, i::text || ':' || m::text, e.household_id, e.title);
            total := total + 1;
          end loop;
        end if;
      end if;
      i := i + 1;
    end loop;
  end loop;
  return total;
end;
$$;
revoke all on function public.remind_recurring_events() from public, anon, authenticated;

do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('nido-recurring', '*/15 * * * *', 'select public.remind_recurring_events()');
exception when others then
  raise notice 'pg_cron no disponible (entorno de pruebas)';
end $$;
