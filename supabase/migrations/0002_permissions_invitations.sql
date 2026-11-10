-- Nido · Fase 1: permisos, invitaciones, perfiles gestionados y auditoría.
-- Toda escritura sensible pasa por funciones SECURITY DEFINER que comprueban permisos
-- y dejan constancia en audit_events. Las tablas no tienen políticas de escritura para el cliente.

-- ---------------------------------------------------------------------------
-- Matriz de permisos por rol (generada con `npm run gen:permissions`)
-- ---------------------------------------------------------------------------
create table public.role_permissions (
  role public.household_role not null,
  module text not null check (module in
    ('calendar','tasks','shopping','expenses','health','documents','chat','members','settings')),
  action text not null check (action in
    ('view','create','edit','confirm','share','download','admin')),
  primary key (role, module, action)
);

-- BEGIN role_permissions seed
insert into public.role_permissions (role, module, action) values
  ('owner', 'calendar', 'view'),
  ('owner', 'calendar', 'create'),
  ('owner', 'calendar', 'edit'),
  ('owner', 'calendar', 'confirm'),
  ('owner', 'calendar', 'share'),
  ('owner', 'calendar', 'download'),
  ('owner', 'calendar', 'admin'),
  ('owner', 'tasks', 'view'),
  ('owner', 'tasks', 'create'),
  ('owner', 'tasks', 'edit'),
  ('owner', 'tasks', 'confirm'),
  ('owner', 'tasks', 'share'),
  ('owner', 'tasks', 'download'),
  ('owner', 'tasks', 'admin'),
  ('owner', 'shopping', 'view'),
  ('owner', 'shopping', 'create'),
  ('owner', 'shopping', 'edit'),
  ('owner', 'shopping', 'confirm'),
  ('owner', 'shopping', 'share'),
  ('owner', 'shopping', 'download'),
  ('owner', 'shopping', 'admin'),
  ('owner', 'expenses', 'view'),
  ('owner', 'expenses', 'create'),
  ('owner', 'expenses', 'edit'),
  ('owner', 'expenses', 'confirm'),
  ('owner', 'expenses', 'share'),
  ('owner', 'expenses', 'download'),
  ('owner', 'expenses', 'admin'),
  ('owner', 'health', 'view'),
  ('owner', 'health', 'create'),
  ('owner', 'health', 'edit'),
  ('owner', 'health', 'confirm'),
  ('owner', 'health', 'share'),
  ('owner', 'health', 'download'),
  ('owner', 'health', 'admin'),
  ('owner', 'documents', 'view'),
  ('owner', 'documents', 'create'),
  ('owner', 'documents', 'edit'),
  ('owner', 'documents', 'confirm'),
  ('owner', 'documents', 'share'),
  ('owner', 'documents', 'download'),
  ('owner', 'documents', 'admin'),
  ('owner', 'chat', 'view'),
  ('owner', 'chat', 'create'),
  ('owner', 'chat', 'edit'),
  ('owner', 'chat', 'confirm'),
  ('owner', 'chat', 'share'),
  ('owner', 'chat', 'download'),
  ('owner', 'chat', 'admin'),
  ('owner', 'members', 'view'),
  ('owner', 'members', 'create'),
  ('owner', 'members', 'edit'),
  ('owner', 'members', 'confirm'),
  ('owner', 'members', 'share'),
  ('owner', 'members', 'download'),
  ('owner', 'members', 'admin'),
  ('owner', 'settings', 'view'),
  ('owner', 'settings', 'create'),
  ('owner', 'settings', 'edit'),
  ('owner', 'settings', 'confirm'),
  ('owner', 'settings', 'share'),
  ('owner', 'settings', 'download'),
  ('owner', 'settings', 'admin'),
  ('administrator', 'calendar', 'view'),
  ('administrator', 'calendar', 'create'),
  ('administrator', 'calendar', 'edit'),
  ('administrator', 'calendar', 'confirm'),
  ('administrator', 'calendar', 'share'),
  ('administrator', 'calendar', 'download'),
  ('administrator', 'calendar', 'admin'),
  ('administrator', 'tasks', 'view'),
  ('administrator', 'tasks', 'create'),
  ('administrator', 'tasks', 'edit'),
  ('administrator', 'tasks', 'confirm'),
  ('administrator', 'tasks', 'share'),
  ('administrator', 'tasks', 'download'),
  ('administrator', 'tasks', 'admin'),
  ('administrator', 'shopping', 'view'),
  ('administrator', 'shopping', 'create'),
  ('administrator', 'shopping', 'edit'),
  ('administrator', 'shopping', 'confirm'),
  ('administrator', 'shopping', 'share'),
  ('administrator', 'shopping', 'download'),
  ('administrator', 'shopping', 'admin'),
  ('administrator', 'expenses', 'view'),
  ('administrator', 'expenses', 'create'),
  ('administrator', 'expenses', 'edit'),
  ('administrator', 'expenses', 'confirm'),
  ('administrator', 'expenses', 'share'),
  ('administrator', 'expenses', 'download'),
  ('administrator', 'expenses', 'admin'),
  ('administrator', 'health', 'view'),
  ('administrator', 'health', 'create'),
  ('administrator', 'health', 'edit'),
  ('administrator', 'health', 'confirm'),
  ('administrator', 'health', 'share'),
  ('administrator', 'health', 'download'),
  ('administrator', 'health', 'admin'),
  ('administrator', 'documents', 'view'),
  ('administrator', 'documents', 'create'),
  ('administrator', 'documents', 'edit'),
  ('administrator', 'documents', 'confirm'),
  ('administrator', 'documents', 'share'),
  ('administrator', 'documents', 'download'),
  ('administrator', 'documents', 'admin'),
  ('administrator', 'chat', 'view'),
  ('administrator', 'chat', 'create'),
  ('administrator', 'chat', 'edit'),
  ('administrator', 'chat', 'confirm'),
  ('administrator', 'chat', 'share'),
  ('administrator', 'chat', 'download'),
  ('administrator', 'chat', 'admin'),
  ('administrator', 'members', 'view'),
  ('administrator', 'members', 'create'),
  ('administrator', 'members', 'edit'),
  ('administrator', 'members', 'confirm'),
  ('administrator', 'members', 'share'),
  ('administrator', 'members', 'download'),
  ('administrator', 'members', 'admin'),
  ('administrator', 'settings', 'view'),
  ('administrator', 'settings', 'create'),
  ('administrator', 'settings', 'edit'),
  ('administrator', 'settings', 'confirm'),
  ('administrator', 'settings', 'share'),
  ('administrator', 'settings', 'download'),
  ('administrator', 'settings', 'admin'),
  ('adult', 'calendar', 'view'),
  ('adult', 'calendar', 'create'),
  ('adult', 'calendar', 'edit'),
  ('adult', 'calendar', 'confirm'),
  ('adult', 'calendar', 'share'),
  ('adult', 'calendar', 'download'),
  ('adult', 'tasks', 'view'),
  ('adult', 'tasks', 'create'),
  ('adult', 'tasks', 'edit'),
  ('adult', 'tasks', 'confirm'),
  ('adult', 'tasks', 'share'),
  ('adult', 'tasks', 'download'),
  ('adult', 'shopping', 'view'),
  ('adult', 'shopping', 'create'),
  ('adult', 'shopping', 'edit'),
  ('adult', 'shopping', 'confirm'),
  ('adult', 'shopping', 'share'),
  ('adult', 'shopping', 'download'),
  ('adult', 'expenses', 'view'),
  ('adult', 'expenses', 'create'),
  ('adult', 'expenses', 'edit'),
  ('adult', 'expenses', 'confirm'),
  ('adult', 'expenses', 'share'),
  ('adult', 'expenses', 'download'),
  ('adult', 'documents', 'view'),
  ('adult', 'documents', 'create'),
  ('adult', 'documents', 'edit'),
  ('adult', 'documents', 'confirm'),
  ('adult', 'documents', 'share'),
  ('adult', 'documents', 'download'),
  ('adult', 'chat', 'view'),
  ('adult', 'chat', 'create'),
  ('adult', 'chat', 'edit'),
  ('adult', 'chat', 'confirm'),
  ('adult', 'chat', 'share'),
  ('adult', 'chat', 'download'),
  ('adult', 'members', 'view'),
  ('adult', 'members', 'create'),
  ('adult', 'members', 'edit'),
  ('teen', 'calendar', 'view'),
  ('teen', 'calendar', 'create'),
  ('teen', 'calendar', 'edit'),
  ('teen', 'calendar', 'confirm'),
  ('teen', 'tasks', 'view'),
  ('teen', 'tasks', 'create'),
  ('teen', 'tasks', 'edit'),
  ('teen', 'tasks', 'confirm'),
  ('teen', 'shopping', 'view'),
  ('teen', 'shopping', 'create'),
  ('teen', 'shopping', 'edit'),
  ('teen', 'shopping', 'confirm'),
  ('teen', 'chat', 'view'),
  ('teen', 'chat', 'create'),
  ('teen', 'members', 'view'),
  ('viewer', 'calendar', 'view'),
  ('viewer', 'tasks', 'view'),
  ('viewer', 'shopping', 'view'),
  ('viewer', 'members', 'view');
