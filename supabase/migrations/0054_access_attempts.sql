-- SEG-04: límite de intentos fallidos al aceptar invitaciones y códigos de enlace.
-- El fallo se registra DENTRO de accept_invitation / accept_link_code y la función devuelve NULL en vez de
-- lanzar excepción (una excepción revertiría el registro). Así el límite no se puede esquivar llamando al
-- RPC directamente. Contador por usuario y tipo: 5 fallos en 15 minutos bloquean (error 'too many attempts').

create table public.access_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('invitation', 'link')),
  attempted_at timestamptz not null default now()
);
create index access_attempts_user_idx on public.access_attempts (user_id, kind, attempted_at desc);

alter table public.access_attempts enable row level security;

-- ¿Está el usuario actual bloqueado para este tipo de intento? (uso interno de las funciones de aceptar)
create function public.access_blocked(p_kind text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when auth.uid() is null then false
    else (
      select count(*) >= 5
      from public.access_attempts
      where user_id = auth.uid() and kind = p_kind and attempted_at > now() - interval '15 minutes'
    )
  end;
$$;

-- Registra un intento fallido y deja rastro en auditoría (uso interno de las funciones de aceptar).
create function public.note_failed_access(p_kind text, p_household uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.access_attempts (user_id, kind) values (auth.uid(), p_kind);
  -- La ventana útil es de 15 minutos: no hace falta conservar más de un día.
  delete from public.access_attempts
    where user_id = auth.uid() and kind = p_kind and attempted_at < now() - interval '1 day';
  insert into public.audit_events (household_id, actor_id, action, resource, metadata)
  values (p_household, auth.uid(), 'access.failed', p_kind, jsonb_build_object('kind', p_kind));
end;
$$;

-- Mismas funciones de aceptación, con la comprobación del límite al principio y el contador a cero
-- tras un acierto.
create or replace function public.accept_invitation(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_hash text;
  v_inv public.invitations;
  v_existing public.household_members;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if public.access_blocked('invitation') then raise exception 'too many attempts'; end if;
  v_hash := encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g')), 'UTF8')), 'hex');

  select * into v_inv from public.invitations where code_hash = v_hash for update;
  if not found or v_inv.accepted_at is not null or v_inv.revoked_at is not null or v_inv.expires_at <= now()
     or (v_inv.member_expires_at is not null and v_inv.member_expires_at <= now()) then
    perform public.note_failed_access('invitation');
    return null; -- código no válido (no se lanza excepción para que el intento quede registrado)
  end if;

  select * into v_existing from public.household_members
  where household_id = v_inv.household_id and user_id = auth.uid();
  if found then
    if v_existing.status = 'active' and (v_existing.expires_at is null or v_existing.expires_at > now()) then
      raise exception 'already member';
    end if;
    if v_existing.role = 'owner' then raise exception 'already member'; end if;
    update public.household_members
      set role = v_inv.role, status = 'active', joined_at = now(), expires_at = v_inv.member_expires_at
      where household_id = v_inv.household_id and user_id = auth.uid();
    -- Se descartan permisos extra de una pertenencia anterior.
    delete from public.member_permission_overrides
      where household_id = v_inv.household_id and user_id = auth.uid();
  else
    insert into public.household_members (household_id, user_id, role, expires_at)
    values (v_inv.household_id, auth.uid(), v_inv.role, v_inv.member_expires_at);
  end if;

  update public.invitations set accepted_by = auth.uid(), accepted_at = now() where id = v_inv.id;
  delete from public.access_attempts where user_id = auth.uid() and kind = 'invitation';
  perform public.log_audit(v_inv.household_id, 'invitation.accepted', 'invitation', v_inv.id,
    jsonb_build_object('role', v_inv.role));
  return v_inv.household_id;
end;
$$;

create or replace function public.accept_link_code(p_household uuid, p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare c public.household_link_codes; v_id uuid; v_norm text := upper(replace(coalesce(p_code, ''), '-', ''));
begin
  if auth.uid() is null or not public.has_permission(p_household, 'members', 'admin') then raise exception 'forbidden'; end if;
  if public.access_blocked('link') then raise exception 'too many attempts'; end if;
  select * into c from public.household_link_codes
    where code_hash = encode(sha256(convert_to(v_norm, 'UTF8')), 'hex') for update;
  if not found or c.used_at is not null or c.expires_at <= now() or c.household_id = p_household then
    perform public.note_failed_access('link', p_household);
    return null; -- código no válido (sin excepción para que el intento quede registrado)
  end if;
  if exists (select 1 from public.household_links l where l.status <> 'ended'
             and least(l.household_a, l.household_b) = least(c.household_id, p_household)
             and greatest(l.household_a, l.household_b) = greatest(c.household_id, p_household)) then
    raise exception 'already linked';
  end if;
  update public.household_link_codes set used_at = now() where id = c.id;
  insert into public.household_links (household_a, household_b, created_by)
  values (c.household_id, p_household, auth.uid()) returning id into v_id;
  delete from public.access_attempts where user_id = auth.uid() and kind = 'link';
  perform public.log_audit(c.household_id, 'link.created', 'household_link', v_id);
  perform public.log_audit(p_household, 'link.created', 'household_link', v_id);
  return v_id;
end;
$$;

revoke all on table public.access_attempts from public, anon, authenticated;
revoke all on function public.access_blocked(text) from public, anon, authenticated;
revoke all on function public.note_failed_access(text, uuid) from public, anon, authenticated;

revoke all on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;
revoke all on function public.accept_link_code(uuid, text) from public, anon;
grant execute on function public.accept_link_code(uuid, text) to authenticated;
