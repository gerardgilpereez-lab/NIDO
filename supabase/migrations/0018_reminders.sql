-- Recordatorios automáticos: eventos próximos, tareas, documentos que caducan y tomas de medicación.
-- Se ejecuta cada 15 minutos (pg_cron). Cada recordatorio se envía una sola vez.

create table public.reminders_sent (
  kind text not null,
  ref_id uuid not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  key text not null default '',
  sent_at timestamptz not null default now(),
  primary key (kind, ref_id, user_id, key)
);
alter table public.reminders_sent enable row level security;

create function public.remind(p_kind text, p_ref uuid, p_user uuid, p_key text, p_household uuid, p_title text default null)
returns void language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_user is null or not public.is_active_member(p_household, p_user) then return; end if;
  insert into public.reminders_sent (kind, ref_id, user_id, key) values (p_kind, p_ref, p_user, p_key)
  on conflict do nothing;
  get diagnostics n = row_count;
  if n = 1 then
    insert into public.notifications (user_id, household_id, type, ref_id, payload)
    values (p_user, p_household, p_kind, p_ref, case when p_title is null then '{}'::jsonb else jsonb_build_object('title', p_title) end);
  end if;
end;
$$;

create function public.send_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r record; t text; local_now timestamp; due timestamp; total int := 0;
begin
  -- Eventos (no repetidos) que empiezan en la próxima hora: a quienes participan.
  for r in
    select e.id, e.household_id, e.title, p.user_id
    from public.events e join public.event_participants p on p.event_id = e.id
    where e.status = 'active' and e.recurrence is null and not e.all_day
      and e.start_at > now() and e.start_at <= now() + interval '1 hour' and p.response <> 'declined'
  loop
    perform public.remind('event.soon', r.id, r.user_id, '', r.household_id, r.title); total := total + 1;
  end loop;

  -- Tareas: vencen en las próximas 2 horas, o ya vencidas (una vez).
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

  -- Documentos que caducan en 7 días o menos: a quien los subió.
  for r in
    select d.id, d.household_id, d.title, d.uploaded_by, d.expires_on
    from public.documents d
    where d.status = 'active' and d.expires_on is not null
      and d.expires_on >= current_date and d.expires_on <= current_date + 7
  loop
    perform public.remind('document.expiring', r.id, r.uploaded_by, case when r.expires_on <= current_date + 1 then 'last' else 'week' end, r.household_id, r.title);
    total := total + 1;
  end loop;

  -- Medicación de personas con cuenta: a la propia persona, a la hora de la toma (ventana de 15 min).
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

revoke all on function public.remind(text, uuid, uuid, text, uuid, text), public.send_reminders() from public, anon, authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('nido-reminders', '*/15 * * * *', 'select public.send_reminders()');
exception when others then
  raise notice 'pg_cron no disponible (entorno de pruebas)';
end $$;
