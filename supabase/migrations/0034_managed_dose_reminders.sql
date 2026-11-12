-- Avisos de medicación para personas sin cuenta (p. ej. el abuelo): llegan a quienes pueden registrar sus tomas
-- (propietario y administradores, y quien tenga permiso «registrar» o «gestionar» sobre esa persona).
create function public.remind_managed_doses() returns int
language plpgsql security definer set search_path = public as $$
declare r record; u record; t text; local_now timestamp; due timestamp; total int := 0;
begin
  for r in
    select i.id, i.household_id, i.subject_managed_id, i.times, h.timezone, p.name
    from public.health_items i
    join public.households h on h.id = i.household_id
    join public.managed_profiles p on p.id = i.subject_managed_id and p.archived_at is null
    where i.kind = 'medication' and i.status = 'active' and i.subject_managed_id is not null
      and (i.start_date is null or i.start_date <= current_date) and (i.end_date is null or i.end_date >= current_date)
  loop
    local_now := now() at time zone r.timezone;
    foreach t in array r.times loop
      begin
        due := local_now::date + t::time;
      exception when others then continue;
      end;
      if local_now >= due and local_now < due + interval '16 minutes' then
        for u in
          select m.user_id from public.household_members m
          where m.household_id = r.household_id and m.status = 'active' and m.role in ('owner', 'administrator')
          union
          select g.grantee_id from public.health_grants g
          where g.household_id = r.household_id and g.subject_managed_id = r.subject_managed_id and g.level in ('log', 'manage')
        loop
          perform public.remind('health.dose_due', r.id, u.user_id, local_now::date::text || t, r.household_id, r.name);
          total := total + 1;
        end loop;
      end if;
    end loop;
  end loop;
  return total;
end;
$$;
revoke all on function public.remind_managed_doses() from public, anon, authenticated;

do $$ begin
  perform cron.schedule('nido-managed-doses', '*/15 * * * *', 'select public.remind_managed_doses()');
exception when others then
  raise notice 'pg_cron no disponible (entorno de pruebas)';
end $$;
