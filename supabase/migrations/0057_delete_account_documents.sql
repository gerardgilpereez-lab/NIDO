-- SEG-03: el borrado de cuenta también elimina documentos propios, sus archivos y las
-- concesiones de salud en las que la persona era destinataria. Se define de nuevo la función
-- completa (la última versión era la de 0033) para no perder el resto de la limpieza.
--
-- Qué se conserva por pertenecer al hogar (y por eso NO se borra ni se anonimiza aquí):
--   · gastos y liquidaciones compartidos: paid_by, from_user y to_user siguen siendo la
--     referencia para cuadrar las cuentas de las demás personas del hogar;
--   · tareas, responsabilidades, eventos, listas, ingresos, contratos y presupuestos del
--     hogar: el contenido sigue siendo del hogar aunque la persona se vaya;
--   · documentos de otras personas (solo se borran los subidos por quien elimina la cuenta).
-- Los archivos se eliminan desde el servidor (ver my_account_document_paths, más abajo).
-- Las autorías personales (created_by, granted_by) sí se ponen a NULL porque la fila de perfil
-- se anonimiza y no deben quedar referencias personales colgando.
create or replace function public.delete_my_account() returns void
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

  -- Los archivos del bucket NO se borran aquí: Supabase prohíbe borrar en storage.objects por SQL
  -- (trigger storage.protect_delete). Los borra la acción del servidor con la API de Storage, usando
  -- my_account_document_paths() justo antes de llamar a esta función.
  delete from public.documents where uploaded_by = v;

  -- Hogares en los que solo estaba esta persona: se eliminan con todo su contenido.
  delete from public.households where owner_id = v;

  for h in select household_id from public.household_members where user_id = v and status = 'active' loop
    perform public.log_audit(h.household_id, 'member.left', 'member', v);
  end loop;
  update public.household_members set status = 'revoked' where user_id = v;
  delete from public.member_permission_overrides where user_id = v;

  delete from public.push_subscriptions where user_id = v;
  delete from public.push_prefs where user_id = v;
  delete from public.push_quiet where user_id = v;
  delete from public.notifications where user_id = v;
  delete from public.reminders_sent where user_id = v;
  delete from public.chat_reads where user_id = v;

  -- Concesiones de salud: tanto las que tenía como persona observada como las que tenía como
  -- destinataria (grantee). Las que concedió a otras personas se conservan sin su autoría.
  delete from public.health_grants where subject_user_id = v or grantee_id = v;
  update public.health_grants set granted_by = null where granted_by = v;
  delete from public.health_items where subject_user_id = v;

  -- Referencias de autoría personales que admiten NULL. El resto de datos del hogar se conserva.
  update public.member_permission_overrides set created_by = null where created_by = v;
  update public.invitations set created_by = null where created_by = v;
  update public.managed_profiles set created_by = null where created_by = v;
  update public.events set created_by = null where created_by = v;
  update public.tasks set created_by = null where created_by = v;
  update public.shopping_lists set created_by = null where created_by = v;
  update public.expenses set created_by = null where created_by = v;
  update public.settlements set created_by = null where created_by = v;
  update public.event_exceptions set created_by = null where created_by = v;
  update public.household_links set created_by = null where created_by = v;
  update public.household_link_codes set created_by = null where created_by = v;
  update public.health_items set created_by = null where created_by = v;
  update public.incomes set created_by = null where created_by = v;
  update public.contracts set created_by = null where created_by = v;
  update public.pot_movements set created_by = null where created_by = v;
  update public.bank_connections set created_by = null where created_by = v;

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

-- Rutas de Storage que deben borrarse al eliminar la cuenta: los documentos subidos por la persona y los
-- de los hogares que se van a eliminar con ella. Falla con 'transfer_ownership' en el mismo caso que
-- delete_my_account, para que la acción no borre archivos de una cuenta que no se va a eliminar.
create or replace function public.my_account_document_paths() returns setof text
language plpgsql stable security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'forbidden'; end if;
  if exists (
    select 1 from public.households o
    where o.owner_id = v
      and exists (select 1 from public.household_members m
                  where m.household_id = o.id and m.user_id <> v and m.status = 'active')
  ) then raise exception 'transfer_ownership'; end if;
  return query
    select d.storage_path from public.documents d
    where d.uploaded_by = v or d.household_id in (select id from public.households where owner_id = v);
end;
$$;
revoke all on function public.my_account_document_paths() from public, anon;
grant execute on function public.my_account_document_paths() to authenticated;
