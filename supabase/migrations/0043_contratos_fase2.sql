-- Nido Economía · Fase 2 (MVP): fichas de contrato/seguro con periodicidad, vencimiento y
-- preaviso, vinculables a un documento ya subido. Pagar un contrato avanza su vencimiento y
-- puede anotar el gasto real (una sola vez, sin duplicar). Sin calendario económico ni OCR
-- todavía (ver docs/decisiones.md).

-- ---------------------------------------------------------------------------
-- 1. Nuevo módulo de permisos «contracts»: dato financiero, mismo trato que «income»
--    (privado por defecto salvo rol con acceso, nunca para cuidadores invitados).
-- ---------------------------------------------------------------------------
alter table public.role_permissions drop constraint if exists role_permissions_module_check;
alter table public.role_permissions add constraint role_permissions_module_check check (module in
  ('calendar','tasks','shopping','expenses','income','contracts','health','documents','chat','members','settings'));

alter table public.member_permission_overrides drop constraint if exists member_permission_overrides_module_check;
alter table public.member_permission_overrides add constraint member_permission_overrides_module_check check (module in
  ('calendar','tasks','shopping','expenses','income','contracts','health','documents','chat','members','settings'));

-- BEGIN contracts role_permissions seed (de `npm run gen:permissions`, filas de 'contracts')
insert into public.role_permissions (role, module, action) values
  ('owner', 'contracts', 'view'),
  ('owner', 'contracts', 'create'),
  ('owner', 'contracts', 'edit'),
  ('owner', 'contracts', 'confirm'),
  ('owner', 'contracts', 'share'),
  ('owner', 'contracts', 'download'),
  ('owner', 'contracts', 'admin'),
  ('administrator', 'contracts', 'view'),
  ('administrator', 'contracts', 'create'),
  ('administrator', 'contracts', 'edit'),
  ('administrator', 'contracts', 'confirm'),
  ('administrator', 'contracts', 'share'),
  ('administrator', 'contracts', 'download'),
  ('administrator', 'contracts', 'admin'),
  ('adult', 'contracts', 'view'),
  ('adult', 'contracts', 'create'),
  ('adult', 'contracts', 'edit'),
  ('adult', 'contracts', 'confirm'),
  ('adult', 'contracts', 'share'),
  ('adult', 'contracts', 'download');
-- END contracts role_permissions seed

create or replace function public.has_permission(hid uuid, p_module text, p_action text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  r public.household_role;
  o boolean;
begin
  r := public.current_member_role(hid);
  if r is null then return false; end if;

  if r = 'caregiver_guest' and p_module in ('expenses', 'income', 'contracts', 'members', 'settings') then return false; end if;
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
  perform public.log_audit(p_household, 'permission.set', 'member', p_user);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Contratos y seguros.
-- ---------------------------------------------------------------------------
create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  category text not null check (category in ('insurance', 'rent', 'mortgage', 'utility', 'subscription', 'other')),
  provider text check (provider is null or char_length(provider) <= 120),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000),
  frequency text not null default 'monthly' check (frequency in ('one_off', 'weekly', 'biweekly', 'monthly', 'yearly')),
  renews_on date not null,
  notice_days int check (notice_days is null or notice_days between 0 and 365),
  document_id uuid references public.documents (id) on delete set null,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index contracts_household_idx on public.contracts (household_id, renews_on);

