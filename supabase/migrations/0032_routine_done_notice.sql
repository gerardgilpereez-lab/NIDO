-- Avisar al responsable cuando otra persona marca su rutina como hecha, e historial más largo para las rachas.
create function public.routine_done_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.routine and new.status = 'done' and old.status is distinct from 'done'
     and new.assignee_id is not null and new.completed_by is distinct from new.assignee_id then
    perform public.notify(new.household_id, new.assignee_id, 'routine.done', new.id);
  end if;
  return new;
end;
$$;
create trigger tasks_routine_done_notice after update of status on public.tasks
  for each row execute function public.routine_done_notice();

create or replace function public.push_group(p_type text) returns text
language sql immutable as $$
  select case
    when p_type = 'health.dose_due' then 'health'
    when p_type = 'event.soon' then 'reminders'
    when p_type in ('task.assigned', 'task.due_soon', 'task.overdue', 'responsibility.today', 'routine.done') then 'tasks'
    when p_type in ('event.invited', 'event.created', 'event.cancelled') then 'invites'
    else 'other'
  end;
$$;

create or replace function public.routine_history(p_task uuid) returns table (completed_at timestamptz, completed_by uuid)
language sql stable security definer set search_path = public as $$
  select k.completed_at, k.completed_by from public.tasks k
  where coalesce(k.series_id, k.id) = (select coalesce(series_id, id) from public.tasks where id = p_task)
    and k.status = 'done' and public.has_permission(k.household_id, 'tasks', 'view')
  order by k.completed_at desc limit 60;
$$;
