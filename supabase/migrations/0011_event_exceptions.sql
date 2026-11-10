-- Cancelar una sola ocurrencia de un evento recurrente (el resto de la serie sigue).
create table public.event_exceptions (
  event_id uuid not null references public.events (id) on delete cascade,
  occurrence_index int not null check (occurrence_index between 0 and 19999),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (event_id, occurrence_index)
);
alter table public.event_exceptions enable row level security;
create policy event_exceptions_select on public.event_exceptions for select
  using (exists (select 1 from public.events e where e.id = event_id));

create function public.cancel_occurrence(p_event uuid, p_index int)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event for update;
  if not found or e.status <> 'active' or not (e.created_by = auth.uid()
       or (e.visibility = 'household' and public.has_permission(e.household_id, 'calendar', 'edit')))
     or not public.has_permission(e.household_id, 'calendar', 'view') then
    raise exception 'forbidden';
  end if;
  if e.recurrence is null then raise exception 'invalid'; end if;
  if p_index is null or p_index < 0 or p_index > 19999
     or (e.recurrence ? 'count' and p_index >= (e.recurrence->>'count')::int) then
    raise exception 'invalid';
  end if;
  insert into public.event_exceptions (event_id, occurrence_index, created_by)
    values (p_event, p_index, auth.uid()) on conflict do nothing;
  perform public.log_audit(e.household_id, 'event.occurrence_cancelled', 'event', p_event,
    jsonb_build_object('index', p_index));
end;
$$;

-- Si cambian la fecha o la repetición, los índices dejan de significar lo mismo: se limpian.
create function public.clear_event_exceptions() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.start_at is distinct from old.start_at or new.end_at is distinct from old.end_at
     or new.recurrence is distinct from old.recurrence then
    delete from public.event_exceptions where event_id = new.id;
  end if;
  return new;
end;
$$;
create trigger events_clear_exceptions after update on public.events
  for each row execute function public.clear_event_exceptions();

revoke all on function public.cancel_occurrence(uuid, int), public.clear_event_exceptions() from public, anon;
grant execute on function public.cancel_occurrence(uuid, int) to authenticated;
