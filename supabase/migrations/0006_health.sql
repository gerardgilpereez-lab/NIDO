-- Fase 5: salud y cuidadores. Modelo de acceso POR PERSONA (no por módulo):
--   nivel 3 (gestionar): owner/administrator sobre cualquiera; cada adulto/adolescente sobre sí mismo.
--   nivel 1 (ver) / 2 (registrar tomas) / 3 (gestionar): solo si un owner/administrator lo concede (health_grants).
-- Sin concesión, nadie más ve nada (ni otros adultos, ni lectores, ni cuidadores).
create table public.health_grants (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  grantee_id uuid not null references public.profiles (id) on delete cascade,
  subject_user_id uuid references public.profiles (id) on delete cascade,
  subject_managed_id uuid references public.managed_profiles (id) on delete cascade,
  level text not null check (level in ('view', 'log', 'manage')),
  granted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((subject_user_id is null) <> (subject_managed_id is null))
);
create unique index health_grants_uq on public.health_grants
  (household_id, grantee_id, coalesce(subject_user_id, subject_managed_id));

create table public.health_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  subject_user_id uuid references public.profiles (id) on delete cascade,
  subject_managed_id uuid references public.managed_profiles (id) on delete cascade,
  kind text not null check (kind in ('medication', 'allergy', 'condition', 'note')),
  title text not null check (char_length(title) between 1 and 120),
  detail text check (char_length(detail) <= 1000),
  dose text check (char_length(dose) <= 80),
  times text[] not null default '{}',
  start_date date,
  end_date date,
  status text not null default 'active' check (status in ('active', 'stopped')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((subject_user_id is null) <> (subject_managed_id is null)),
  check (kind = 'medication' or (cardinality(times) = 0 and dose is null)),
  check (cardinality(times) <= 8),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index health_items_subject_idx on public.health_items (household_id, subject_user_id, subject_managed_id);

create table public.medication_logs (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.health_items (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  dose_date date not null,
  slot text not null check (slot ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or slot = 'prn'),
  status text not null check (status in ('given', 'skipped')),
  logged_by uuid references public.profiles (id) on delete set null,
  logged_at timestamptz not null default now(),
  note text check (char_length(note) <= 300)
);
create unique index medication_logs_uq on public.medication_logs (item_id, dose_date, slot)
  where slot <> 'prn';
create index medication_logs_item_idx on public.medication_logs (item_id, dose_date desc);

-- Nivel efectivo (0..3) del usuario actual sobre una persona.
create function public.health_level(hid uuid, su uuid, sm uuid)
returns int language plpgsql stable security definer set search_path = public as $$
declare r public.household_role; g text;
begin
  r := public.current_member_role(hid);
  if r is null then return 0; end if;
  if su is not null and not exists (
       select 1 from public.household_members m where m.household_id = hid and m.user_id = su and m.status = 'active')
  then return 0; end if;
  if sm is not null and not exists (
       select 1 from public.managed_profiles p where p.id = sm and p.household_id = hid and p.archived_at is null)
  then return 0; end if;
  if r in ('owner', 'administrator') then return 3; end if;
  if su is not null and su = auth.uid() and r in ('adult', 'teen') then return 3; end if;
  select level into g from public.health_grants
   where household_id = hid and grantee_id = auth.uid()
     and subject_user_id is not distinct from su and subject_managed_id is not distinct from sm;
  return case g when 'view' then 1 when 'log' then 2 when 'manage' then 3 else 0 end;
end;
$$;

create function public.grant_health_access(
  p_household uuid, p_grantee uuid, p_subject_user uuid, p_subject_managed uuid, p_level text
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if public.current_member_role(p_household) not in ('owner', 'administrator') then raise exception 'forbidden'; end if;
  if p_level not in ('view', 'log', 'manage') or (p_subject_user is null) = (p_subject_managed is null) then
    raise exception 'invalid input';
  end if;
  if not public.is_active_member(p_household, p_grantee) or p_grantee = p_subject_user then raise exception 'invalid participants'; end if;
  if public.health_level(p_household, p_subject_user, p_subject_managed) < 3 then raise exception 'invalid participants'; end if;
  insert into public.health_grants (household_id, grantee_id, subject_user_id, subject_managed_id, level, granted_by)
  values (p_household, p_grantee, p_subject_user, p_subject_managed, p_level, auth.uid())
  on conflict (household_id, grantee_id, coalesce(subject_user_id, subject_managed_id)) do update set level = excluded.level, granted_by = auth.uid()
  returning id into v_id;
  perform public.log_audit(p_household, 'health.access_granted', 'health_grant', v_id, jsonb_build_object('level', p_level, 'grantee', p_grantee));
  return v_id;
end;
$$;

create function public.revoke_health_access(p_grant uuid)
returns void language plpgsql security definer set search_path = public as $$
declare g public.health_grants;
begin
  select * into g from public.health_grants where id = p_grant;
  if not found or public.current_member_role(g.household_id) not in ('owner', 'administrator') then raise exception 'forbidden'; end if;
  delete from public.health_grants where id = p_grant;
  perform public.log_audit(g.household_id, 'health.access_revoked', 'health_grant', p_grant, jsonb_build_object('grantee', g.grantee_id));
end;
$$;

create function public.add_health_item(
  p_household uuid, p_subject_user uuid, p_subject_managed uuid, p_kind text, p_title text, p_detail text,
  p_dose text, p_times text[], p_start date, p_end date
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_title text := trim(p_title); t text;
begin
  if (p_subject_user is null) = (p_subject_managed is null)
     or public.health_level(p_household, p_subject_user, p_subject_managed) < 3 then
    raise exception 'forbidden';
  end if;
  if p_kind not in ('medication', 'allergy', 'condition', 'note') then raise exception 'invalid input'; end if;
  if v_title is null or char_length(v_title) not between 1 and 120
     or char_length(coalesce(p_detail, '')) > 1000 or char_length(coalesce(p_dose, '')) > 80 then
    raise exception 'invalid text';
  end if;
  foreach t in array coalesce(p_times, '{}'::text[]) loop
    if t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'invalid input'; end if;
  end loop;
  if p_kind <> 'medication' and (coalesce(cardinality(p_times), 0) > 0 or nullif(trim(p_dose), '') is not null) then
    raise exception 'invalid input';
  end if;
  if p_end is not null and p_start is not null and p_end < p_start then raise exception 'invalid dates'; end if;
  insert into public.health_items (household_id, subject_user_id, subject_managed_id, kind, title, detail, dose, times, start_date, end_date, created_by)
  values (p_household, p_subject_user, p_subject_managed, p_kind, v_title, nullif(trim(p_detail), ''), nullif(trim(p_dose), ''),
          (select coalesce(array_agg(distinct x order by x), '{}') from unnest(coalesce(p_times, '{}'::text[])) x), p_start, p_end, auth.uid())
  returning id into v_id;
  perform public.log_audit(p_household, 'health.item_added', 'health_item', v_id, jsonb_build_object('kind', p_kind));
  return v_id;
end;
$$;

create function public.stop_health_item(p_item uuid)
returns void language plpgsql security definer set search_path = public as $$
declare i public.health_items;
begin
  select * into i from public.health_items where id = p_item for update;
  if not found or public.health_level(i.household_id, i.subject_user_id, i.subject_managed_id) < 3 then raise exception 'forbidden'; end if;
  update public.health_items set status = 'stopped' where id = p_item;
  perform public.log_audit(i.household_id, 'health.item_stopped', 'health_item', p_item);
end;
$$;

create function public.log_dose(p_item uuid, p_date date, p_slot text, p_status text, p_note text)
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
  perform public.log_audit(i.household_id, 'health.dose_logged', 'medication_log', v_id, jsonb_build_object('status', p_status));
  return v_id;
end;
$$;

-- health_level la usan las políticas RLS (se ejecutan como el usuario): solo devuelve el nivel del propio llamante.
revoke all on function public.health_level(uuid, uuid, uuid) from public, anon;
grant execute on function public.health_level(uuid, uuid, uuid) to authenticated;
revoke all on function
  public.grant_health_access(uuid, uuid, uuid, uuid, text), public.revoke_health_access(uuid),
  public.add_health_item(uuid, uuid, uuid, text, text, text, text, text[], date, date),
  public.stop_health_item(uuid), public.log_dose(uuid, date, text, text, text)
from public, anon;
grant execute on function
  public.grant_health_access(uuid, uuid, uuid, uuid, text), public.revoke_health_access(uuid),
  public.add_health_item(uuid, uuid, uuid, text, text, text, text, text[], date, date),
  public.stop_health_item(uuid), public.log_dose(uuid, date, text, text, text)
to authenticated;

alter table public.health_grants enable row level security;
alter table public.health_items enable row level security;
alter table public.medication_logs enable row level security;
create policy health_grants_select on public.health_grants for select
  using (grantee_id = auth.uid() or public.current_member_role(household_id) in ('owner', 'administrator'));
create policy health_items_select on public.health_items for select
  using (public.health_level(household_id, subject_user_id, subject_managed_id) >= 1);
create policy medication_logs_select on public.medication_logs for select
  using (exists (select 1 from public.health_items i where i.id = item_id));
