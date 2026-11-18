-- Nido Economía · Cuenta común del hogar.
-- Muchas parejas y pisos tienen una cuenta común: cada persona aporta una cantidad fija al mes y
-- los gastos de casa (alquiler, luz, compra…) salen de ahí, no del bolsillo de nadie. Esos gastos
-- no deben generar deudas entre miembros. Se añade:
--   · expenses.paid_from: 'member' (lo pagó una persona, como hasta ahora) o 'pot' (cuenta común).
--   · pot_plans: aportación fija mensual de cada miembro, desde un mes de inicio.
--   · pot_movements: aportaciones extra y meses en que la aportación fija no se hizo.
-- El saldo de la cuenta común se calcula en la pantalla: aportaciones − gastos pagados desde ella.

-- Limpieza: las migraciones 0042 y 0044 añadieron parámetros a create_expense/update_expense con
-- «create or replace», lo que en Postgres crea versiones NUEVAS y deja las antiguas (7 y 9
-- parámetros). Las llamadas posicionales quedaban ambiguas («is not unique»). Se borran las antiguas;
-- la versión de 11 parámetros, con valores por defecto, cubre todas las llamadas. Y como 0044 no
-- fijó permisos, se ajustan aquí igual que el resto: solo usuarios con sesión.
drop function if exists public.create_expense(uuid, text, bigint, text, date, uuid, uuid[]);
drop function if exists public.create_expense(uuid, text, bigint, text, date, uuid, uuid[], text, text);
drop function if exists public.update_expense(uuid, text, bigint, text, date, uuid, uuid[]);
drop function if exists public.update_expense(uuid, text, bigint, text, date, uuid, uuid[], text, text);
revoke all on function
  public.create_expense(uuid, text, bigint, text, date, uuid, uuid[], text, text, text, bigint[]),
  public.update_expense(uuid, text, bigint, text, date, uuid, uuid[], text, text, text, bigint[])
from public, anon;
grant execute on function
  public.create_expense(uuid, text, bigint, text, date, uuid, uuid[], text, text, text, bigint[]),
  public.update_expense(uuid, text, bigint, text, date, uuid, uuid[], text, text, text, bigint[])
to authenticated;

alter table public.expenses add column if not exists paid_from text not null default 'member'
  check (paid_from in ('member', 'pot'));

create table if not exists public.pot_plans (
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references public.profiles (id),
  monthly_cents bigint not null check (monthly_cents >= 0 and monthly_cents <= 100000000),
  starts_on date not null,
  updated_at timestamptz not null default now(),
  primary key (household_id, member_id)
);

create table if not exists public.pot_movements (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references public.profiles (id),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000),
  kind text not null check (kind in ('extra', 'missed')),
  on_date date not null,
  note text check (note is null or char_length(note) <= 120),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists pot_movements_household_idx on public.pot_movements (household_id, on_date desc);

-- Marca un gasto como pagado desde la cuenta común (solo gastos del hogar) o por una persona.
create or replace function public.set_expense_paid_from(p_expense uuid, p_from text)
returns void language plpgsql security definer set search_path = public as $$
declare e public.expenses;
begin
  select * into e from public.expenses where id = p_expense for update;
  if not found or e.status <> 'active' or not public.has_permission(e.household_id, 'expenses', 'view')
     or not (e.created_by = auth.uid() or public.has_permission(e.household_id, 'expenses', 'edit')) then
    raise exception 'forbidden';
  end if;
  if p_from not in ('member', 'pot') then raise exception 'invalid input'; end if;
  if p_from = 'pot' and e.scope <> 'shared' then raise exception 'invalid input'; end if;
  update public.expenses set paid_from = p_from where id = p_expense;
end;
$$;

