-- 1) Los adultos ven (solo lectura) a menores y personas dependientes del hogar.
create or replace function public.health_level(hid uuid, su uuid, sm uuid)
returns int language plpgsql stable security definer set search_path = public as $$
declare r public.household_role; g text; v_base int := 0; v_grant int;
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
  if r = 'adult' then
    if sm is not null then
      v_base := 1;
    elsif exists (
        select 1 from public.household_members m
        where m.household_id = hid and m.user_id = su and m.status = 'active'
          and m.role in ('owner', 'administrator', 'adult')) then
      v_base := 1;
    end if;
  end if;
  select level into g from public.health_grants
   where household_id = hid and grantee_id = auth.uid()
     and subject_user_id is not distinct from su and subject_managed_id is not distinct from sm;
  v_grant := case g when 'view' then 1 when 'log' then 2 when 'manage' then 3 else 0 end;
  return greatest(v_base, v_grant);
end;
$$;

-- 2) Editar un dato de salud activo (mismo nivel que crearlo/pararlo: gestionar). El tipo no cambia.
create function public.update_health_item(
  p_item uuid, p_title text, p_detail text, p_dose text, p_times text[], p_start date, p_end date
) returns void language plpgsql security definer set search_path = public as $$
declare i public.health_items; v_title text := trim(p_title); t text;
begin
  select * into i from public.health_items where id = p_item for update;
  if not found or i.status <> 'active'
     or public.health_level(i.household_id, i.subject_user_id, i.subject_managed_id) < 3 then
    raise exception 'forbidden';
  end if;
  if v_title is null or char_length(v_title) not between 1 and 120
     or char_length(coalesce(p_detail, '')) > 1000 or char_length(coalesce(p_dose, '')) > 80 then
    raise exception 'invalid text';
  end if;
  foreach t in array coalesce(p_times, '{}'::text[]) loop
    if t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'invalid input'; end if;
  end loop;
  if coalesce(cardinality(p_times), 0) > 8
     or (i.kind <> 'medication' and (coalesce(cardinality(p_times), 0) > 0 or nullif(trim(p_dose), '') is not null)) then
    raise exception 'invalid input';
  end if;
  if p_end is not null and p_start is not null and p_end < p_start then raise exception 'invalid dates'; end if;
  update public.health_items set title = v_title, detail = nullif(trim(p_detail), ''), dose = nullif(trim(p_dose), ''),
    times = (select coalesce(array_agg(distinct x order by x), '{}') from unnest(coalesce(p_times, '{}'::text[])) x),
    start_date = p_start, end_date = p_end
  where id = p_item;
  perform public.log_audit(i.household_id, 'health.item_updated', 'health_item', p_item);
end;
$$;

-- 3) Deshacer la cancelación de una repetición (mismo permiso que cancelarla).
create function public.restore_occurrence(p_event uuid, p_index int)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event for update;
  if not found or e.status <> 'active' or not (e.created_by = auth.uid()
       or (e.visibility = 'household' and public.has_permission(e.household_id, 'calendar', 'edit')))
     or not public.has_permission(e.household_id, 'calendar', 'view') then
    raise exception 'forbidden';
  end if;
  delete from public.event_exceptions where event_id = p_event and occurrence_index = p_index;
  perform public.log_audit(e.household_id, 'event.occurrence_restored', 'event', p_event,
    jsonb_build_object('index', p_index));
end;
$$;

revoke all on function public.update_health_item(uuid, text, text, text, text[], date, date),
  public.restore_occurrence(uuid, int) from public, anon;
grant execute on function public.update_health_item(uuid, text, text, text, text[], date, date),
  public.restore_occurrence(uuid, int) to authenticated;
