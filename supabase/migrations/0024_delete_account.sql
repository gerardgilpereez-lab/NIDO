-- Borrado de cuenta (derecho de supresión). Se anonimiza en lugar de borrar la fila de auth,
-- porque gastos y liquidaciones de hogares ajenos referencian al usuario (FK sin cascada).
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare
  v uuid := auth.uid();
  h record;
begin
  if v is null then raise exception 'forbidden'; end if;

  -- Un hogar con más gente no puede quedarse sin propietario: primero hay que traspasarlo.
  if exists (
    select 1 from public.households o
    where o.owner_id = v
      and exists (select 1 from public.household_members m
                  where m.household_id = o.id and m.user_id <> v and m.status = 'active')
  ) then raise exception 'transfer_ownership'; end if;

  -- Hogares en los que solo estaba esta persona: se eliminan con todo su contenido.
  delete from public.households where owner_id = v;

  for h in select household_id from public.household_members where user_id = v and status = 'active' loop
    perform public.log_audit(h.household_id, 'member.left', 'member', v);
  end loop;
  update public.household_members set status = 'revoked' where user_id = v;
  delete from public.member_permission_overrides where user_id = v;

  delete from public.push_subscriptions where user_id = v;
  delete from public.push_prefs where user_id = v;
  delete from public.notifications where user_id = v;
  delete from public.reminders_sent where user_id = v;
  delete from public.chat_reads where user_id = v;
  delete from public.health_grants where subject_user_id = v;
  delete from public.health_items where subject_user_id = v;

  update public.profiles set display_name = 'Usuario eliminado', updated_at = now() where id = v;

  -- La cuenta de acceso queda inutilizable y sin datos personales.
  update auth.users set email = 'eliminado-' || v::text || '@eliminado.invalid', raw_user_meta_data = '{}'::jsonb
    where id = v;
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'banned_until') then
    execute 'update auth.users set encrypted_password = null, phone = null, banned_until = ''infinity'' where id = $1' using v;
  end if;
  if to_regclass('auth.identities') is not null then
    execute 'delete from auth.identities where user_id = $1' using v;
  end if;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
