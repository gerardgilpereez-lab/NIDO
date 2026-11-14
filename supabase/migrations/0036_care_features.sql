-- Mejoras de cuidado: stock de medicación con aviso de fin, ficha de la persona, «visto hoy»,
-- calendario por enlace (.ics) y resumen de la mañana.

-- ---------------------------------------------------------------------------
-- 1) Stock de medicación: unidades que quedan; cada toma «dada» descuenta una.
-- ---------------------------------------------------------------------------
alter table public.health_items
  add column stock_units int check (stock_units is null or stock_units between 0 and 10000);

create or replace function public.log_dose(p_item uuid, p_date date, p_slot text, p_status text, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare i public.health_items; v_id uuid;
begin
  select * into i from public.health_items where id = p_item;
  if not found or public.health_level(i.household_id, i.subject_user_id, i.subject_managed_id) < 2 then raise exception 'forbidden'; end if;
  if i.kind <> 'medication' or i.status <> 'active' then raise exception 'invalid input'; end if;
  if p_status not in ('given', 'skipped') or char_length(coalesce(p_note, '')) > 300 then raise exception 'invalid input'; end if;
  if p_date is null or p_date < current_date - 7 or p_date > current_date + 1 then raise exception 'invalid dates'; end if;
  if not ((p_slot = any (i.times)) or (p_slot = 'prn' and cardinality(i.times) = 0)) then raise exception 'invalid input'; end if;
  insert into public.medication_logs (item_id, household_id, dose_date, slot, status, logged_by, note)
  values (p_item, i.household_id, p_date, p_slot, p_status, auth.uid(), nullif(trim(p_note), ''))
  returning id into v_id;
  if p_status = 'given' and i.stock_units is not null then
    update public.health_items set stock_units = greatest(stock_units - 1, 0) where id = p_item;
  end if;
  perform public.log_audit(i.household_id, 'health.dose_logged', 'medication_log', v_id, jsonb_build_object('status', p_status));
  return v_id;
end;
$$;

-- Fija las unidades que quedan (null = dejar de controlar el stock). Rearma el aviso.
create function public.set_med_stock(p_item uuid, p_units int)
returns void language plpgsql security definer set search_path = public as $$
declare i public.health_items;
begin
  select * into i from public.health_items where id = p_item for update;
  if not found or i.kind <> 'medication' or i.status <> 'active'
     or public.health_level(i.household_id, i.subject_user_id, i.subject_managed_id) < 2 then
    raise exception 'forbidden';
  end if;
  if p_units is not null and p_units not between 0 and 10000 then raise exception 'invalid input'; end if;
  update public.health_items set stock_units = p_units where id = p_item;
  delete from public.reminders_sent where kind = 'health.stock_low' and ref_id = p_item;
  perform public.log_audit(i.household_id, 'health.stock_set', 'health_item', p_item);
end;
$$;

-- Aviso diario: quedan 5 días o menos (según tomas al día). Llega a quien gestiona esa persona.
create function public.remind_stock_low() returns int
language plpgsql security definer set search_path = public as $$
declare r record; u record; total int := 0; v_days numeric; v_key text;
begin
  for r in
    select i.id, i.household_id, i.subject_user_id, i.subject_managed_id, i.title, i.stock_units, cardinality(i.times) as per_day
    from public.health_items i
    where i.kind = 'medication' and i.status = 'active' and i.stock_units is not null and cardinality(i.times) > 0
      and (i.end_date is null or i.end_date >= current_date)
  loop
    v_days := r.stock_units::numeric / r.per_day;
    continue when v_days > 5;
    v_key := case when v_days <= 1 then 'last' else 'low' end;
    for u in
      select m.user_id from public.household_members m
      where m.household_id = r.household_id and m.status = 'active' and m.role in ('owner', 'administrator')
      union
      select g.grantee_id from public.health_grants g
      where g.household_id = r.household_id and g.level in ('log', 'manage')
        and g.subject_user_id is not distinct from r.subject_user_id and g.subject_managed_id is not distinct from r.subject_managed_id
      union
      select r.subject_user_id where r.subject_user_id is not null
    loop
      perform public.remind('health.stock_low', r.id, u.user_id, v_key, r.household_id, r.title);
      total := total + 1;
    end loop;
  end loop;
  return total;
end;
$$;
revoke all on function public.remind_stock_low() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) Ficha de la persona (contactos, médico, seguro, emergencias) y «visto hoy».
-- ---------------------------------------------------------------------------
create table public.person_cards (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  subject_user_id uuid references public.profiles (id) on delete cascade,
  subject_managed_id uuid references public.managed_profiles (id) on delete cascade,
  contacts text check (char_length(contacts) <= 1000),
  doctor text check (char_length(doctor) <= 300),
  insurance text check (char_length(insurance) <= 300),
  emergency text check (char_length(emergency) <= 1000),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  check ((subject_user_id is null) <> (subject_managed_id is null))
);
create unique index person_cards_uq on public.person_cards (household_id, coalesce(subject_user_id, subject_managed_id));

