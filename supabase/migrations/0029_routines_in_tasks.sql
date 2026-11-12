-- Las responsabilidades pasan a ser tareas recurrentes («rutinas»): con suplente, días de la semana,
-- revisión y serie (para ver quién la hizo cada vez). La tabla `responsibilities` se conserva, sin uso.
alter table public.tasks
  add column backup_id uuid references public.profiles (id) on delete set null,
  add column weekdays smallint[] not null default '{}',
  add column routine boolean not null default false,
  add column review_on date,
  add column series_id uuid;
create index tasks_series_idx on public.tasks (series_id, completed_at desc);

-- Próximo vencimiento: el primer día listado (1 = lunes ... 7 = domingo) posterior a p_after, a las 20:00 hora del hogar.
create function public.next_routine_due(p_tz text, p_days smallint[], p_after date) returns timestamptz
language plpgsql immutable set search_path = public as $$
declare d date := p_after + 1;
begin
  for i in 1..8 loop
    if extract(isodow from d)::int = any (p_days) then return (d + time '20:00') at time zone p_tz; end if;
    d := d + 1;
  end loop;
  return null;
end;
$$;

create function public.clean_days(p_days int[]) returns smallint[]
language plpgsql immutable as $$
declare d smallint[];
begin
  select coalesce(array_agg(distinct x::smallint order by x::smallint), '{}') into d from unnest(coalesce(p_days, '{}')) x;
  if exists (select 1 from unnest(d) x where x not between 1 and 7) then raise exception 'invalid weekdays'; end if;
  return d;
end;
$$;

create function public.first_routine_due(p_tz text, p_days smallint[]) returns timestamptz
language plpgsql stable set search_path = public as $$
declare local_now timestamp := now() at time zone p_tz; after date;
begin
  -- Si ya pasaron las 20:00, hoy ya no cuenta.
  after := case when local_now::time >= time '20:00' then local_now::date else local_now::date - 1 end;
  if cardinality(p_days) > 0 then return public.next_routine_due(p_tz, p_days, after); end if;
  return ((after + 1) + time '20:00') at time zone p_tz;
end;
$$;

