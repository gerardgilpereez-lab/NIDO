-- Hogares enlazados (propuesto, NO aplicado a producción).
-- Dos hogares se enlazan por acuerdo de un propietario/administrador de cada uno.
-- Por defecto no se comparte nada; solo eventos marcados como compartidos (visibilidad 'household').
-- Salud, gastos, documentos, auditoría y miembros nunca se comparten.

create table public.household_links (
  id uuid primary key default gen_random_uuid(),
  household_a uuid not null references public.households (id) on delete cascade,
  household_b uuid not null references public.households (id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'paused', 'ended')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  check (household_a <> household_b)
);
create unique index household_links_pair_idx on public.household_links
  (least(household_a, household_b), greatest(household_a, household_b)) where status <> 'ended';

create table public.household_link_codes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  code_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.events add column shared boolean not null default false;

alter table public.household_links enable row level security;
alter table public.household_link_codes enable row level security;

create policy household_links_select on public.household_links for select
  using (public.has_permission(household_a, 'members', 'admin') or public.has_permission(household_b, 'members', 'admin'));

-- Los códigos nunca se leen desde el cliente.

create function public.create_link_code(p_household uuid, p_valid_hours int default 48)
returns text language plpgsql security definer set search_path = public as $$
declare v_raw text;
begin
  if auth.uid() is null or not public.has_permission(p_household, 'members', 'admin') then raise exception 'forbidden'; end if;
  if p_valid_hours is null or p_valid_hours not between 1 and 168 then raise exception 'invalid validity'; end if;
  v_raw := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.household_link_codes (household_id, code_hash, expires_at, created_by)
  values (p_household, encode(sha256(convert_to(v_raw, 'UTF8')), 'hex'), now() + make_interval(hours => p_valid_hours), auth.uid());
  perform public.log_audit(p_household, 'link.code_created', 'household_link', null);
  return substr(v_raw, 1, 4) || '-' || substr(v_raw, 5, 4) || '-' || substr(v_raw, 9, 4);
end;
$$;

create function public.accept_link_code(p_household uuid, p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare c public.household_link_codes; v_id uuid; v_norm text := upper(replace(coalesce(p_code, ''), '-', ''));
begin
  if auth.uid() is null or not public.has_permission(p_household, 'members', 'admin') then raise exception 'forbidden'; end if;
  select * into c from public.household_link_codes
    where code_hash = encode(sha256(convert_to(v_norm, 'UTF8')), 'hex') for update;
  if not found or c.used_at is not null or c.expires_at <= now() then raise exception 'invalid code'; end if;
  if c.household_id = p_household then raise exception 'invalid code'; end if;
  if exists (select 1 from public.household_links l where l.status <> 'ended'
             and least(l.household_a, l.household_b) = least(c.household_id, p_household)
             and greatest(l.household_a, l.household_b) = greatest(c.household_id, p_household)) then
    raise exception 'already linked';
  end if;
  update public.household_link_codes set used_at = now() where id = c.id;
  insert into public.household_links (household_a, household_b, created_by)
  values (c.household_id, p_household, auth.uid()) returning id into v_id;
  perform public.log_audit(c.household_id, 'link.created', 'household_link', v_id);
  perform public.log_audit(p_household, 'link.created', 'household_link', v_id);
  return v_id;
end;
$$;

-- Cualquiera de los dos lados puede pausar, reanudar o romper al instante.
create function public.set_link_status(p_link uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare l public.household_links;
begin
  if p_status not in ('active', 'paused', 'ended') then raise exception 'invalid status'; end if;
  select * into l from public.household_links where id = p_link for update;
  if not found or l.status = 'ended'
     or not (public.has_permission(l.household_a, 'members', 'admin') or public.has_permission(l.household_b, 'members', 'admin')) then
    raise exception 'forbidden';
  end if;
  update public.household_links set status = p_status,
    ended_at = case when p_status = 'ended' then now() else null end where id = p_link;
  perform public.log_audit(l.household_a, 'link.' || p_status, 'household_link', p_link);
  perform public.log_audit(l.household_b, 'link.' || p_status, 'household_link', p_link);
end;
$$;

create function public.set_event_shared(p_event uuid, p_shared boolean)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event for update;
  if not found or e.status <> 'active' or e.visibility <> 'household'
     or not (e.created_by = auth.uid() or public.has_permission(e.household_id, 'calendar', 'edit'))
     or not public.has_permission(e.household_id, 'calendar', 'view') then
    raise exception 'forbidden';
  end if;
  update public.events set shared = coalesce(p_shared, false) where id = p_event;
  perform public.log_audit(e.household_id, case when p_shared then 'event.shared' else 'event.unshared' end, 'event', p_event);
end;
$$;

-- Los miembros de un hogar con enlace activo ven solo los eventos marcados como compartidos.
create function public.can_see_shared_event(p_household uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.household_links l
    where l.status = 'active'
      and ((l.household_a = p_household and public.has_permission(l.household_b, 'calendar', 'view'))
        or (l.household_b = p_household and public.has_permission(l.household_a, 'calendar', 'view')))
  );
$$;

create policy events_select_linked on public.events for select
  using (shared and visibility = 'household' and status = 'active' and public.can_see_shared_event(household_id));

revoke all on function public.create_link_code(uuid, int), public.accept_link_code(uuid, text),
  public.set_link_status(uuid, text), public.set_event_shared(uuid, boolean), public.can_see_shared_event(uuid)
  from public, anon;
grant execute on function public.create_link_code(uuid, int), public.accept_link_code(uuid, text),
  public.set_link_status(uuid, text), public.set_event_shared(uuid, boolean) to authenticated;
grant execute on function public.can_see_shared_event(uuid) to authenticated;