-- END role_permissions seed

-- Permisos concedidos o retirados a una persona concreta (p. ej. salud para un cuidador).
create table public.member_permission_overrides (
  household_id uuid not null,
  user_id uuid not null,
  module text not null check (module in
    ('calendar','tasks','shopping','expenses','health','documents','chat','members','settings')),
  action text not null check (action in
    ('view','create','edit','confirm','share','download','admin')),
  allowed boolean not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (household_id, user_id, module, action),
  foreign key (household_id, user_id) references public.household_members (household_id, user_id) on delete cascade
);

-- Invitaciones de un solo uso. Solo se guarda el hash del código.
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  code_hash text not null unique,
  role public.household_role not null check (role <> 'owner'),
  member_expires_at timestamptz,
  expires_at timestamptz not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_by uuid references public.profiles (id) on delete set null,
  accepted_at timestamptz,
  revoked_at timestamptz
);
create index invitations_household_idx on public.invitations (household_id, created_at desc);

-- Menores y personas dependientes sin cuenta propia, gestionados por adultos.
create table public.managed_profiles (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  kind text not null check (kind in ('child', 'dependent')),
  birth_date date check (birth_date <= current_date),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
create index managed_profiles_household_idx on public.managed_profiles (household_id);

-- ---------------------------------------------------------------------------
-- Funciones de apoyo
-- ---------------------------------------------------------------------------
create function public.current_member_role(hid uuid)
returns public.household_role language sql stable security definer set search_path = public as $$
  select m.role from public.household_members m
  where m.household_id = hid and m.user_id = auth.uid()
    and m.status = 'active' and (m.expires_at is null or m.expires_at > now());
$$;

create function public.has_permission(hid uuid, p_module text, p_action text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  r public.household_role;
  o boolean;
begin
  r := public.current_member_role(hid);
  if r is null then return false; end if;

  -- Reglas duras: no se pueden saltar con permisos extra.
  if r = 'caregiver_guest' and p_module in ('expenses', 'members', 'settings') then return false; end if;
  if p_module in ('members', 'settings') and p_action = 'admin' and r not in ('owner', 'administrator') then
    return false;
  end if;

  select allowed into o from public.member_permission_overrides
  where household_id = hid and user_id = auth.uid() and module = p_module and action = p_action;
  if o is not null and r <> 'owner' then return o; end if;

  return exists (
    select 1 from public.role_permissions
    where role = r and module = p_module and action = p_action
  );
end;
$$;

create function public.can_see_profile(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select uid = auth.uid() or exists (
    select 1 from public.household_members m
    where m.user_id = uid and m.status = 'active' and public.has_permission(m.household_id, 'members', 'view')
  );
$$;

create function public.log_audit(hid uuid, p_action text, p_resource text, rid uuid, meta jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_events (household_id, actor_id, action, resource, resource_id, metadata)
  values (hid, auth.uid(), p_action, p_resource, rid, coalesce(meta, '{}'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Operaciones (RPC)
-- ---------------------------------------------------------------------------
create function public.create_invitation(
  p_household uuid,
  p_role public.household_role,
  p_valid_hours int default 72,
  p_member_expires_at timestamptz default null
) returns text language plpgsql security definer set search_path = public as $$
declare
  v_actor public.household_role := public.current_member_role(p_household);
  v_raw text;
  v_id uuid;
begin
  if auth.uid() is null or not public.has_permission(p_household, 'members', 'admin') then
    raise exception 'forbidden';
  end if;
  if p_role = 'owner' then raise exception 'invalid role'; end if;
  if p_role = 'administrator' and v_actor <> 'owner' then raise exception 'forbidden'; end if;
  if p_valid_hours is null or p_valid_hours not between 1 and 720 then raise exception 'invalid validity'; end if;
  if p_role = 'caregiver_guest' and p_member_expires_at is null then
    raise exception 'caregiver requires expiry';
  end if;
  if p_member_expires_at is not null and p_member_expires_at <= now() then
    raise exception 'invalid expiry';
  end if;

  v_raw := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.invitations (household_id, code_hash, role, member_expires_at, expires_at, created_by)
  values (p_household, encode(sha256(convert_to(v_raw, 'UTF8')), 'hex'), p_role, p_member_expires_at,
          now() + make_interval(hours => p_valid_hours), auth.uid())
  returning id into v_id;

  perform public.log_audit(p_household, 'invitation.created', 'invitation', v_id,
    jsonb_build_object('role', p_role, 'member_expires_at', p_member_expires_at));
  return substr(v_raw, 1, 4) || '-' || substr(v_raw, 5, 4) || '-' || substr(v_raw, 9, 4);
end;
$$;

create function public.accept_invitation(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_hash text;
  v_inv public.invitations;
  v_existing public.household_members;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  v_hash := encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g')), 'UTF8')), 'hex');

  select * into v_inv from public.invitations where code_hash = v_hash for update;
  if not found or v_inv.accepted_at is not null or v_inv.revoked_at is not null or v_inv.expires_at <= now() then
    raise exception 'invalid invitation';
  end if;
  if v_inv.member_expires_at is not null and v_inv.member_expires_at <= now() then
    raise exception 'invalid invitation';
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
  perform public.log_audit(v_inv.household_id, 'invitation.accepted', 'invitation', v_inv.id,
    jsonb_build_object('role', v_inv.role));
  return v_inv.household_id;
end;
$$;

create function public.revoke_invitation(p_invitation uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_inv public.invitations;
begin
  select * into v_inv from public.invitations where id = p_invitation;
  if not found or not public.has_permission(v_inv.household_id, 'members', 'admin') then
    raise exception 'forbidden';
  end if;
  update public.invitations set revoked_at = now()
    where id = p_invitation and accepted_at is null and revoked_at is null;
  perform public.log_audit(v_inv.household_id, 'invitation.revoked', 'invitation', p_invitation);
end;
$$;

-- Comprueba que el actor puede gestionar a `target` (no owner; un administrador no gestiona a otros administradores).
create function public.assert_can_manage(p_household uuid, p_target uuid)
returns public.household_role language plpgsql stable security definer set search_path = public as $$
declare
  v_actor public.household_role := public.current_member_role(p_household);
  v_target public.household_role;
begin
  if auth.uid() is null or not public.has_permission(p_household, 'members', 'admin') then
    raise exception 'forbidden';
  end if;
  select role into v_target from public.household_members
    where household_id = p_household and user_id = p_target and status = 'active';
  if v_target is null then raise exception 'member not found'; end if;
  if v_target = 'owner' then raise exception 'forbidden'; end if;
  if v_actor = 'administrator' and v_target = 'administrator' then raise exception 'forbidden'; end if;
  return v_target;
end;
$$;

create function public.set_member_role(p_household uuid, p_user uuid, p_role public.household_role)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_actor public.household_role := public.current_member_role(p_household);
  v_old public.household_role;
begin
  if p_user = auth.uid() then raise exception 'forbidden'; end if;
  v_old := public.assert_can_manage(p_household, p_user);
  if p_role = 'owner' then raise exception 'invalid role'; end if;
  if p_role = 'administrator' and v_actor <> 'owner' then raise exception 'forbidden'; end if;
  if p_role = 'caregiver_guest' and not exists (
    select 1 from public.household_members
    where household_id = p_household and user_id = p_user and expires_at > now()
  ) then
    raise exception 'caregiver requires expiry';
  end if;

  update public.household_members set role = p_role
    where household_id = p_household and user_id = p_user;
  -- Al cambiar de rol se descartan los permisos extra del rol anterior.
  delete from public.member_permission_overrides where household_id = p_household and user_id = p_user;
  perform public.log_audit(p_household, 'member.role_changed', 'member', p_user,
    jsonb_build_object('from', v_old, 'to', p_role));
end;
$$;

create function public.set_member_expiry(p_household uuid, p_user uuid, p_expires timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare v_role public.household_role;
begin
  v_role := public.assert_can_manage(p_household, p_user);
  if v_role = 'caregiver_guest' and (p_expires is null or p_expires <= now()) then
    raise exception 'caregiver requires expiry';
  end if;
  update public.household_members set expires_at = p_expires
    where household_id = p_household and user_id = p_user;
  perform public.log_audit(p_household, 'member.expiry_changed', 'member', p_user,
    jsonb_build_object('expires_at', p_expires));
end;
$$;

-- Retira el acceso de inmediato (la fila se conserva para el historial).
create function public.revoke_member(p_household uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_can_manage(p_household, p_user);
  update public.household_members set status = 'revoked'
    where household_id = p_household and user_id = p_user;
  delete from public.member_permission_overrides where household_id = p_household and user_id = p_user;
  perform public.log_audit(p_household, 'member.revoked', 'member', p_user);
end;
$$;

create function public.leave_household(p_household uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_role public.household_role := public.current_member_role(p_household);
begin
  if v_role is null or v_role = 'owner' then raise exception 'forbidden'; end if;
  update public.household_members set status = 'revoked'
    where household_id = p_household and user_id = auth.uid();
  delete from public.member_permission_overrides where household_id = p_household and user_id = auth.uid();
  perform public.log_audit(p_household, 'member.left', 'member', auth.uid());
end;
$$;

-- Concede (true), retira (false) o borra (null) un permiso concreto de una persona.
create function public.set_permission_override(
  p_household uuid, p_user uuid, p_module text, p_action text, p_allowed boolean
) returns void language plpgsql security definer set search_path = public as $$
declare v_target public.household_role;
begin
  v_target := public.assert_can_manage(p_household, p_user);
  if p_module not in ('calendar','tasks','shopping','expenses','health','documents','chat','members','settings')
     or p_action not in ('view','create','edit','confirm','share','download','admin') then
    raise exception 'invalid permission';
  end if;
  if p_module in ('members', 'settings') and p_action = 'admin' then raise exception 'not delegable'; end if;
  if v_target = 'caregiver_guest' and p_module in ('expenses', 'members', 'settings') then
    raise exception 'not allowed for caregivers';
  end if;

  if p_allowed is null then
    delete from public.member_permission_overrides
      where household_id = p_household and user_id = p_user and module = p_module and action = p_action;
  else
    insert into public.member_permission_overrides (household_id, user_id, module, action, allowed, created_by)
    values (p_household, p_user, p_module, p_action, p_allowed, auth.uid())
    on conflict (household_id, user_id, module, action)
    do update set allowed = excluded.allowed, created_by = excluded.created_by, created_at = now();
  end if;
  perform public.log_audit(p_household, 'permission.changed', 'member', p_user,
    jsonb_build_object('module', p_module, 'action', p_action, 'allowed', p_allowed));
end;
$$;

create function public.add_managed_profile(
  p_household uuid, p_name text, p_kind text, p_birth_date date default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text := trim(p_name);
begin
  if auth.uid() is null or not public.has_permission(p_household, 'members', 'create') then
    raise exception 'forbidden';
  end if;
  if v_name is null or char_length(v_name) not between 1 and 80 then raise exception 'invalid name'; end if;
  if p_kind not in ('child', 'dependent') then raise exception 'invalid kind'; end if;
  if p_birth_date is not null and p_birth_date > current_date then raise exception 'invalid birth date'; end if;

  insert into public.managed_profiles (household_id, name, kind, birth_date, created_by)
  values (p_household, v_name, p_kind, p_birth_date, auth.uid()) returning id into v_id;
  perform public.log_audit(p_household, 'managed_profile.created', 'managed_profile', v_id,
    jsonb_build_object('kind', p_kind));
  return v_id;
end;
$$;

create function public.archive_managed_profile(p_profile uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_p public.managed_profiles;
begin
  select * into v_p from public.managed_profiles where id = p_profile;
  if not found or not public.has_permission(v_p.household_id, 'members', 'edit') then
    raise exception 'forbidden';
  end if;
  update public.managed_profiles set archived_at = now() where id = p_profile and archived_at is null;
  perform public.log_audit(v_p.household_id, 'managed_profile.archived', 'managed_profile', p_profile);
end;
$$;

-- ---------------------------------------------------------------------------
-- Permisos de ejecución: solo usuarios autenticados; nada para anon.
-- ---------------------------------------------------------------------------
revoke all on function public.is_household_member(uuid) from public, anon;
revoke all on function public.is_household_admin(uuid) from public, anon;
grant execute on function public.is_household_member(uuid), public.is_household_admin(uuid) to authenticated;

revoke all on function public.current_member_role(uuid), public.has_permission(uuid, text, text),
  public.can_see_profile(uuid) from public, anon;
grant execute on function public.current_member_role(uuid), public.has_permission(uuid, text, text),
  public.can_see_profile(uuid) to authenticated;

-- Funciones internas: ni siquiera los usuarios autenticados pueden llamarlas directamente.
revoke all on function public.log_audit(uuid, text, text, uuid, jsonb),
  public.assert_can_manage(uuid, uuid) from public, anon, authenticated;

revoke all on function
  public.create_invitation(uuid, public.household_role, int, timestamptz),
  public.accept_invitation(text),
  public.revoke_invitation(uuid),
  public.set_member_role(uuid, uuid, public.household_role),
  public.set_member_expiry(uuid, uuid, timestamptz),
  public.revoke_member(uuid, uuid),
  public.leave_household(uuid),
  public.set_permission_override(uuid, uuid, text, text, boolean),
  public.add_managed_profile(uuid, text, text, date),
  public.archive_managed_profile(uuid)
from public, anon;
grant execute on function
  public.create_invitation(uuid, public.household_role, int, timestamptz),
  public.accept_invitation(text),
  public.revoke_invitation(uuid),
  public.set_member_role(uuid, uuid, public.household_role),
  public.set_member_expiry(uuid, uuid, timestamptz),
  public.revoke_member(uuid, uuid),
  public.leave_household(uuid),
  public.set_permission_override(uuid, uuid, text, text, boolean),
  public.add_managed_profile(uuid, text, text, date),
  public.archive_managed_profile(uuid)
to authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.role_permissions enable row level security;
alter table public.member_permission_overrides enable row level security;
alter table public.invitations enable row level security;
alter table public.managed_profiles enable row level security;

create policy role_permissions_read on public.role_permissions for select to authenticated using (true);

-- Miembros: se ve a todos si se tiene permiso de ver miembros; si no (cuidador), solo la propia fila.
drop policy members_select_same_household on public.household_members;
create policy members_select on public.household_members for select
  using (user_id = auth.uid() or public.has_permission(household_id, 'members', 'view'));

-- Perfiles: el propio y los de personas con las que se comparte hogar (con permiso de ver miembros).
create policy profiles_select_household on public.profiles for select using (public.can_see_profile(id));

create policy overrides_select on public.member_permission_overrides for select
  using (user_id = auth.uid() or public.has_permission(household_id, 'members', 'admin'));

create policy invitations_select_admin on public.invitations for select
  using (public.has_permission(household_id, 'members', 'admin'));

create policy managed_profiles_select on public.managed_profiles for select
  using (public.has_permission(household_id, 'members', 'view'));

-- La auditoría pasa a regirse por el permiso de administración de miembros.
drop policy audit_select_admin on public.audit_events;
create policy audit_select_admin on public.audit_events for select
  using (household_id is not null and public.has_permission(household_id, 'members', 'admin'));