create table public.care_checkins (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  subject_user_id uuid references public.profiles (id) on delete cascade,
  subject_managed_id uuid references public.managed_profiles (id) on delete cascade,
  checked_by uuid references public.profiles (id) on delete set null,
  checked_at timestamptz not null default now(),
  note text check (char_length(note) <= 200),
  check ((subject_user_id is null) <> (subject_managed_id is null))
);
create index care_checkins_idx on public.care_checkins (household_id, subject_user_id, subject_managed_id, checked_at desc);

alter table public.person_cards enable row level security;
alter table public.care_checkins enable row level security;
create policy person_cards_select on public.person_cards for select
  using (public.health_level(household_id, subject_user_id, subject_managed_id) >= 1);
create policy care_checkins_select on public.care_checkins for select
  using (public.health_level(household_id, subject_user_id, subject_managed_id) >= 1);

create function public.save_person_card(
  p_household uuid, p_subject_user uuid, p_subject_managed uuid,
  p_contacts text, p_doctor text, p_insurance text, p_emergency text
) returns void language plpgsql security definer set search_path = public as $$
begin
  if (p_subject_user is null) = (p_subject_managed is null)
     or public.health_level(p_household, p_subject_user, p_subject_managed) < 3 then
    raise exception 'forbidden';
  end if;
  if char_length(coalesce(p_contacts, '')) > 1000 or char_length(coalesce(p_emergency, '')) > 1000
     or char_length(coalesce(p_doctor, '')) > 300 or char_length(coalesce(p_insurance, '')) > 300 then
    raise exception 'invalid text';
  end if;
  insert into public.person_cards (household_id, subject_user_id, subject_managed_id, contacts, doctor, insurance, emergency, updated_by, updated_at)
  values (p_household, p_subject_user, p_subject_managed, nullif(trim(p_contacts), ''), nullif(trim(p_doctor), ''),
          nullif(trim(p_insurance), ''), nullif(trim(p_emergency), ''), auth.uid(), now())
  on conflict (household_id, coalesce(subject_user_id, subject_managed_id)) do update
    set contacts = excluded.contacts, doctor = excluded.doctor, insurance = excluded.insurance,
        emergency = excluded.emergency, updated_by = auth.uid(), updated_at = now();
  perform public.log_audit(p_household, 'health.card_saved', 'person_card', null);
end;
$$;

