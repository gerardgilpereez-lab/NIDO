-- Rutinas: se pueden marcar antes de su día (dentro de una ventana según la frecuencia) y se puede deshacer la última vez.
create function public.routine_early_days(p_rec jsonb, p_days smallint[]) returns int
language sql immutable set search_path = public as $$
  select case
    when cardinality(coalesce(p_days, '{}')) > 0 then 1
    else (case p_rec ->> 'freq'
            when 'daily' then 0
            when 'weekly' then 6 * coalesce((p_rec ->> 'interval')::int, 1)
            when 'monthly' then 15
            when 'yearly' then 60
            else 0 end)
  end;
$$;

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

  -- Se puede marcar antes de tiempo (p. ej. el sábado en vez del domingo) dentro de la ventana de su periodo;
  -- tras hacerlo la siguiente queda fuera de ventana, así que un doble clic no la adelanta.
  if p_status = 'done' and t.routine and t.due_at is not null then
    select timezone into v_tz from public.households where id = t.household_id;
    if (t.due_at at time zone v_tz)::date > (now() at time zone v_tz)::date + public.routine_early_days(t.recurrence, t.weekdays)
       or exists (select 1 from public.tasks k
                  where coalesce(k.series_id, k.id) = coalesce(t.series_id, t.id) and k.id <> t.id
                    and k.status = 'done' and k.completed_at > now() - interval '10 minutes') then
      raise exception 'not due yet';
    end if;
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

-- Quién la hizo cada vez (ahora incluye también la primera, que no tiene series_id).
create or replace function public.routine_history(p_task uuid) returns table (completed_at timestamptz, completed_by uuid)
language sql stable security definer set search_path = public as $$
  select k.completed_at, k.completed_by from public.tasks k
  where coalesce(k.series_id, k.id) = (select coalesce(series_id, id) from public.tasks where id = p_task)
    and k.status = 'done' and public.has_permission(k.household_id, 'tasks', 'view')
  order by k.completed_at desc limit 5;
$$;

-- Deshacer la última vez (hasta 7 días): reabre esa realización y anula la siguiente.
create function public.undo_routine_done(p_task uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tasks; k public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not t.routine or t.status not in ('pending', 'accepted', 'in_progress') then raise exception 'forbidden'; end if;
  select * into k from public.tasks
   where coalesce(series_id, id) = coalesce(t.series_id, t.id) and id <> t.id and status = 'done'
     and completed_at > now() - interval '7 days'
   order by completed_at desc limit 1 for update;
  if not found
     or not public.has_permission(t.household_id, 'tasks', 'confirm')
     or not (k.completed_by = auth.uid() or t.assignee_id = auth.uid() or coalesce(t.backup_id = auth.uid(), false)
             or public.has_permission(t.household_id, 'tasks', 'edit')) then
    raise exception 'forbidden';
  end if;
  update public.tasks set status = 'cancelled', updated_at = now() where id = t.id;
  update public.tasks set status = case when k.assignee_id is null then 'pending' else 'accepted' end,
    completed_by = null, completed_at = null, updated_at = now() where id = k.id;
  perform public.log_audit(t.household_id, 'routine.undone', 'task', k.id);
end;
$$;
revoke all on function public.routine_early_days(jsonb, smallint[]), public.undo_routine_done(uuid) from public, anon;
grant execute on function public.undo_routine_done(uuid) to authenticated;
