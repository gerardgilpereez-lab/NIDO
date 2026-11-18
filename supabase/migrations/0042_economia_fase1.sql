-- Nido Economía · Fase 1 (MVP): ingresos, y ampliar gastos con ámbito personal/compartido
-- y tipo puntual/fijo. Ver docs/decisiones.md y el plan guardado en el proyecto.
-- No se toca el modelo de reparto/saldos existente de «expenses»: solo se añaden columnas.

-- ---------------------------------------------------------------------------
-- 1. Nuevo módulo de permisos «income» (ingresos): mismo trato que «expenses»
--    (dato financiero privado por defecto; nunca para cuidadores invitados).
-- ---------------------------------------------------------------------------
alter table public.role_permissions drop constraint if exists role_permissions_module_check;
alter table public.role_permissions add constraint role_permissions_module_check check (module in
  ('calendar','tasks','shopping','expenses','income','health','documents','chat','members','settings'));

alter table public.member_permission_overrides drop constraint if exists member_permission_overrides_module_check;
alter table public.member_permission_overrides add constraint member_permission_overrides_module_check check (module in
  ('calendar','tasks','shopping','expenses','income','health','documents','chat','members','settings'));

-- BEGIN income role_permissions seed (de `npm run gen:permissions`, filas de 'income')
insert into public.role_permissions (role, module, action) values
  ('owner', 'income', 'view'),
  ('owner', 'income', 'create'),
  ('owner', 'income', 'edit'),
  ('owner', 'income', 'confirm'),
  ('owner', 'income', 'share'),
  ('owner', 'income', 'download'),
  ('owner', 'income', 'admin'),
  ('administrator', 'income', 'view'),
  ('administrator', 'income', 'create'),
  ('administrator', 'income', 'edit'),
  ('administrator', 'income', 'confirm'),
  ('administrator', 'income', 'share'),
  ('administrator', 'income', 'download'),
  ('administrator', 'income', 'admin'),
  ('adult', 'income', 'view'),
  ('adult', 'income', 'create'),
  ('adult', 'income', 'edit'),
  ('adult', 'income', 'confirm'),
  ('adult', 'income', 'share'),
  ('adult', 'income', 'download');
-- END income role_permissions seed