-- Fija (o cambia) la aportación mensual de un miembro. Cada persona puede fijar la suya; para la de
-- otra hace falta permiso de edición de gastos.
create or replace function public.set_pot_plan(p_household uuid, p_member uuid, p_monthly_cents bigint, p_starts_on date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_permission(p_household, 'expenses', 'create') then raise exception 'forbidden'; end if;
  if p_member <> auth.uid() and not public.has_permission(p_household, 'expenses', 'edit') then raise exception 'forbidden'; end if;
  if not public.is_expense_member(p_household, p_member) then raise exception 'invalid participants'; end if;
  if p_monthly_cents is null or p_monthly_cents < 0 or p_monthly_cents > 100000000 then raise exception 'invalid amount'; end if;
  if p_starts_on is null then raise exception 'invalid dates'; end if;
  insert into public.pot_plans (household_id, member_id, monthly_cents, starts_on)
  values (p_household, p_member, p_monthly_cents, date_trunc('month', p_starts_on)::date)
  on conflict (household_id, member_id) do update
    set monthly_cents = excluded.monthly_cents, starts_on = excluded.starts_on, updated_at = now();
  perform public.log_audit(p_household, 'pot.plan_set', 'pot_plan', p_member);
end;
$$;

-- Aportación extra o mes en que no se hizo la aportación fija.
create or replace function public.add_pot_movement(
  p_household uuid, p_member uuid, p_amount_cents bigint, p_kind text, p_on_date date, p_note text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null or not public.has_permission(p_household, 'expenses', 'create') then raise exception 'forbidden'; end if;
  if not public.is_expense_member(p_household, p_member) then raise exception 'invalid participants'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 100000000 then raise exception 'invalid amount'; end if;
  if p_kind not in ('extra', 'missed') then raise exception 'invalid input'; end if;
  if p_on_date is null then raise exception 'invalid dates'; end if;
  if v_note is not null and char_length(v_note) > 120 then raise exception 'invalid text'; end if;
  insert into public.pot_movements (household_id, member_id, amount_cents, kind, on_date, note, created_by)
  values (p_household, p_member, p_amount_cents, p_kind, p_on_date, v_note, auth.uid()) returning id into v_id;
  perform public.log_audit(p_household, 'pot.movement_added', 'pot_movement', v_id);
  return v_id;
end;
$$;

create or replace function public.delete_pot_movement(p_movement uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.pot_movements;
begin
  select * into m from public.pot_movements where id = p_movement for update;
  if not found or not public.has_permission(m.household_id, 'expenses', 'view')
     or not (m.created_by = auth.uid() or public.has_permission(m.household_id, 'expenses', 'edit')) then
    raise exception 'forbidden';
  end if;
  delete from public.pot_movements where id = p_movement;
  perform public.log_audit(m.household_id, 'pot.movement_deleted', 'pot_movement', p_movement);
end;
$$;

revoke all on function
  public.set_expense_paid_from(uuid, text),
  public.set_pot_plan(uuid, uuid, bigint, date),
  public.add_pot_movement(uuid, uuid, bigint, text, date, text),
  public.delete_pot_movement(uuid)
from public, anon;
grant execute on function
  public.set_expense_paid_from(uuid, text),
  public.set_pot_plan(uuid, uuid, bigint, date),
  public.add_pot_movement(uuid, uuid, bigint, text, date, text),
  public.delete_pot_movement(uuid)
to authenticated;

alter table public.pot_plans enable row level security;
alter table public.pot_movements enable row level security;
drop policy if exists pot_plans_select on public.pot_plans;
create policy pot_plans_select on public.pot_plans for select using (public.has_permission(household_id, 'expenses', 'view'));
drop policy if exists pot_movements_select on public.pot_movements;
create policy pot_movements_select on public.pot_movements for select using (public.has_permission(household_id, 'expenses', 'view'));

-- Regresión de 0043: al añadir el módulo «contracts», set_permission_override pasó a auditar
-- «permission.set» sin detalles. Vuelve a «permission.changed» con módulo, acción y valor, como en
-- 0002 (lo que esperan los tests de permisos y la pantalla de actividad).
create or replace function public.set_permission_override(
  p_household uuid, p_user uuid, p_module text, p_action text, p_allowed boolean
) returns void language plpgsql security definer set search_path = public as $$
declare v_target public.household_role;
begin
  v_target := public.assert_can_manage(p_household, p_user);
  if p_module not in ('calendar','tasks','shopping','expenses','income','contracts','health','documents','chat','members','settings')
     or p_action not in ('view','create','edit','confirm','share','download','admin') then
    raise exception 'invalid permission';
  end if;
  if p_module in ('members', 'settings') and p_action = 'admin' then raise exception 'not delegable'; end if;
  if v_target = 'caregiver_guest' and p_module in ('expenses', 'income', 'contracts', 'members', 'settings') then
    raise exception 'not allowed for caregivers';
  end if;

  if p_allowed is null then
    delete from public.member_permission_overrides
    where household_id = p_household and user_id = p_user and module = p_module and action = p_action;
  else
    insert into public.member_permission_overrides (household_id, user_id, module, action, allowed, created_by)
    values (p_household, p_user, p_module, p_action, p_allowed, auth.uid())
    on conflict (household_id, user_id, module, action) do update set allowed = excluded.allowed;
  end if;
  perform public.log_audit(p_household, 'permission.changed', 'member', p_user,
    jsonb_build_object('module', p_module, 'action', p_action, 'allowed', p_allowed));
end;
$$;
