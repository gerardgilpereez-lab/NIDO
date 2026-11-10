-- Nido · Fase 2: calendario, tareas, responsabilidades y avisos internos.
-- Igual que en la Fase 1: el cliente solo LEE (con RLS); toda escritura pasa por funciones que comprueban permisos.

-- ---------------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------------
create table public.events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text check (char_length(description) <= 2000),
  location text check (char_length(location) <= 200),
  start_at timestamptz not null,
  end_at timestamptz not null,
  all_day boolean not null default false,
  visibility text not null default 'household' check (visibility in ('household', 'private')),
  recurrence jsonb,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_at >= start_at)
);
create index events_household_start_idx on public.events (household_id, start_at);

create table public.event_participants (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  response text not null default 'pending' check (response in ('pending', 'accepted', 'declined')),
  primary key (event_id, user_id)
);

create table public.event_managed_participants (
  event_id uuid not null references public.events (id) on delete cascade,
  managed_profile_id uuid not null references public.managed_profiles (id) on delete cascade,
  primary key (event_id, managed_profile_id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  notes text check (char_length(notes) <= 2000),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  due_at timestamptz,
  assignee_id uuid references public.profiles (id) on delete set null,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'in_progress', 'done', 'rejected', 'cancelled')),
  recurrence jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  completed_by uuid references public.profiles (id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_household_idx on public.tasks (household_id, status, due_at);
create index tasks_assignee_idx on public.tasks (assignee_id);

create table public.responsibilities (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  notes text check (char_length(notes) <= 2000),
  owner_id uuid not null references public.profiles (id),
  backup_id uuid references public.profiles (id) on delete set null,
  frequency text not null default 'ongoing' check (frequency in ('daily', 'weekly', 'monthly', 'yearly', 'ongoing')),
  next_review date,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (backup_id is null or backup_id <> owner_id)
);
create index responsibilities_household_idx on public.responsibilities (household_id);

-- Avisos internos (solo cambios importantes: asignaciones, invitaciones a eventos, cambios y cancelaciones).
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  type text not null,
  ref_id uuid,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_user_idx on public.notifications (user_id, read_at, created_at desc);

-- ---------------------------------------------------------------------------
-- Funciones internas (no ejecutables por clientes)
-- ---------------------------------------------------------------------------
create function public.is_active_member(hid uuid, uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = hid and m.user_id = uid and m.status = 'active'
      and (m.expires_at is null or m.expires_at > now())
  );
$$;

-- Personas a las que se puede asignar tareas o responsabilidades.
create function public.is_assignable_member(hid uuid, uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = hid and m.user_id = uid and m.status = 'active'
      and (m.expires_at is null or m.expires_at > now())
      and m.role in ('owner', 'administrator', 'adult', 'teen')
  );
$$;

create function public.notify(hid uuid, uid uuid, p_type text, rid uuid, meta jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if uid is null or uid = auth.uid() or not public.is_active_member(hid, uid) then return; end if;
  insert into public.notifications (user_id, household_id, type, ref_id, payload)
  values (uid, hid, p_type, rid, coalesce(meta, '{}'::jsonb));
end;
$$;

create function public.valid_recurrence(r jsonb)
returns boolean language sql immutable as $$
  select r is null or (
    jsonb_typeof(r) = 'object'
    and r ->> 'freq' in ('daily', 'weekly', 'monthly', 'yearly')
    and case when coalesce(r ->> 'interval', '1') ~ '^[0-9]{1,2}$'
             then coalesce(r ->> 'interval', '1')::int between 1 and 52 else false end
    and (r ->> 'until' is null or (r ->> 'until') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    and case when coalesce(r ->> 'count', '1') ~ '^[0-9]{1,3}$'
             then coalesce(r ->> 'count', '1')::int between 1 and 730 else false end
  );
$$;

create function public.check_event_fields(
  p_title text, p_desc text, p_loc text, p_start timestamptz, p_end timestamptz, p_visibility text, p_rec jsonb
) returns void language plpgsql stable set search_path = public as $$
begin
  if p_title is null or char_length(p_title) not between 1 and 120 then raise exception 'invalid title'; end if;
  if char_length(coalesce(p_desc, '')) > 2000 or char_length(coalesce(p_loc, '')) > 200 then raise exception 'invalid text'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'invalid dates'; end if;
  if p_visibility not in ('household', 'private') then raise exception 'invalid visibility'; end if;
  if not public.valid_recurrence(p_rec) then raise exception 'invalid recurrence'; end if;
end;
$$;

create function public.set_event_participants(p_event uuid, hid uuid, p_users uuid[], p_managed uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare u uuid; m uuid;
begin
  delete from public.event_participants where event_id = p_event;
  delete from public.event_managed_participants where event_id = p_event;
  foreach u in array coalesce(p_users, '{}'::uuid[]) loop
    if not public.is_assignable_member(hid, u) then raise exception 'invalid participants'; end if;
    insert into public.event_participants (event_id, user_id, response)
    values (p_event, u, case when u = auth.uid() then 'accepted' else 'pending' end)
    on conflict do nothing;
    perform public.notify(hid, u, 'event.invited', p_event);
  end loop;
  foreach m in array coalesce(p_managed, '{}'::uuid[]) loop
    if not exists (select 1 from public.managed_profiles where id = m and household_id = hid and archived_at is null) then
      raise exception 'invalid participants';
    end if;
    insert into public.event_managed_participants (event_id, managed_profile_id) values (p_event, m) on conflict do nothing;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Eventos
-- ---------------------------------------------------------------------------
create function public.create_event(
  p_household uuid, p_title text, p_description text, p_location text,
  p_start timestamptz, p_end timestamptz, p_all_day boolean, p_visibility text,
  p_recurrence jsonb, p_participants uuid[], p_managed uuid[]
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_title text := trim(p_title);
begin
  if auth.uid() is null or not public.has_permission(p_household, 'calendar', 'create') then
    raise exception 'forbidden';
  end if;
  perform public.check_event_fields(v_title, p_description, p_location, p_start, p_end, p_visibility, p_recurrence);
  if p_visibility = 'private'
     and (coalesce(array_length(p_participants, 1), 0) > 0 or coalesce(array_length(p_managed, 1), 0) > 0) then
    raise exception 'invalid participants';
  end if;

  insert into public.events (household_id, title, description, location, start_at, end_at, all_day, visibility, recurrence, created_by)
  values (p_household, v_title, nullif(trim(p_description), ''), nullif(trim(p_location), ''), p_start, p_end,
          coalesce(p_all_day, false), p_visibility, p_recurrence, auth.uid())
  returning id into v_id;
  perform public.set_event_participants(v_id, p_household, p_participants, p_managed);
  return v_id;
end;
$$;

create function public.update_event(
  p_event uuid, p_title text, p_description text, p_location text,
  p_start timestamptz, p_end timestamptz, p_all_day boolean,
  p_participants uuid[] default null, p_managed uuid[] default null
) returns void language plpgsql security definer set search_path = public as $$
declare e public.events; v_title text := trim(p_title); v_changed boolean; u uuid;
begin
  select * into e from public.events where id = p_event for update;
  if not found or e.status <> 'active'
     or not (e.created_by = auth.uid()
             or (e.visibility = 'household' and public.has_permission(e.household_id, 'calendar', 'edit')))
     or not public.has_permission(e.household_id, 'calendar', 'view') then
    raise exception 'forbidden';
  end if;
  perform public.check_event_fields(v_title, p_description, p_location, p_start, p_end, e.visibility, e.recurrence);
  v_changed := e.start_at <> p_start or e.end_at <> p_end or coalesce(e.location, '') <> coalesce(trim(p_location), '');

  update public.events set title = v_title, description = nullif(trim(p_description), ''),
    location = nullif(trim(p_location), ''), start_at = p_start, end_at = p_end,
    all_day = coalesce(p_all_day, false), updated_at = now()
  where id = p_event;

  if p_participants is not null then
    if e.visibility = 'private' and (array_length(p_participants, 1) > 0 or array_length(p_managed, 1) > 0) then
      raise exception 'invalid participants';
    end if;
    perform public.set_event_participants(p_event, e.household_id, p_participants, coalesce(p_managed, '{}'::uuid[]));
  elsif v_changed then
    for u in select user_id from public.event_participants where event_id = p_event loop
      perform public.notify(e.household_id, u, 'event.updated', p_event);
    end loop;
  end if;
end;
$$;

create function public.cancel_event(p_event uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events; u uuid;
begin
  select * into e from public.events where id = p_event for update;
  if not found or not (e.created_by = auth.uid()
       or (e.visibility = 'household' and public.has_permission(e.household_id, 'calendar', 'edit')))
     or not public.has_permission(e.household_id, 'calendar', 'view') then
    raise exception 'forbidden';
  end if;
  update public.events set status = 'cancelled', updated_at = now() where id = p_event and status = 'active';
  for u in select user_id from public.event_participants where event_id = p_event loop
    perform public.notify(e.household_id, u, 'event.cancelled', p_event);
  end loop;
end;
$$;

create function public.respond_event(p_event uuid, p_response text)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  if p_response not in ('accepted', 'declined') then raise exception 'invalid response'; end if;
  select * into e from public.events where id = p_event;
  if not found or not public.has_permission(e.household_id, 'calendar', 'view') then raise exception 'forbidden'; end if;
  update public.event_participants set response = p_response where event_id = p_event and user_id = auth.uid();
  if not found then raise exception 'forbidden'; end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tareas
-- ---------------------------------------------------------------------------
create function public.create_task(
  p_household uuid, p_title text, p_notes text, p_priority text, p_due timestamptz,
  p_assignee uuid, p_recurrence jsonb
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_title text := trim(p_title);
begin
  if auth.uid() is null or not public.has_permission(p_household, 'tasks', 'create') then raise exception 'forbidden'; end if;
  if v_title is null or char_length(v_title) not between 1 and 120 or char_length(coalesce(p_notes, '')) > 2000 then
    raise exception 'invalid text';
  end if;
  if p_priority not in ('low', 'normal', 'high', 'urgent') then raise exception 'invalid priority'; end if;
  if not public.valid_recurrence(p_recurrence) or (p_recurrence is not null and p_due is null) then
    raise exception 'invalid recurrence';
  end if;
  if p_assignee is not null and not public.is_assignable_member(p_household, p_assignee) then
    raise exception 'invalid assignee';
  end if;

  insert into public.tasks (household_id, title, notes, priority, due_at, assignee_id, status, recurrence, created_by)
  values (p_household, v_title, nullif(trim(p_notes), ''), p_priority, p_due, p_assignee,
          case when p_assignee = auth.uid() then 'accepted' else 'pending' end, p_recurrence, auth.uid())
  returning id into v_id;
  perform public.notify(p_household, p_assignee, 'task.assigned', v_id);
  return v_id;
end;
$$;

create function public.update_task(p_task uuid, p_title text, p_notes text, p_priority text, p_due timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks; v_title text := trim(p_title);
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or t.status in ('done', 'cancelled')
     or not (t.created_by = auth.uid() or public.has_permission(t.household_id, 'tasks', 'edit'))
     or not public.has_permission(t.household_id, 'tasks', 'view') then
    raise exception 'forbidden';
  end if;
  if v_title is null or char_length(v_title) not between 1 and 120 or char_length(coalesce(p_notes, '')) > 2000 then
    raise exception 'invalid text';
  end if;
  if p_priority not in ('low', 'normal', 'high', 'urgent') then raise exception 'invalid priority'; end if;
  if t.recurrence is not null and p_due is null then raise exception 'invalid recurrence'; end if;
  update public.tasks set title = v_title, notes = nullif(trim(p_notes), ''), priority = p_priority,
    due_at = p_due, updated_at = now() where id = p_task;
end;
$$;

-- El asignado acepta o rechaza. Un rechazo avisa a quien creó la tarea y la deja pendiente de reasignar.
create function public.respond_task(p_task uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or t.assignee_id is distinct from auth.uid() or t.status <> 'pending'
     or not public.has_permission(t.household_id, 'tasks', 'view') then
    raise exception 'forbidden';
  end if;
  update public.tasks set status = case when p_accept then 'accepted' else 'rejected' end, updated_at = now()
  where id = p_task;
  if not p_accept then perform public.notify(t.household_id, t.created_by, 'task.rejected', p_task); end if;
end;
$$;

create function public.reassign_task(p_task uuid, p_assignee uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or t.status in ('done', 'cancelled')
     or not (t.created_by = auth.uid() or public.has_permission(t.household_id, 'tasks', 'edit'))
     or not public.has_permission(t.household_id, 'tasks', 'view') then
    raise exception 'forbidden';
  end if;
  if p_assignee is not null and not public.is_assignable_member(t.household_id, p_assignee) then
    raise exception 'invalid assignee';
  end if;
  update public.tasks set assignee_id = p_assignee,
    status = case when p_assignee = auth.uid() then 'accepted' else 'pending' end, updated_at = now()
  where id = p_task;
  perform public.notify(t.household_id, p_assignee, 'task.assigned', p_task);
end;
$$;

create function public.set_task_status(p_task uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  t public.tasks;
  v_tz text;
  v_n int;
  v_next timestamptz;
  v_until date;
begin
  if p_status not in ('accepted', 'in_progress', 'done') then raise exception 'invalid status'; end if;
  select * into t from public.tasks where id = p_task for update;
  if not found or t.status in ('done', 'cancelled', 'rejected')
     or not public.has_permission(t.household_id, 'tasks', 'confirm')
     or not (t.assignee_id = auth.uid() or public.has_permission(t.household_id, 'tasks', 'edit')) then
    raise exception 'forbidden';
  end if;

  update public.tasks set status = p_status, updated_at = now(),
    completed_by = case when p_status = 'done' then auth.uid() else null end,
    completed_at = case when p_status = 'done' then now() else null end
  where id = p_task;

  -- Tarea recurrente: al completarla se crea la siguiente ocurrencia.
  if p_status = 'done' and t.recurrence is not null and t.due_at is not null then
    select timezone into v_tz from public.households where id = t.household_id;
    v_n := coalesce((t.recurrence ->> 'interval')::int, 1);
    v_next := t.due_at;
    for i in 1..400 loop
      v_next := ((v_next at time zone v_tz) + case t.recurrence ->> 'freq'
        when 'daily' then make_interval(days => v_n)
        when 'weekly' then make_interval(days => 7 * v_n)
        when 'monthly' then make_interval(months => v_n)
        else make_interval(years => v_n) end) at time zone v_tz;
      exit when v_next > now();
    end loop;
    v_until := nullif(t.recurrence ->> 'until', '')::date;
    if v_until is null or (v_next at time zone v_tz)::date <= v_until then
      insert into public.tasks (household_id, title, notes, priority, due_at, assignee_id, status, recurrence, created_by)
      values (t.household_id, t.title, t.notes, t.priority, v_next, t.assignee_id,
              case when t.assignee_id is null then 'pending' else 'accepted' end, t.recurrence, t.created_by);
    end if;
  end if;
end;
$$;

create function public.cancel_task(p_task uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or t.status in ('done', 'cancelled')
     or not (t.created_by = auth.uid() or public.has_permission(t.household_id, 'tasks', 'edit'))
     or not public.has_permission(t.household_id, 'tasks', 'view') then
    raise exception 'forbidden';
  end if;
  update public.tasks set status = 'cancelled', updated_at = now() where id = p_task;
end;
$$;

-- ---------------------------------------------------------------------------
-- Responsabilidades continuas
-- ---------------------------------------------------------------------------
create function public.create_responsibility(
  p_household uuid, p_title text, p_notes text, p_owner uuid, p_backup uuid, p_frequency text, p_next_review date
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_title text := trim(p_title);
begin
  if auth.uid() is null or not public.has_permission(p_household, 'tasks', 'create') then raise exception 'forbidden'; end if;
  if v_title is null or char_length(v_title) not between 1 and 120 or char_length(coalesce(p_notes, '')) > 2000 then
    raise exception 'invalid text';
  end if;
  if p_frequency not in ('daily', 'weekly', 'monthly', 'yearly', 'ongoing') then raise exception 'invalid frequency'; end if;
  if not public.is_assignable_member(p_household, p_owner)
     or (p_backup is not null and (p_backup = p_owner or not public.is_assignable_member(p_household, p_backup))) then
    raise exception 'invalid assignee';
  end if;

  insert into public.responsibilities (household_id, title, notes, owner_id, backup_id, frequency, next_review, created_by)
  values (p_household, v_title, nullif(trim(p_notes), ''), p_owner, p_backup, p_frequency, p_next_review, auth.uid())
  returning id into v_id;
  perform public.notify(p_household, p_owner, 'responsibility.assigned', v_id);
  perform public.notify(p_household, p_backup, 'responsibility.backup', v_id);
  return v_id;
end;
$$;

create function public.update_responsibility(
  p_id uuid, p_owner uuid, p_backup uuid, p_next_review date, p_archived boolean
) returns void language plpgsql security definer set search_path = public as $$
declare r public.responsibilities;
begin
  select * into r from public.responsibilities where id = p_id for update;
  if not found or not public.has_permission(r.household_id, 'tasks', 'edit')
     or not public.has_permission(r.household_id, 'tasks', 'view') then
    raise exception 'forbidden';
  end if;
  if not public.is_assignable_member(r.household_id, p_owner)
     or (p_backup is not null and (p_backup = p_owner or not public.is_assignable_member(r.household_id, p_backup))) then
    raise exception 'invalid assignee';
  end if;
  update public.responsibilities set owner_id = p_owner, backup_id = p_backup, next_review = p_next_review,
    status = case when p_archived then 'archived' else 'active' end where id = p_id;
  if p_owner <> r.owner_id then perform public.notify(r.household_id, p_owner, 'responsibility.assigned', p_id); end if;
  if p_backup is distinct from r.backup_id then perform public.notify(r.household_id, p_backup, 'responsibility.backup', p_id); end if;
end;
$$;

create function public.mark_notifications_read(p_household uuid)
returns void language sql security definer set search_path = public as $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and household_id = p_household and read_at is null;
$$;

-- ---------------------------------------------------------------------------
-- Permisos de ejecución
-- ---------------------------------------------------------------------------
revoke all on function public.is_active_member(uuid, uuid), public.is_assignable_member(uuid, uuid),
  public.notify(uuid, uuid, text, uuid, jsonb), public.valid_recurrence(jsonb),
  public.check_event_fields(text, text, text, timestamptz, timestamptz, text, jsonb),
  public.set_event_participants(uuid, uuid, uuid[], uuid[])
from public, anon, authenticated;

revoke all on function
  public.create_event(uuid, text, text, text, timestamptz, timestamptz, boolean, text, jsonb, uuid[], uuid[]),
  public.update_event(uuid, text, text, text, timestamptz, timestamptz, boolean, uuid[], uuid[]),
  public.cancel_event(uuid), public.respond_event(uuid, text),
  public.create_task(uuid, text, text, text, timestamptz, uuid, jsonb),
  public.update_task(uuid, text, text, text, timestamptz),
  public.respond_task(uuid, boolean), public.reassign_task(uuid, uuid),
  public.set_task_status(uuid, text), public.cancel_task(uuid),
  public.create_responsibility(uuid, text, text, uuid, uuid, text, date),
  public.update_responsibility(uuid, uuid, uuid, date, boolean),
  public.mark_notifications_read(uuid)
from public, anon;
grant execute on function
  public.create_event(uuid, text, text, text, timestamptz, timestamptz, boolean, text, jsonb, uuid[], uuid[]),
  public.update_event(uuid, text, text, text, timestamptz, timestamptz, boolean, uuid[], uuid[]),
  public.cancel_event(uuid), public.respond_event(uuid, text),
  public.create_task(uuid, text, text, text, timestamptz, uuid, jsonb),
  public.update_task(uuid, text, text, text, timestamptz),
  public.respond_task(uuid, boolean), public.reassign_task(uuid, uuid),
  public.set_task_status(uuid, text), public.cancel_task(uuid),
  public.create_responsibility(uuid, text, text, uuid, uuid, text, date),
  public.update_responsibility(uuid, uuid, uuid, date, boolean),
  public.mark_notifications_read(uuid)
to authenticated;

-- ---------------------------------------------------------------------------
-- RLS (solo lectura para el cliente)
-- ---------------------------------------------------------------------------
alter table public.events enable row level security;
alter table public.event_participants enable row level security;
alter table public.event_managed_participants enable row level security;
alter table public.tasks enable row level security;
alter table public.responsibilities enable row level security;
alter table public.notifications enable row level security;

create policy events_select on public.events for select
  using (public.has_permission(household_id, 'calendar', 'view')
         and (visibility = 'household' or created_by = auth.uid()));
create policy event_participants_select on public.event_participants for select
  using (exists (select 1 from public.events e where e.id = event_id));
create policy event_managed_select on public.event_managed_participants for select
  using (exists (select 1 from public.events e where e.id = event_id));
create policy tasks_select on public.tasks for select using (public.has_permission(household_id, 'tasks', 'view'));
create policy responsibilities_select on public.responsibilities for select
  using (public.has_permission(household_id, 'tasks', 'view'));
create policy notifications_select on public.notifications for select
  using (user_id = auth.uid() and public.is_household_member(household_id));
