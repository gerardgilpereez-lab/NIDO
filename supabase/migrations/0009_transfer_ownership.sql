-- Transferencia de propiedad: solo el propietario actual, a un adulto o administrador activo.
-- El propietario anterior pasa a administrador (nunca se queda sin propietario).
create function public.transfer_ownership(p_household uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_target public.household_role;
begin
  if public.current_member_role(p_household) is distinct from 'owner' then raise exception 'forbidden'; end if;
  if p_user = auth.uid() then raise exception 'invalid'; end if;
  select m.role into v_target from public.household_members m
    where m.household_id = p_household and m.user_id = p_user
      and m.status = 'active' and (m.expires_at is null or m.expires_at > now());
  if v_target is null or v_target not in ('adult', 'administrator') then raise exception 'not allowed'; end if;

  update public.household_members set role = 'administrator'
    where household_id = p_household and user_id = auth.uid();
  update public.household_members set role = 'owner'
    where household_id = p_household and user_id = p_user;
  update public.households set owner_id = p_user where id = p_household;
  delete from public.member_permission_overrides
    where household_id = p_household and user_id in (p_user, auth.uid());
  perform public.log_audit(p_household, 'member.ownership_transferred', 'member', p_user,
    jsonb_build_object('from', auth.uid()));
end;
$$;

revoke all on function public.transfer_ownership(uuid, uuid) from public, anon;
grant execute on function public.transfer_ownership(uuid, uuid) to authenticated;