create or replace function public.has_permission(hid uuid, p_module text, p_action text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  r public.household_role;
  o boolean;
begin
  r := public.current_member_role(hid);
  if r is null then return false; end if;

  -- Reglas duras: no se pueden saltar con permisos extra.
  if r = 'caregiver_guest' and p_module in ('expenses', 'income', 'members', 'settings') then return false; end if;
  if p_module in ('members', 'settings') and p_action = 'admin' and r not in ('owner', 'administrator') then
    return false;
  end if;

  select allowed into o from public.member_permission_overrides
  where household_id = hid and user_id = auth.uid() and module = p_module and action = p_action;
  if o is not null and r <> 'owner' then return o; end if;
  return exists (select 1 from public.role_permissions where role = r and module = p_module and action = p_action);
end;
$$;

create or replace function public.set_permission_override(
  p_household uuid, p_user uuid, p_module text, p_action text, p_allowed boolean
) returns void language plpgsql security definer set search_path = public as $$
declare v_target public.household_role;
begin
  v_target := public.assert_can_manage(p_household, p_user);
  if p_module not in ('calendar','tasks','shopping','expenses','income','health','documents','chat','members','settings')
     or p_action not in ('view','create','edit','confirm','share','download','admin') then
    raise exception 'invalid permission';
  end if;
  if p_module in ('members', 'settings') and p_action = 'admin' then raise exception 'not delegable'; end if;
  if v_target = 'caregiver_guest' and p_module in ('expenses', 'income', 'members', 'settings') then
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
  perform public.log_audit(p_household, 'permission.set', 'member', p_user);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Gastos: ámbito (personal/compartido) y tipo (puntual/fijo recurrente).
--    Un gasto personal nunca es visible para el resto del hogar (RLS más abajo).
-- ---------------------------------------------------------------------------
alter table public.expenses add column if not exists scope text not null default 'shared' check (scope in ('shared', 'personal'));
alter table public.expenses add column if not exists kind text not null default 'one_off' check (kind in ('one_off', 'fixed'));

drop policy if exists expenses_select on public.expenses;
create policy expenses_select on public.expenses for select using (
  public.has_permission(household_id, 'expenses', 'view')
  and (scope = 'shared' or paid_by = auth.uid() or created_by = auth.uid())
);

create or replace function public.create_expense(
  p_household uuid, p_description text, p_amount_cents bigint, p_category text,
  p_spent_on date, p_paid_by uuid, p_participants uuid[], p_scope text default 'shared', p_kind text default 'one_off'
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_desc text := trim(p_description); v_users uuid[]; v_n int; v_base bigint; v_rem int; v_i int := 0; u uuid;
  v_scope text := coalesce(p_scope, 'shared'); v_kind text := coalesce(p_kind, 'one_off'); v_paid_by uuid := p_paid_by;
begin
  if auth.uid() is null or not public.has_permission(p_household, 'expenses', 'create') then raise exception 'forbidden'; end if;
  if v_desc is null or char_length(v_desc) not between 1 and 120 then raise exception 'invalid text'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 100000000 then raise exception 'invalid amount'; end if;
  if p_category not in ('food', 'home', 'bills', 'rent', 'health', 'leisure', 'transport', 'kids', 'other') then raise exception 'invalid category'; end if;
  if v_scope not in ('shared', 'personal') or v_kind not in ('one_off', 'fixed') then raise exception 'invalid input'; end if;
  if p_spent_on is null or p_spent_on > current_date + 1 then raise exception 'invalid dates'; end if;
  -- Un gasto personal es siempre tuyo y solo tuyo: ignora quién mandó el formulario.
  if v_scope = 'personal' then v_paid_by := auth.uid(); end if;
  if not public.is_expense_member(p_household, v_paid_by) then raise exception 'invalid participants'; end if;

  if v_scope = 'personal' then
    v_users := array[auth.uid()];
  else
    select coalesce(array_agg(distinct x order by x), '{}') into v_users from unnest(coalesce(p_participants, '{}'::uuid[])) as x;
  end if;
  v_n := coalesce(array_length(v_users, 1), 0);
  if v_n = 0 then raise exception 'invalid participants'; end if;
  foreach u in array v_users loop
    if not public.is_expense_member(p_household, u) then raise exception 'invalid participants'; end if;
  end loop;

  insert into public.expenses (household_id, description, amount_cents, category, spent_on, paid_by, created_by, scope, kind)
  values (p_household, v_desc, p_amount_cents, p_category, p_spent_on, v_paid_by, auth.uid(), v_scope, v_kind) returning id into v_id;
  v_base := p_amount_cents / v_n; v_rem := (p_amount_cents % v_n)::int;
  foreach u in array v_users loop
    v_i := v_i + 1;
    insert into public.expense_shares (expense_id, user_id, share_cents)
    values (v_id, u, v_base + case when v_i <= v_rem then 1 else 0 end);
  end loop;
  perform public.log_audit(p_household, 'expense.created', 'expense', v_id);
  return v_id;
end;
$$;

create or replace function public.update_expense(
  p_expense uuid, p_description text, p_amount_cents bigint, p_category text,
  p_spent_on date, p_paid_by uuid, p_participants uuid[], p_scope text default 'shared', p_kind text default 'one_off'
) returns void language plpgsql security definer set search_path = public as $$
declare
  e public.expenses; v_desc text := trim(p_description); v_users uuid[]; v_n int; v_base bigint; v_rem int; v_i int := 0; u uuid;
  v_scope text := coalesce(p_scope, 'shared'); v_kind text := coalesce(p_kind, 'one_off'); v_paid_by uuid := p_paid_by;
begin
  select * into e from public.expenses where id = p_expense for update;
  if not found or e.status <> 'active' or not public.has_permission(e.household_id, 'expenses', 'view')
     or not (e.created_by = auth.uid() or public.has_permission(e.household_id, 'expenses', 'edit')) then
    raise exception 'forbidden';
  end if;
  if v_desc is null or char_length(v_desc) not between 1 and 120 then raise exception 'invalid text'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 100000000 then raise exception 'invalid amount'; end if;
  if p_category not in ('food', 'home', 'bills', 'rent', 'health', 'leisure', 'transport', 'kids', 'other') then raise exception 'invalid category'; end if;
  if v_scope not in ('shared', 'personal') or v_kind not in ('one_off', 'fixed') then raise exception 'invalid input'; end if;
  if p_spent_on is null or p_spent_on > current_date + 1 then raise exception 'invalid dates'; end if;
  if v_scope = 'personal' then v_paid_by := e.created_by; end if;
  if not public.is_expense_member(e.household_id, v_paid_by) then raise exception 'invalid participants'; end if;

  if v_scope = 'personal' then
    v_users := array[e.created_by];
  else
    select coalesce(array_agg(distinct x order by x), '{}') into v_users from unnest(coalesce(p_participants, '{}'::uuid[])) as x;
  end if;
  v_n := coalesce(array_length(v_users, 1), 0);
  if v_n = 0 then raise exception 'invalid participants'; end if;
  foreach u in array v_users loop
    if not public.is_expense_member(e.household_id, u) then raise exception 'invalid participants'; end if;
  end loop;

  update public.expenses set description = v_desc, amount_cents = p_amount_cents, category = p_category,
    spent_on = p_spent_on, paid_by = v_paid_by, scope = v_scope, kind = v_kind where id = p_expense;
  delete from public.expense_shares where expense_id = p_expense;
  v_base := p_amount_cents / v_n; v_rem := (p_amount_cents % v_n)::int;
  foreach u in array v_users loop
    v_i := v_i + 1;
    insert into public.expense_shares (expense_id, user_id, share_cents)
    values (p_expense, u, v_base + case when v_i <= v_rem then 1 else 0 end);
  end loop;
  perform public.log_audit(e.household_id, 'expense.updated', 'expense', p_expense);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Ingresos (nóminas y otros): privados por defecto (titular elige compartir).
-- ---------------------------------------------------------------------------
create table public.incomes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  name text not null check (char_length(name) between 1 and 120),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000),
  scope text not null default 'personal' check (scope in ('shared', 'personal')),
  frequency text not null default 'monthly' check (frequency in ('one_off', 'weekly', 'biweekly', 'monthly', 'yearly')),
  expected_on date not null,
  status text not null default 'previsto' check (status in ('previsto', 'recibido', 'cancelado')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index incomes_household_idx on public.incomes (household_id, expected_on desc);

create function public.create_income(
  p_household uuid, p_owner uuid, p_name text, p_amount_cents bigint,
  p_scope text, p_frequency text, p_expected_on date
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_name text := trim(p_name); v_scope text := coalesce(p_scope, 'personal'); v_owner uuid := p_owner;
begin
  if auth.uid() is null or not public.has_permission(p_household, 'income', 'create') then raise exception 'forbidden'; end if;
  if v_name is null or char_length(v_name) not between 1 and 120 then raise exception 'invalid text'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 100000000 then raise exception 'invalid amount'; end if;
  if v_scope not in ('shared', 'personal') then raise exception 'invalid input'; end if;
  if p_frequency not in ('one_off', 'weekly', 'biweekly', 'monthly', 'yearly') then raise exception 'invalid input'; end if;
  if p_expected_on is null then raise exception 'invalid dates'; end if;
  if v_scope = 'personal' then v_owner := auth.uid(); end if;
  if not public.is_expense_member(p_household, v_owner) then raise exception 'invalid owner'; end if;

  insert into public.incomes (household_id, owner_id, name, amount_cents, scope, frequency, expected_on, created_by)
  values (p_household, v_owner, v_name, p_amount_cents, v_scope, p_frequency, p_expected_on, auth.uid()) returning id into v_id;
  perform public.log_audit(p_household, 'income.created', 'income', v_id);
  return v_id;
end;
$$;

create function public.update_income(
  p_income uuid, p_name text, p_amount_cents bigint, p_scope text, p_frequency text, p_expected_on date
) returns void language plpgsql security definer set search_path = public as $$
declare i public.incomes; v_name text := trim(p_name); v_scope text := coalesce(p_scope, 'personal');
begin
  select * into i from public.incomes where id = p_income for update;
  if not found or i.status = 'cancelado' or not public.has_permission(i.household_id, 'income', 'view')
     or not (i.created_by = auth.uid() or i.owner_id = auth.uid() or public.has_permission(i.household_id, 'income', 'edit')) then
    raise exception 'forbidden';
  end if;
  if v_name is null or char_length(v_name) not between 1 and 120 then raise exception 'invalid text'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 100000000 then raise exception 'invalid amount'; end if;
  if v_scope not in ('shared', 'personal') then raise exception 'invalid input'; end if;
  if p_frequency not in ('one_off', 'weekly', 'biweekly', 'monthly', 'yearly') then raise exception 'invalid input'; end if;
  if p_expected_on is null then raise exception 'invalid dates'; end if;

  update public.incomes set name = v_name, amount_cents = p_amount_cents, scope = v_scope,
    frequency = p_frequency, expected_on = p_expected_on
  where id = p_income;
  perform public.log_audit(i.household_id, 'income.updated', 'income', p_income);
end;
$$;

create function public.set_income_status(p_income uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare i public.incomes;
begin
  select * into i from public.incomes where id = p_income for update;
  if not found or not public.has_permission(i.household_id, 'income', 'view')
     or not (i.created_by = auth.uid() or i.owner_id = auth.uid() or public.has_permission(i.household_id, 'income', 'edit')) then
    raise exception 'forbidden';
  end if;
  if p_status not in ('previsto', 'recibido', 'cancelado') then raise exception 'invalid input'; end if;
  update public.incomes set status = p_status where id = p_income;
  perform public.log_audit(i.household_id, 'income.status', 'income', p_income);
end;
$$;

revoke all on function
  public.create_income(uuid, uuid, text, bigint, text, text, date),
  public.update_income(uuid, text, bigint, text, text, date),
  public.set_income_status(uuid, text)
from public, anon;
grant execute on function
  public.create_income(uuid, uuid, text, bigint, text, text, date),
  public.update_income(uuid, text, bigint, text, text, date),
  public.set_income_status(uuid, text)
to authenticated;

alter table public.incomes enable row level security;
create policy incomes_select on public.incomes for select using (
  public.has_permission(household_id, 'income', 'view')
  and (scope = 'shared' or owner_id = auth.uid() or created_by = auth.uid())
);