create function public.create_routine(
  p_household uuid, p_title text, p_notes text, p_owner uuid, p_backup uuid,
  p_days int[], p_frequency text, p_review date
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_title text := trim(p_title); v_tz text; d smallint[] := public.clean_days(p_days); v_rec jsonb; v_due timestamptz;
begin
  if auth.uid() is null or not public.has_permission(p_household, 'tasks', 'create') then raise exception 'forbidden'; end if;
  if v_title is null or char_length(v_title) not between 1 and 120 or char_length(coalesce(p_notes, '')) > 2000 then raise exception 'invalid text'; end if;
  if p_frequency not in ('daily', 'weekly', 'monthly', 'yearly', 'ongoing') then raise exception 'invalid frequency'; end if;
  if not public.is_assignable_member(p_household, p_owner)
     or (p_backup is not null and (p_backup = p_owner or not public.is_assignable_member(p_household, p_backup))) then
    raise exception 'invalid assignee';
  end if;
  select timezone into v_tz from public.households where id = p_household;
  v_rec := case when cardinality(d) > 0 then '{"freq":"weekly"}'::jsonb
                when p_frequency = 'ongoing' then null
                else jsonb_build_object('freq', p_frequency) end;
  v_due := case when v_rec is null then null else public.first_routine_due(v_tz, d) end;

  insert into public.tasks (household_id, title, notes, due_at, assignee_id, backup_id, status, recurrence, weekdays, routine, review_on, created_by)
  values (p_household, v_title, nullif(trim(p_notes), ''), v_due, p_owner, p_backup, 'accepted', v_rec, d, true, p_review, auth.uid())
  returning id into v_id;
  update public.tasks set series_id = v_id where id = v_id;
  if p_owner <> auth.uid() then perform public.notify(p_household, p_owner, 'task.assigned', v_id); end if;
  perform public.notify(p_household, p_backup, 'responsibility.backup', v_id);
  return v_id;
end;
$$;

create function public.update_routine(
  p_task uuid, p_owner uuid, p_backup uuid, p_days int[], p_review date, p_archive boolean
) returns void language plpgsql security definer set search_path = public as $$
declare t public.tasks; d smallint[] := public.clean_days(p_days); v_tz text; v_rec jsonb; v_due timestamptz;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not t.routine or t.status in ('done', 'cancelled')
     or not public.has_permission(t.household_id, 'tasks', 'edit') or not public.has_permission(t.household_id, 'tasks', 'view') then
    raise exception 'forbidden';
  end if;
  if not public.is_assignable_member(t.household_id, p_owner)
     or (p_backup is not null and (p_backup = p_owner or not public.is_assignable_member(t.household_id, p_backup))) then
    raise exception 'invalid assignee';
  end if;
  if p_archive then
    update public.tasks set status = 'cancelled', updated_at = now() where id = p_task;
    return;
  end if;
  select timezone into v_tz from public.households where id = t.household_id;
  v_rec := t.recurrence; v_due := t.due_at;
  if d is distinct from t.weekdays then
    if cardinality(d) > 0 then
      v_rec := '{"freq":"weekly"}'::jsonb;
      v_due := public.first_routine_due(v_tz, d);
    else
      v_rec := case when t.recurrence is null then null else t.recurrence end;
    end if;
  end if;
  update public.tasks set assignee_id = p_owner, backup_id = p_backup, weekdays = d, recurrence = v_rec, due_at = v_due,
    review_on = p_review, updated_at = now(),
    status = case when p_owner is distinct from t.assignee_id and p_owner <> auth.uid() then 'pending' else status end
  where id = p_task;
  if p_owner is distinct from t.assignee_id and p_owner <> auth.uid() then perform public.notify(t.household_id, p_owner, 'task.assigned', p_task); end if;
  if p_backup is distinct from t.backup_id then perform public.notify(t.household_id, p_backup, 'responsibility.backup', p_task); end if;
end;
$$;

-- Al completar una tarea recurrente se crea la siguiente; ahora respeta días de la semana y conserva suplente y serie.
create or replace function public.set_task_status(p_task uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  t public.tasks; v_tz text; v_n int; v_next timestamptz; v_until date;
begin
  if p_status not in ('accepted', 'in_progress', 'done') then raise exception 'invalid status'; end if;
  select * into t from public.tasks where id = p_task for update;
  if not found or t.status in ('done', 'cancelled', 'rejected')
     or not public.has_permission(t.household_id, 'tasks', 'confirm')
     or not (t.assignee_id = auth.uid() or coalesce(t.backup_id = auth.uid(), false) or public.has_permission(t.household_id, 'tasks', 'edit')) then
    raise exception 'forbidden';
  end if;

  update public.tasks set status = p_status, updated_at = now(),
    completed_by = case when p_status = 'done' then auth.uid() else null end,
    completed_at = case when p_status = 'done' then now() else null end
  where id = p_task;

  if p_status = 'done' and t.recurrence is not null and t.due_at is not null then
    select timezone into v_tz from public.households where id = t.household_id;
    if cardinality(t.weekdays) > 0 then
      v_next := public.next_routine_due(v_tz, t.weekdays,
        greatest((t.due_at at time zone v_tz)::date, (now() at time zone v_tz)::date));
    else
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
    end if;
    v_until := nullif(t.recurrence ->> 'until', '')::date;
    if v_next is not null and (v_until is null or (v_next at time zone v_tz)::date <= v_until) then
      insert into public.tasks (household_id, title, notes, priority, due_at, assignee_id, backup_id, status, recurrence,
                                weekdays, routine, review_on, series_id, created_by)
      values (t.household_id, t.title, t.notes, t.priority, v_next, t.assignee_id, t.backup_id,
              case when t.assignee_id is null then 'pending' else 'accepted' end, t.recurrence,
              t.weekdays, t.routine, t.review_on, coalesce(t.series_id, t.id), t.created_by);
    end if;
  end if;
end;
$$;

-- Aviso «hoy te toca» a las 8:00 para las rutinas que vencen hoy.
create function public.remind_routines() returns int
language plpgsql security definer set search_path = public as $$
declare r record; local_now timestamp; total int := 0;
begin
  for r in
    select k.id, k.household_id, k.title, k.assignee_id, k.due_at, h.timezone
    from public.tasks k join public.households h on h.id = k.household_id
    where k.routine and k.status in ('pending', 'accepted', 'in_progress') and k.assignee_id is not null and k.due_at is not null
  loop
    local_now := now() at time zone r.timezone;
    if (r.due_at at time zone r.timezone)::date = local_now::date and local_now::time >= time '08:00' then
      perform public.remind('responsibility.today', r.id, r.assignee_id, local_now::date::text, r.household_id, r.title);
      total := total + 1;
    end if;
  end loop;
  return total;
end;
$$;

-- Quién la hizo cada vez (últimas veces de una serie).
create function public.routine_history(p_task uuid) returns table (completed_at timestamptz, completed_by uuid)
language sql stable security definer set search_path = public as $$
  select k.completed_at, k.completed_by from public.tasks k
  where k.series_id = (select coalesce(series_id, id) from public.tasks where id = p_task)
    and k.status = 'done' and public.has_permission(k.household_id, 'tasks', 'view')
  order by k.completed_at desc limit 5;
$$;

revoke all on function public.next_routine_due(text, smallint[], date), public.clean_days(int[]), public.first_routine_due(text, smallint[]),
  public.create_routine(uuid, text, text, uuid, uuid, int[], text, date), public.update_routine(uuid, uuid, uuid, int[], date, boolean),
  public.remind_routines(), public.routine_history(uuid) from public, anon;
grant execute on function public.create_routine(uuid, text, text, uuid, uuid, int[], text, date),
  public.update_routine(uuid, uuid, uuid, int[], date, boolean), public.routine_history(uuid) to authenticated;
revoke execute on function public.remind_routines() from authenticated;

-- Migración de las responsabilidades activas a rutinas.
do $$
declare r record; v_tz text; v_rec jsonb; v_id uuid;
begin
  for r in select * from public.responsibilities where status = 'active' loop
    select timezone into v_tz from public.households where id = r.household_id;
    v_rec := case when cardinality(r.weekdays) > 0 then '{"freq":"weekly"}'::jsonb
                  when r.frequency = 'ongoing' then null
                  else jsonb_build_object('freq', r.frequency) end;
    insert into public.tasks (household_id, title, notes, due_at, assignee_id, backup_id, status, recurrence, weekdays, routine, review_on, created_by)
    values (r.household_id, r.title, r.notes,
            case when v_rec is null then null else public.first_routine_due(v_tz, r.weekdays) end,
            r.owner_id, r.backup_id, 'accepted', v_rec, r.weekdays, true, r.next_review, r.created_by)
    returning id into v_id;
    update public.tasks set series_id = v_id where id = v_id;
    update public.responsibilities set status = 'archived' where id = r.id;
  end loop;
end $$;

do $$
begin
  perform cron.unschedule('nido-responsibilities');
exception when others then null;
end $$;
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('nido-routines', '*/15 * * * *', 'select public.remind_routines()');
exception when others then
  raise notice 'pg_cron no disponible (entorno de pruebas)';
end $$;