create function public.checkin_person(p_household uuid, p_subject_user uuid, p_subject_managed uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if (p_subject_user is null) = (p_subject_managed is null)
     or public.health_level(p_household, p_subject_user, p_subject_managed) < 2 then
    raise exception 'forbidden';
  end if;
  if char_length(coalesce(p_note, '')) > 200 then raise exception 'invalid text'; end if;
  insert into public.care_checkins (household_id, subject_user_id, subject_managed_id, checked_by, note)
  values (p_household, p_subject_user, p_subject_managed, auth.uid(), nullif(trim(p_note), ''));
end;
$$;

revoke all on function public.set_med_stock(uuid, int), public.log_dose(uuid, date, text, text, text),
  public.save_person_card(uuid, uuid, uuid, text, text, text, text), public.checkin_person(uuid, uuid, uuid, text)
  from public, anon;
grant execute on function public.set_med_stock(uuid, int), public.log_dose(uuid, date, text, text, text),
  public.save_person_card(uuid, uuid, uuid, text, text, text, text), public.checkin_person(uuid, uuid, uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 3) Calendario por enlace (.ics). El enlace es un secreto: quien lo tiene lo lee.
--    Solo se publican los eventos del hogar (nunca los privados).
-- ---------------------------------------------------------------------------
create table public.calendar_feeds (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  unique (household_id, user_id)
);
alter table public.calendar_feeds enable row level security;
-- Sin políticas: solo funciones.

create function public.my_calendar_feed(p_household uuid) returns text
language sql stable security definer set search_path = public as $$
  select token from public.calendar_feeds
  where household_id = p_household and user_id = auth.uid() and auth.uid() is not null;
$$;

create function public.create_calendar_feed(p_household uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null or not public.has_permission(p_household, 'calendar', 'view') then raise exception 'forbidden'; end if;
  insert into public.calendar_feeds (household_id, user_id, token) values (p_household, auth.uid(), v_token)
  on conflict (household_id, user_id) do update set token = excluded.token, created_at = now();
  return v_token;
end;
$$;

create function public.revoke_calendar_feed(p_household uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  delete from public.calendar_feeds where household_id = p_household and user_id = auth.uid();
end;
$$;

-- La llama la ruta pública del .ics (sin sesión): el token es la credencial.
create function public.calendar_feed_events(p_token text)
returns table (
  id uuid, title text, description text, location text, start_at timestamptz, end_at timestamptz,
  all_day boolean, recurrence jsonb, tz text, household_name text, cancelled int[]
) language plpgsql stable security definer set search_path = public as $$
declare f public.calendar_feeds;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return; end if;
  select * into f from public.calendar_feeds where token = p_token;
  if not found or not public.is_active_member(f.household_id, f.user_id) then return; end if;
  return query
    select e.id, e.title, e.description, e.location, e.start_at, e.end_at, e.all_day, e.recurrence, h.timezone, h.name,
           coalesce((select array_agg(x.occurrence_index) from public.event_exceptions x where x.event_id = e.id), '{}'::int[])
    from public.events e join public.households h on h.id = e.household_id
    where e.household_id = f.household_id and e.status = 'active' and e.visibility = 'household'
      and (e.recurrence is not null or e.end_at > now() - interval '60 days')
    order by e.start_at
    limit 2000;
end;
$$;

revoke all on function public.my_calendar_feed(uuid), public.create_calendar_feed(uuid), public.revoke_calendar_feed(uuid),
  public.calendar_feed_events(text) from public, anon;
grant execute on function public.my_calendar_feed(uuid), public.create_calendar_feed(uuid), public.revoke_calendar_feed(uuid) to authenticated;
grant execute on function public.calendar_feed_events(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4) Resumen de la mañana (opcional, desactivado por defecto): un solo aviso con el día.
-- ---------------------------------------------------------------------------
create table public.push_digest (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  enabled boolean not null default false,
  hour smallint not null default 8 check (hour between 5 and 11)
);
alter table public.push_digest enable row level security;

create function public.my_push_digest() returns table (enabled boolean, hour smallint)
language sql stable security definer set search_path = public as $$
  select coalesce(d.enabled, false), coalesce(d.hour, 8::smallint)
  from (select 1) x left join public.push_digest d on d.user_id = auth.uid()
  where auth.uid() is not null;
$$;

create function public.set_push_digest(p_enabled boolean, p_hour int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or p_hour not between 5 and 11 then raise exception 'forbidden'; end if;
  insert into public.push_digest (user_id, enabled, hour) values (auth.uid(), p_enabled, p_hour)
  on conflict (user_id) do update set enabled = excluded.enabled, hour = excluded.hour;
end;
$$;

-- Índice de la repetición de un evento que cae en ese día (null si no cae). Misma aritmética que el calendario.
create function public.event_index_on(p_start timestamptz, p_rec jsonb, p_tz text, p_day date) returns int
language plpgsql immutable as $$
declare s date := (p_start at time zone p_tz)::date; k int := coalesce((p_rec ->> 'interval')::int, 1); n int; idx int; dim int;
begin
  if p_rec is null then return case when s = p_day then 0 end; end if;
  if p_day < s then return null; end if;
  dim := extract(day from (date_trunc('month', p_day) + interval '1 month - 1 day'))::int;
  case p_rec ->> 'freq'
    when 'daily' then
      n := p_day - s; if n % k <> 0 then return null; end if; idx := n / k;
    when 'weekly' then
      n := p_day - s; if n % (7 * k) <> 0 then return null; end if; idx := n / (7 * k);
    when 'monthly' then
      n := (extract(year from p_day)::int - extract(year from s)::int) * 12 + extract(month from p_day)::int - extract(month from s)::int;
      if n % k <> 0 or extract(day from p_day)::int <> least(extract(day from s)::int, dim) then return null; end if;
      idx := n / k;
    else
      n := extract(year from p_day)::int - extract(year from s)::int;
      if n % k <> 0 or extract(month from p_day) <> extract(month from s)
         or extract(day from p_day)::int <> least(extract(day from s)::int, dim) then return null; end if;
      idx := n / k;
  end case;
  if p_rec ? 'count' and idx >= (p_rec ->> 'count')::int then return null; end if;
  if p_rec ->> 'until' is not null and p_day > (p_rec ->> 'until')::date then return null; end if;
  return idx;
end;
$$;

create or replace function public.push_group(p_type text) returns text
language sql immutable as $$
  select case
    when p_type in ('health.dose_due', 'health.stock_low') then 'health'
    when p_type in ('event.soon', 'digest.morning') then 'reminders'
    when p_type in ('task.assigned', 'task.due_soon', 'task.overdue', 'responsibility.today', 'routine.done') then 'tasks'
    when p_type in ('event.invited', 'event.created', 'event.cancelled') then 'invites'
    else 'other'
  end;
$$;

create function public.send_morning_digest() returns int
language plpgsql security definer set search_path = public as $$
declare
  d record; v_now timestamp; v_day date; v_hh uuid; n_ev int; n_tk int; n_ds int; total int := 0; v_title text;
begin
  for d in
    select pd.user_id, pd.hour, coalesce(p.timezone, 'Europe/Madrid') as tz
    from public.push_digest pd join public.profiles p on p.id = pd.user_id
    where pd.enabled
  loop
    begin
      v_now := now() at time zone d.tz;
    exception when others then
      v_now := now() at time zone 'Europe/Madrid';
    end;
    continue when extract(hour from v_now)::int <> d.hour;
    v_day := v_now::date;
    select m.household_id into v_hh from public.household_members m
      where m.user_id = d.user_id and m.status = 'active' order by m.household_id limit 1;
    continue when v_hh is null;

    select count(*) into n_ev
    from public.events e
    join public.event_participants pa on pa.event_id = e.id and pa.user_id = d.user_id and pa.response <> 'declined'
    join public.households h on h.id = e.household_id
    where e.status = 'active' and public.is_active_member(e.household_id, d.user_id)
      and public.event_index_on(e.start_at, e.recurrence, h.timezone, v_day) is not null
      and not exists (select 1 from public.event_exceptions x
                      where x.event_id = e.id and x.occurrence_index = public.event_index_on(e.start_at, e.recurrence, h.timezone, v_day));

    select count(*) into n_tk from public.tasks t
    where t.assignee_id = d.user_id and t.status in ('pending', 'accepted', 'in_progress')
      and public.is_active_member(t.household_id, d.user_id)
      and t.due_at is not null and (t.due_at at time zone d.tz)::date <= v_day;

    select coalesce(sum(cardinality(i.times)), 0) into n_ds from public.health_items i
    where i.subject_user_id = d.user_id and i.kind = 'medication' and i.status = 'active'
      and (i.start_date is null or i.start_date <= v_day) and (i.end_date is null or i.end_date >= v_day);

    continue when n_ev + n_tk + n_ds = 0;
    -- Una sola vez al día por persona.
    insert into public.reminders_sent (kind, ref_id, user_id, key) values ('digest.morning', d.user_id, d.user_id, v_day::text)
    on conflict do nothing;
    continue when not found;
    v_title := n_ev || ' eventos, ' || n_tk || ' tareas, ' || n_ds || ' tomas';
    insert into public.notifications (user_id, household_id, type, ref_id, payload)
    values (d.user_id, v_hh, 'digest.morning', null,
            jsonb_build_object('title', v_title, 'events', n_ev, 'tasks', n_tk, 'doses', n_ds));
    total := total + 1;
  end loop;
  return total;
end;
$$;

revoke all on function public.send_morning_digest(), public.event_index_on(timestamptz, jsonb, text, date) from public, anon, authenticated;
revoke all on function public.my_push_digest(), public.set_push_digest(boolean, int) from public, anon;
grant execute on function public.my_push_digest(), public.set_push_digest(boolean, int) to authenticated;

-- Soporte del aviso de prueba: cada usuario lee solo sus propias suscripciones.
create function public.my_push_subs() returns table (endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public as $$
  select s.endpoint, s.p256dh, s.auth from public.push_subscriptions s where s.user_id = auth.uid() and auth.uid() is not null;
$$;
revoke all on function public.my_push_subs() from public, anon;
grant execute on function public.my_push_subs() to authenticated;

do $$ begin
  perform cron.schedule('nido-stock', '0 8 * * *', 'select public.remind_stock_low()');
  perform cron.schedule('nido-digest', '*/15 * * * *', 'select public.send_morning_digest()');
exception when others then
  raise notice 'pg_cron no disponible (entorno de pruebas)';
end $$;
