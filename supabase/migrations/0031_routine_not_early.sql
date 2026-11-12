-- Una rutina no se puede marcar como hecha antes de que llegue su día (evita dobles clics que la adelantan).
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

  if p_status = 'done' and t.routine and t.due_at is not null then
    select timezone into v_tz from public.households where id = t.household_id;
    if (t.due_at at time zone v_tz)::date > (now() at time zone v_tz)::date then raise exception 'not due yet'; end if;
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

-- Reparación puntual: si una rutina se marcó por error con fecha futura, se anula esa realización
-- y la siguiente vuelve a la fecha adelantada por error.
with d as (
  select id, series_id, due_at from public.tasks
  where routine and status = 'done' and completed_at > now() - interval '2 days' and due_at > now()
), p as (
  select distinct on (coalesce(t.series_id, t.id)) t.id, d.id as did, d.due_at as ddue
  from public.tasks t join d on coalesce(t.series_id, t.id) = coalesce(d.series_id, d.id) and t.id <> d.id
  where t.routine and t.status in ('pending','accepted','in_progress')
  order by coalesce(t.series_id, t.id), t.created_at desc
), u as (
  update public.tasks set due_at = p.ddue, updated_at = now() from p where tasks.id = p.id returning p.did
)
update public.tasks set status = 'cancelled', completed_at = null, completed_by = null, updated_at = now()
where id in (select did from u);
