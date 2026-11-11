-- Recordatorios de eventos elegibles por quien los crea (minutos antes del inicio).
alter table public.events add column remind_minutes int[] not null default '{60}';

create function public.set_event_reminders(p_event uuid, p_minutes int[])
returns void language plpgsql security definer set search_path = public as $$
declare e public.events; m int[];
begin
  select * into e from public.events where id = p_event for update;
  if not found or e.status <> 'active'
     or not (e.created_by = auth.uid() or public.has_permission(e.household_id, 'calendar', 'edit'))
     or not public.has_permission(e.household_id, 'calendar', 'view') then
    raise exception 'forbidden';
  end if;
  select coalesce(array_agg(distinct x order by x), '{}') into m from unnest(coalesce(p_minutes, '{}')) x;
  if cardinality(m) > 4 or exists (select 1 from unnest(m) x where x not in (10, 30, 60, 120, 1440, 2880)) then
    raise exception 'invalid reminders';
  end if;
  update public.events set remind_minutes = m where id = p_event;
  perform public.log_audit(e.household_id, 'event.reminders', 'event', p_event);
end;
$$;
revoke all on function public.set_event_reminders(uuid, int[]) from public, anon;
grant execute on function public.set_event_reminders(uuid, int[]) to authenticated;

-- send_reminders: el bloque de eventos usa remind_minutes (solo se envía el aviso más cercano ya abierto).
create or replace function public.send_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r record; t text; local_now timestamp; due timestamp; total int := 0;
begin
  for r in
    select e.id, e.household_id, e.title, p.user_id,
           (select min(x) from unnest(e.remind_minutes) x where e.start_at - x * interval '1 minute' <= now()) as m
    from public.events e join public.event_participants p on p.event_id = e.id
    where e.status = 'active' and e.recurrence is null and not e.all_day
      and e.start_at > now() and p.response <> 'declined'
  loop
    if r.m is null then continue; end if;
    perform public.remind('event.soon', r.id, r.user_id, r.m::text, r.household_id, r.title); total := total + 1;
  end loop;

  for r in
    select k.id, k.household_id, k.title, k.assignee_id, k.due_at
    from public.tasks k
    where k.status in ('pending', 'accepted', 'in_progress') and k.assignee_id is not null
      and k.due_at is not null and k.due_at <= now() + interval '2 hours' and k.due_at > now() - interval '3 days'
  loop
    if r.due_at > now() then
      perform public.remind('task.due_soon', r.id, r.assignee_id, '', r.household_id, r.title);
    else
      perform public.remind('task.overdue', r.id, r.assignee_id, '', r.household_id, r.title);
    end if;
    total := total + 1;
  end loop;

  for r in
    select d.id, d.household_id, d.title, d.uploaded_by, d.expires_on
    from public.documents d
    where d.status = 'active' and d.expires_on is not null
      and d.expires_on >= current_date and d.expires_on <= current_date + 7
  loop
    perform public.remind('document.expiring', r.id, r.uploaded_by, case when r.expires_on <= current_date + 1 then 'last' else 'week' end, r.household_id, r.title);
    total := total + 1;
  end loop;

  for r in
    select i.id, i.household_id, i.subject_user_id, i.times, h.timezone
    from public.health_items i join public.households h on h.id = i.household_id
    where i.kind = 'medication' and i.status = 'active' and i.subject_user_id is not null
      and (i.start_date is null or i.start_date <= current_date) and (i.end_date is null or i.end_date >= current_date)
  loop
    local_now := now() at time zone r.timezone;
    foreach t in array r.times loop
      begin
        due := local_now::date + t::time;
      exception when others then continue;
      end;
      if local_now >= due and local_now < due + interval '16 minutes' then
        perform public.remind('health.dose_due', r.id, r.subject_user_id, local_now::date::text || t, r.household_id, null);
        total := total + 1;
      end if;
    end loop;
  end loop;

  delete from public.reminders_sent where sent_at < now() - interval '30 days';
  return total;
end;
$$;
revoke all on function public.send_reminders() from public, anon, authenticated;
