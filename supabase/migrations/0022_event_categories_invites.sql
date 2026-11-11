-- Categorías (colores) de eventos e invitaciones entre hogares enlazados con respuesta por hogar.
alter table public.events add column category text not null default 'other'
  check (category in ('medical', 'school', 'family', 'work', 'party', 'sport', 'other'));

create function public.set_event_category(p_event uuid, p_category text)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event for update;
  if not found or e.status <> 'active'
     or not (e.created_by = auth.uid() or public.has_permission(e.household_id, 'calendar', 'edit'))
     or not public.has_permission(e.household_id, 'calendar', 'view') then
    raise exception 'forbidden';
  end if;
  if p_category not in ('medical', 'school', 'family', 'work', 'party', 'sport', 'other') then raise exception 'invalid category'; end if;
  update public.events set category = p_category where id = p_event;
end;
$$;

create table public.event_rsvps (
  event_id uuid not null references public.events (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  response text not null check (response in ('accepted', 'declined')),
  guests smallint not null default 1 check (guests between 0 and 20),
  responded_by uuid references public.profiles (id) on delete set null,
  responded_at timestamptz not null default now(),
  primary key (event_id, household_id)
);
alter table public.event_rsvps enable row level security;  -- sin políticas: solo se lee y escribe por funciones

-- ¿Hay un enlace activo entre estos dos hogares?
create function public.households_linked(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.household_links l where l.status = 'active'
    and ((l.household_a = a and l.household_b = b) or (l.household_a = b and l.household_b = a)));
$$;

-- Eventos compartidos con este hogar por hogares enlazados, con su respuesta actual.
create function public.linked_events(p_household uuid)
returns table (id uuid, title text, location text, start_at timestamptz, all_day boolean, category text,
               host_name text, my_response text, my_guests smallint)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_permission(p_household, 'calendar', 'view') then raise exception 'forbidden'; end if;
  return query
    select e.id, e.title, e.location, e.start_at, e.all_day, e.category, h.name, r.response, r.guests
    from public.events e
    join public.households h on h.id = e.household_id
    left join public.event_rsvps r on r.event_id = e.id and r.household_id = p_household
    where e.shared and e.visibility = 'household' and e.status = 'active' and e.household_id <> p_household
      and e.start_at >= now() - interval '1 day'
      and public.households_linked(e.household_id, p_household)
    order by e.start_at limit 30;
end;
$$;

create function public.respond_linked_event(p_event uuid, p_household uuid, p_response text, p_guests int)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events; hn text;
begin
  if auth.uid() is null or not public.has_permission(p_household, 'calendar', 'create') then raise exception 'forbidden'; end if;
  if p_response not in ('accepted', 'declined') or coalesce(p_guests, 1) not between 0 and 20 then raise exception 'invalid response'; end if;
  select * into e from public.events where id = p_event;
  if not found or not e.shared or e.visibility <> 'household' or e.status <> 'active'
     or e.household_id = p_household or not public.households_linked(e.household_id, p_household) then
    raise exception 'forbidden';
  end if;
  insert into public.event_rsvps (event_id, household_id, response, guests, responded_by)
  values (p_event, p_household, p_response, case when p_response = 'accepted' then coalesce(p_guests, 1) else 0 end, auth.uid())
  on conflict (event_id, household_id) do update
    set response = excluded.response, guests = excluded.guests, responded_by = excluded.responded_by, responded_at = now();
  select name into hn from public.households where id = p_household;
  perform public.notify(e.household_id, e.created_by, 'event.rsvp', p_event, jsonb_build_object('title', e.title, 'who', hn, 'response', p_response));
  perform public.log_audit(p_household, 'event.rsvp', 'event', p_event);
end;
$$;

-- Respuestas de los hogares enlazados a un evento de este hogar.
create function public.event_responses(p_event uuid)
returns table (household_name text, response text, guests smallint)
language plpgsql stable security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event;
  if not found or auth.uid() is null or not public.has_permission(e.household_id, 'calendar', 'view') then raise exception 'forbidden'; end if;
  return query select h.name, r.response, r.guests from public.event_rsvps r
    join public.households h on h.id = r.household_id where r.event_id = p_event order by h.name;
end;
$$;

-- Avisa a los adultos de los hogares enlazados de que hay un evento al que están invitados (una vez por persona).
create function public.invite_linked_event(p_event uuid)
returns int language plpgsql security definer set search_path = public as $$
declare e public.events; r record; n int := 0;
begin
  select * into e from public.events where id = p_event;
  if not found or e.status <> 'active' or not e.shared or e.visibility <> 'household'
     or not (e.created_by = auth.uid() or public.has_permission(e.household_id, 'calendar', 'edit'))
     or not public.has_permission(e.household_id, 'calendar', 'view') then
    raise exception 'forbidden';
  end if;
  for r in
    select m.user_id, m.household_id from public.household_links l
    join public.household_members m
      on m.household_id = case when l.household_a = e.household_id then l.household_b else l.household_a end
    where l.status = 'active' and (l.household_a = e.household_id or l.household_b = e.household_id)
      and m.status = 'active' and m.role in ('owner', 'administrator', 'adult')
      and not exists (select 1 from public.notifications x where x.user_id = m.user_id and x.type = 'event.invited' and x.ref_id = p_event)
  loop
    insert into public.notifications (user_id, household_id, type, ref_id, payload)
    values (r.user_id, r.household_id, 'event.invited', p_event, jsonb_build_object('title', e.title));
    n := n + 1;
  end loop;
  perform public.log_audit(e.household_id, 'event.invited', 'event', p_event);
  return n;
end;
$$;

revoke all on function public.set_event_category(uuid, text), public.households_linked(uuid, uuid), public.linked_events(uuid),
  public.respond_linked_event(uuid, uuid, text, int), public.event_responses(uuid), public.invite_linked_event(uuid) from public, anon;
grant execute on function public.set_event_category(uuid, text), public.linked_events(uuid),
  public.respond_linked_event(uuid, uuid, text, int), public.event_responses(uuid), public.invite_linked_event(uuid) to authenticated;
revoke execute on function public.households_linked(uuid, uuid) from authenticated;
