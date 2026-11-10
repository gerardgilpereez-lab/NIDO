-- Decisión del usuario: los adultos se ven la salud entre sí (solo lectura).
-- Un adulto ve (nivel 1) a los demás adultos, administradores y propietario activos.
-- Registrar/gestionar sigue siendo solo lo propio o lo concedido. Una concesión mayor prevalece.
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
  if r = 'adult' and su is not null and exists (
       select 1 from public.household_members m
       where m.household_id = hid and m.user_id = su and m.status = 'active'
         and m.role in ('owner', 'administrator', 'adult')) then
    v_base := 1;
  end if;
  select level into g from public.health_grants
   where household_id = hid and grantee_id = auth.uid()
     and subject_user_id is not distinct from su and subject_managed_id is not distinct from sm;
  v_grant := case g when 'view' then 1 when 'log' then 2 when 'manage' then 3 else 0 end;
  return greatest(v_base, v_grant);
end;
$$;
