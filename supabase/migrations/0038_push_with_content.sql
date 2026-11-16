-- Los avisos push llevan el contenido: el mensaje del chat y el nombre de la medicación (con su dosis).

-- remind() admite un detalle opcional (se guarda en el aviso y viaja en el push).
drop function public.remind(text, uuid, uuid, text, uuid, text);
create function public.remind(p_kind text, p_ref uuid, p_user uuid, p_key text, p_household uuid, p_title text default null, p_detail text default null)
returns void language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_user is null or not public.is_active_member(p_household, p_user) then return; end if;
  insert into public.reminders_sent (kind, ref_id, user_id, key) values (p_kind, p_ref, p_user, p_key)
  on conflict do nothing;
  get diagnostics n = row_count;
  if n = 1 then
    insert into public.notifications (user_id, household_id, type, ref_id, payload)
    values (p_user, p_household, p_kind, p_ref,
      case when p_title is null and p_detail is null then '{}'::jsonb
           else jsonb_strip_nulls(jsonb_build_object('title', p_title, 'detail', p_detail)) end);
  end if;
end;
$$;
revoke all on function public.remind(text, uuid, uuid, text, uuid, text, text) from public, anon, authenticated;

create or replace function public.dispatch_push() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare v_url text; v_secret text; v_subs jsonb;
begin
  begin
    if not public.push_wanted(new.user_id, new.type) then return new; end if;
    select value into v_url from public.app_settings where key = 'push_url';
    select value into v_secret from public.app_settings where key = 'push_secret';
    if v_url is null or v_secret is null then return new; end if;
    select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth))
      into v_subs from public.push_subscriptions where user_id = new.user_id;
    if v_subs is null then return new; end if;
    perform net.http_post(
      url := v_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
      body := jsonb_build_object('type', new.type, 'household', new.household_id, 'title', new.payload ->> 'title', 'detail', new.payload ->> 'detail', 'subs', v_subs));
  exception when others then
    null;
  end;
  return new;
end;
$$;


create or replace function public.notify_chat_message() returns trigger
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
      values (m.user_id, new.household_id, 'chat.message', new.id,
        jsonb_build_object('title', coalesce(v_name, ''), 'detail', left(new.body, 140)));
    end loop;
  exception when others then
    null;
  end;
  return new;
end;
$$;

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
    select i.id, i.household_id, i.subject_user_id, i.times, i.title, i.dose, h.timezone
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
        perform public.remind('health.dose_due', r.id, r.subject_user_id, local_now::date::text || t, r.household_id, null,
          r.title || coalesce(' · ' || nullif(trim(r.dose), ''), ''));
        total := total + 1;
      end if;
    end loop;
  end loop;

  delete from public.reminders_sent where sent_at < now() - interval '30 days';
  return total;
end;
$$;
revoke all on function public.send_reminders() from public, anon, authenticated;

create or replace function public.remind_managed_doses() returns int
language plpgsql security definer set search_path = public as $$
declare r record; u record; t text; local_now timestamp; due timestamp; total int := 0;
begin
  for r in
    select i.id, i.household_id, i.subject_managed_id, i.times, i.title, i.dose, h.timezone, p.name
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
          perform public.remind('health.dose_due', r.id, u.user_id, local_now::date::text || t, r.household_id, r.name,
            r.title || coalesce(' · ' || nullif(trim(r.dose), ''), ''));
          total := total + 1;
        end loop;
      end if;
    end loop;
  end loop;
  return total;
end;
$$;
revoke all on function public.remind_managed_doses() from public, anon, authenticated;
