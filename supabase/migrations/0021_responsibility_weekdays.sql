-- Días de la semana en las responsabilidades (1 = lunes ... 7 = domingo) y aviso al responsable ese día a las 8:00.
alter table public.responsibilities add column weekdays smallint[] not null default '{}';

create function public.set_responsibility_weekdays(p_id uuid, p_days int[])
returns void language plpgsql security definer set search_path = public as $$
declare r public.responsibilities; d smallint[];
begin
  select * into r from public.responsibilities where id = p_id for update;
  if not found or not public.has_permission(r.household_id, 'tasks', 'view')
     or not (r.created_by = auth.uid() or public.has_permission(r.household_id, 'tasks', 'edit')) then
    raise exception 'forbidden';
  end if;
  select coalesce(array_agg(distinct x::smallint order by x::smallint), '{}') into d from unnest(coalesce(p_days, '{}')) x;
  if exists (select 1 from unnest(d) x where x not between 1 and 7) then raise exception 'invalid weekdays'; end if;
  update public.responsibilities set weekdays = d where id = p_id;
  perform public.log_audit(r.household_id, 'responsibility.weekdays', 'responsibility', p_id);
end;
$$;

create function public.remind_responsibilities() returns int
language plpgsql security definer set search_path = public as $$
declare r record; local_now timestamp; total int := 0;
begin
  for r in
    select x.id, x.household_id, x.title, x.owner_id, x.weekdays, h.timezone
    from public.responsibilities x join public.households h on h.id = x.household_id
    where x.status = 'active' and cardinality(x.weekdays) > 0
  loop
    local_now := now() at time zone r.timezone;
    if extract(isodow from local_now)::int = any (r.weekdays) and local_now::time >= time '08:00' then
      perform public.remind('responsibility.today', r.id, r.owner_id, local_now::date::text, r.household_id, r.title);
      total := total + 1;
    end if;
  end loop;
  return total;
end;
$$;

revoke all on function public.set_responsibility_weekdays(uuid, int[]), public.remind_responsibilities() from public, anon;
grant execute on function public.set_responsibility_weekdays(uuid, int[]) to authenticated;
revoke execute on function public.remind_responsibilities() from authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('nido-responsibilities', '*/15 * * * *', 'select public.remind_responsibilities()');
exception when others then
  raise notice 'pg_cron no disponible (entorno de pruebas)';
end $$;
