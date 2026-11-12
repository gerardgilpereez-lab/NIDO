-- Endurecimiento tras la revisión completa (12-11-2026).

-- 1) Nadie escribe tablas directamente: se retiran las dos únicas políticas de UPDATE.
--    Con households_update_admin un administrador podía cambiar owner_id o la zona horaria del hogar
--    saltándose las funciones (y una zona inválida rompía los recordatorios programados de todos).
drop policy households_update_admin on public.households;
drop policy profiles_update_own on public.profiles;

-- 2) Un administrador con acceso caducado deja de contar como administrador.
create or replace function public.is_household_admin(hid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = hid and m.user_id = auth.uid()
      and m.status = 'active' and m.role in ('owner', 'administrator')
      and (m.expires_at is null or m.expires_at > now())
  );
$$;

-- 3) Las funciones de disparador no se pueden llamar a mano.
revoke all on function public.handle_new_user(), public.routine_done_notice(), public.dispatch_push(),
  public.clear_event_exceptions() from public, anon, authenticated;

-- 4) Tope de archivos por hogar en el almacenamiento (la cuota de create_document no cubría subidas directas).
create function public.doc_storage_room(p_household uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (select count(*) from storage.objects o
          where o.bucket_id = 'documents' and o.name like p_household::text || '/%') < 60;
$$;
revoke all on function public.doc_storage_room(uuid) from public, anon;
grant execute on function public.doc_storage_room(uuid) to authenticated;

drop policy documents_storage_insert on storage.objects;
create policy documents_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and public.doc_path_household(name) is not null
              and public.has_permission(public.doc_path_household(name), 'documents', 'create')
              and public.doc_storage_room(public.doc_path_household(name)));

-- 5) El borrado de cuenta también elimina las horas de silencio.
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

-- 6) Rutinas con días de la semana: se pueden marcar desde el día siguiente al anterior día listado
--    (p. ej. solo domingos: de lunes a domingo; lunes y jueves: la del jueves, desde el martes).
create function public.routine_early_days(p_rec jsonb, p_days smallint[], p_due date) returns int
language sql immutable set search_path = public as $$
  select case
    when cardinality(coalesce(p_days, '{}')) > 0 then
      (select min(((extract(isodow from p_due)::int - d + 6) % 7) + 1) from unnest(p_days) d) - 1
    else (case p_rec ->> 'freq'
            when 'weekly' then 6 * coalesce((p_rec ->> 'interval')::int, 1)
            when 'monthly' then 15
            when 'yearly' then 60
            else 0 end)
  end;
$$;
revoke all on function public.routine_early_days(jsonb, smallint[], date) from public, anon, authenticated;

create or replace function public.set_task_status(p_task uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  t public.tasks; v_tz text; v_n int; v_next timestamptz; v_until date;
begin
  if p_status not in ('accepted', 'in_progress', 'done') then raise exception 'invalid status'; end if;
  select * into t from public.tasks where id = p_task for update;
  if not found or t.status in ('done', 'cancelled', 'rejected')
     or not public.has_permission(t.household_id, 'tasks', 'confirm')
     or not (t.assignee_id = auth.uid() or coalesce(t.backup_id = auth.uid(), false) or public.has_permission(t.household_id, 'tasks', 'edit')) then
    raise exception 'forbidden';
  end if;

  -- Se puede marcar antes de tiempo (p. ej. el sábado en vez del domingo) dentro de la ventana de su periodo;
  -- tras hacerlo la siguiente queda fuera de ventana, así que un doble clic no la adelanta.
  if p_status = 'done' and t.routine and t.due_at is not null then
    select timezone into v_tz from public.households where id = t.household_id;
    if (t.due_at at time zone v_tz)::date > (now() at time zone v_tz)::date + public.routine_early_days(t.recurrence, t.weekdays, (t.due_at at time zone v_tz)::date)
       or exists (select 1 from public.tasks k
                  where coalesce(k.series_id, k.id) = coalesce(t.series_id, t.id) and k.id <> t.id
                    and k.status = 'done' and k.completed_at > now() - interval '10 minutes') then
      raise exception 'not due yet';
    end if;
  end if;

  update public.tasks set status = p_status, updated_at = now(),
    completed_by = case when p_status = 'done' then auth.uid() else null end,
    completed_at = case when p_status = 'done' then now() else null end
  where id = p_task;

  if p_status = 'done' and t.recurrence is not null and t.due_at is not null then
    select timezone into v_tz from public.households where id = t.household_id;
    if cardinality(t.weekdays) > 0 then
      v_next := public.next_routine_due(v_tz, t.weekdays,
        greatest((t.due_at at time zone v_tz)::date, (now() at time zone v_tz)::date));
    else
      v_n := coalesce((t.recurrence ->> 'interval')::int, 1);
      v_next := t.due_at;
      for i in 1..400 loop
        v_next := ((v_next at time zone v_tz) + case t.recurrence ->> 'freq'
          when 'daily' then make_interval(days => v_n)
          when 'weekly' then make_interval(days => 7 * v_n)
          when 'monthly' then make_interval(months => v_n)
          else make_interval(years => v_n) end) at time zone v_tz;
        exit when v_next > now();
      end loop;
    end if;
    v_until := nullif(t.recurrence ->> 'until', '')::date;
    if v_next is not null and (v_until is null or (v_next at time zone v_tz)::date <= v_until) then
      insert into public.tasks (household_id, title, notes, priority, due_at, assignee_id, backup_id, status, recurrence,
                                weekdays, routine, review_on, series_id, created_by)
      values (t.household_id, t.title, t.notes, t.priority, v_next, t.assignee_id, t.backup_id,
              case when t.assignee_id is null then 'pending' else 'accepted' end, t.recurrence,
              t.weekdays, t.routine, t.review_on, coalesce(t.series_id, t.id), t.created_by);
    end if;
  end if;
end;
$$;
drop function public.routine_early_days(jsonb, smallint[]);
