-- Avisos push del chat y aviso de tareas 8 horas antes.
-- 1) Grupo de avisos «chat» (activado por defecto). 2) Un aviso por mensaje a los demás miembros.
-- 3) send_reminders: tareas a 8 h y a 2 h del vencimiento.

alter table public.push_prefs drop constraint if exists push_prefs_grp_check;
alter table public.push_prefs add constraint push_prefs_grp_check
  check (grp in ('health', 'reminders', 'tasks', 'invites', 'chat', 'other'));

create or replace function public.push_group(p_type text) returns text
language sql immutable as $$
  select case
    when p_type = 'health.dose_due' then 'health'
    when p_type = 'event.soon' then 'reminders'
    when p_type in ('task.assigned', 'task.due_soon', 'task.overdue', 'responsibility.today') then 'tasks'
    when p_type in ('event.invited', 'event.created', 'event.cancelled') then 'invites'
    when p_type = 'chat.message' then 'chat'
    else 'other'
  end;
$$;

create or replace function public.my_push_prefs() returns table (grp text, enabled boolean)
language sql stable security definer set search_path = public as $$
  select g, coalesce(p.enabled, public.push_default(g))
  from unnest(array['health', 'reminders', 'tasks', 'invites', 'chat', 'other']) g
  left join public.push_prefs p on p.user_id = auth.uid() and p.grp = g
  where auth.uid() is not null;
$$;

create or replace function public.set_push_pref(p_group text, p_enabled boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  if p_group not in ('health', 'reminders', 'tasks', 'invites', 'chat', 'other') then raise exception 'invalid group'; end if;
  insert into public.push_prefs (user_id, grp, enabled) values (auth.uid(), p_group, coalesce(p_enabled, false))
  on conflict (user_id, grp) do update set enabled = excluded.enabled;
end;
$$;

-- ¿Puede este usuario ver el chat del hogar? (misma lógica que has_permission, pero para un usuario concreto)
create function public.can_view_chat(p_household uuid, p_user uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r public.household_role; o boolean;
begin
  select m.role into r from public.household_members m
  where m.household_id = p_household and m.user_id = p_user and m.status = 'active';
  if r is null then return false; end if;
  select allowed into o from public.member_permission_overrides
  where household_id = p_household and user_id = p_user and module = 'chat' and action = 'view';
  if o is not null and r <> 'owner' then return o; end if;
  return exists (select 1 from public.role_permissions where role = r and module = 'chat' and action = 'view');
end;
$$;

-- Un mensaje nuevo avisa al resto del hogar. Sin repetir: no avisa a quien lo está leyendo (últimos 2 min)
-- ni a quien ya tiene un aviso de chat sin leer de los últimos 10 minutos.
create function public.notify_chat_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare m record; v_name text;
begin
  begin
    select display_name into v_name from public.profiles where id = new.sender_id;
    for m in
      select hm.user_id from public.household_members hm
      where hm.household_id = new.household_id and hm.status = 'active' and hm.user_id is distinct from new.sender_id
    loop
      continue when not public.can_view_chat(new.household_id, m.user_id);
      continue when exists (select 1 from public.chat_reads c
        where c.household_id = new.household_id and c.user_id = m.user_id and c.last_read_at > now() - interval '2 minutes');
      continue when exists (select 1 from public.notifications n
        where n.user_id = m.user_id and n.household_id = new.household_id and n.type = 'chat.message'
          and n.read_at is null and n.created_at > now() - interval '10 minutes');
      insert into public.notifications (user_id, household_id, type, ref_id, payload)
      values (m.user_id, new.household_id, 'chat.message', new.id, jsonb_build_object('title', coalesce(v_name, '')));
    end loop;
  exception when others then
    null; -- un fallo de avisos nunca debe impedir enviar el mensaje
  end;
  return new;
end;
$$;

create trigger chat_messages_notify after insert on public.chat_messages
  for each row execute function public.notify_chat_message();

revoke all on function public.can_view_chat(uuid, uuid), public.notify_chat_message() from public, anon, authenticated;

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

  -- Tareas sin terminar: aviso 8 h antes, otro 2 h antes y uno cuando ya vencieron (una vez cada uno).
  for r in
    select k.id, k.household_id, k.title, k.assignee_id, k.due_at
    from public.tasks k
    where k.status in ('pending', 'accepted', 'in_progress') and k.assignee_id is not null
      and k.due_at is not null and k.due_at <= now() + interval '8 hours' and k.due_at > now() - interval '3 days'
  loop
    if r.due_at > now() + interval '2 hours' then
      perform public.remind('task.due_soon', r.id, r.assignee_id, '8h', r.household_id, r.title);
    elsif r.due_at > now() then
      perform public.remind('task.due_soon', r.id, r.assignee_id, '2h', r.household_id, r.title);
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