create function public.create_contract(
  p_household uuid, p_name text, p_category text, p_provider text, p_amount_cents bigint,
  p_frequency text, p_renews_on date, p_notice_days int, p_document uuid
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text := trim(p_name); v_provider text := nullif(trim(coalesce(p_provider, '')), '');
begin
  if auth.uid() is null or not public.has_permission(p_household, 'contracts', 'create') then raise exception 'forbidden'; end if;
  if v_name is null or char_length(v_name) not between 1 and 120 then raise exception 'invalid text'; end if;
  if p_category not in ('insurance', 'rent', 'mortgage', 'utility', 'subscription', 'other') then raise exception 'invalid category'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 100000000 then raise exception 'invalid amount'; end if;
  if p_frequency not in ('one_off', 'weekly', 'biweekly', 'monthly', 'yearly') then raise exception 'invalid input'; end if;
  if p_renews_on is null then raise exception 'invalid dates'; end if;
  if p_document is not null and not exists (
    select 1 from public.documents where id = p_document and household_id = p_household and status = 'active'
  ) then raise exception 'invalid document'; end if;

  insert into public.contracts (household_id, name, category, provider, amount_cents, frequency, renews_on, notice_days, document_id, created_by)
  values (p_household, v_name, p_category, v_provider, p_amount_cents, p_frequency, p_renews_on, p_notice_days, p_document, auth.uid())
  returning id into v_id;
  perform public.log_audit(p_household, 'contract.created', 'contract', v_id);
  return v_id;
end;
$$;

create function public.update_contract(
  p_contract uuid, p_name text, p_category text, p_provider text, p_amount_cents bigint,
  p_frequency text, p_renews_on date, p_notice_days int, p_document uuid
) returns void language plpgsql security definer set search_path = public as $$
declare c public.contracts; v_name text := trim(p_name); v_provider text := nullif(trim(coalesce(p_provider, '')), '');
begin
  select * into c from public.contracts where id = p_contract for update;
  if not found or c.status <> 'active' or not public.has_permission(c.household_id, 'contracts', 'view')
     or not (c.created_by = auth.uid() or public.has_permission(c.household_id, 'contracts', 'edit')) then
    raise exception 'forbidden';
  end if;
  if v_name is null or char_length(v_name) not between 1 and 120 then raise exception 'invalid text'; end if;
  if p_category not in ('insurance', 'rent', 'mortgage', 'utility', 'subscription', 'other') then raise exception 'invalid category'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 100000000 then raise exception 'invalid amount'; end if;
  if p_frequency not in ('one_off', 'weekly', 'biweekly', 'monthly', 'yearly') then raise exception 'invalid input'; end if;
  if p_renews_on is null then raise exception 'invalid dates'; end if;
  if p_document is not null and not exists (
    select 1 from public.documents where id = p_document and household_id = c.household_id and status = 'active'
  ) then raise exception 'invalid document'; end if;

  update public.contracts set name = v_name, category = p_category, provider = v_provider, amount_cents = p_amount_cents,
    frequency = p_frequency, renews_on = p_renews_on, notice_days = p_notice_days, document_id = p_document
  where id = p_contract;
  perform public.log_audit(c.household_id, 'contract.updated', 'contract', p_contract);
end;
$$;

create function public.cancel_contract(p_contract uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.contracts;
begin
  select * into c from public.contracts where id = p_contract for update;
  if not found or not public.has_permission(c.household_id, 'contracts', 'view')
     or not (c.created_by = auth.uid() or public.has_permission(c.household_id, 'contracts', 'edit')) then
    raise exception 'forbidden';
  end if;
  update public.contracts set status = 'cancelled' where id = p_contract;
  perform public.log_audit(c.household_id, 'contract.cancelled', 'contract', p_contract);
end;
$$;

-- Confirma el pago: avanza el vencimiento al siguiente periodo (o, si es puntual, lo cancela
-- porque ya no vuelve a cobrarse) y, si se pide, anota el gasto real una única vez —
-- el contrato no vuelve a generar ese mismo cargo hasta la siguiente vez que se confirme.
create function public.pay_contract(p_contract uuid, p_record_expense boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  c public.contracts; v_expense_category text; v_users uuid[]; v_n int; v_base bigint; v_rem int; v_i int := 0; u uuid; v_expense_id uuid;
begin
  select * into c from public.contracts where id = p_contract for update;
  if not found or c.status <> 'active' or not public.has_permission(c.household_id, 'contracts', 'confirm') then
    raise exception 'forbidden';
  end if;

  if p_record_expense then
    v_expense_category := case c.category
      when 'rent' then 'rent' when 'mortgage' then 'home'
      when 'insurance' then 'bills' when 'utility' then 'bills'
      else 'other' end;
    select coalesce(array_agg(user_id order by user_id), '{}') into v_users from public.household_members
      where household_id = c.household_id and status = 'active' and role in ('owner', 'administrator', 'adult');
    v_n := coalesce(array_length(v_users, 1), 0);
    if v_n = 0 then v_users := array[auth.uid()]; v_n := 1; end if;

    insert into public.expenses (household_id, description, amount_cents, category, spent_on, paid_by, created_by, scope, kind)
    values (c.household_id, c.name, c.amount_cents, v_expense_category, current_date, auth.uid(), auth.uid(), 'shared', 'fixed')
    returning id into v_expense_id;
    v_base := c.amount_cents / v_n; v_rem := (c.amount_cents % v_n)::int;
    foreach u in array v_users loop
      v_i := v_i + 1;
      insert into public.expense_shares (expense_id, user_id, share_cents)
      values (v_expense_id, u, v_base + case when v_i <= v_rem then 1 else 0 end);
    end loop;
  end if;

  if c.frequency = 'one_off' then
    update public.contracts set status = 'cancelled' where id = p_contract;
  else
    update public.contracts set renews_on = case c.frequency
      when 'weekly' then c.renews_on + 7
      when 'biweekly' then c.renews_on + 14
      when 'monthly' then (c.renews_on + interval '1 month')::date
      when 'yearly' then (c.renews_on + interval '1 year')::date
      end
    where id = p_contract;
  end if;
  perform public.log_audit(c.household_id, 'contract.paid', 'contract', p_contract);
end;
$$;

revoke all on function
  public.create_contract(uuid, text, text, text, bigint, text, date, int, uuid),
  public.update_contract(uuid, text, text, text, bigint, text, date, int, uuid),
  public.cancel_contract(uuid),
  public.pay_contract(uuid, boolean)
from public, anon;
grant execute on function
  public.create_contract(uuid, text, text, text, bigint, text, date, int, uuid),
  public.update_contract(uuid, text, text, text, bigint, text, date, int, uuid),
  public.cancel_contract(uuid),
  public.pay_contract(uuid, boolean)
to authenticated;

alter table public.contracts enable row level security;
create policy contracts_select on public.contracts for select using (public.has_permission(household_id, 'contracts', 'view'));
