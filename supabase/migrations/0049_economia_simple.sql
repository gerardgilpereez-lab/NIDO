-- Nido Economía simple: sueldo, gastos fijos y reparto recomendado (ahorro, ocio, colchón).
-- Dos planes: el personal (solo lo ve su dueño) y el del hogar (aportaciones de cada miembro y
-- gastos fijos de la casa). Las escrituras van solo por funciones; la lectura por RLS.

create table if not exists public.budget_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  scope text not null check (scope in ('personal', 'household')),
  kind text not null check (kind in ('income', 'fixed')),
  owner_id uuid references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (scope = 'household' or owner_id is not null),
  check (scope = 'personal' or kind = 'fixed' or owner_id is not null)
);
create index if not exists budget_items_household_idx on public.budget_items (household_id, scope);

create table if not exists public.budget_plans (
  household_id uuid not null references public.households (id) on delete cascade,
  scope text not null check (scope in ('personal', 'household')),
  owner_key uuid not null, -- el usuario (plan personal) o el propio hogar (plan del hogar)
  method text not null default 'classic' check (method in ('classic', 'custom', 'manual')),
  needs_pct integer not null default 50 check (needs_pct between 0 and 100),
  wants_pct integer not null default 30 check (wants_pct between 0 and 100),
  savings_pct integer not null default 10 check (savings_pct between 0 and 100),
  cushion_pct integer not null default 10 check (cushion_pct between 0 and 100),
  cushion_months integer not null default 3 check (cushion_months between 1 and 24),
  cushion_saved_cents bigint not null default 0 check (cushion_saved_cents >= 0 and cushion_saved_cents <= 100000000000),
  daily_cents bigint not null default 0 check (daily_cents >= 0 and daily_cents <= 100000000),
  updated_at timestamptz not null default now(),
  primary key (household_id, scope, owner_key)
);

alter table public.budget_items enable row level security;
alter table public.budget_plans enable row level security;

create policy budget_items_select on public.budget_items for select using (
  (scope = 'personal' and owner_id = auth.uid() and public.has_permission(household_id, 'income', 'view'))
  or (scope = 'household' and public.has_permission(household_id, 'expenses', 'view')));
create policy budget_plans_select on public.budget_plans for select using (
  (scope = 'personal' and owner_key = auth.uid() and public.has_permission(household_id, 'income', 'view'))
  or (scope = 'household' and public.has_permission(household_id, 'expenses', 'view')));

create or replace function public.save_budget_item(
  p_household uuid, p_id uuid, p_scope text, p_kind text, p_name text, p_amount bigint, p_owner uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_owner uuid; v_name text := trim(coalesce(p_name, ''));
begin
  if p_scope not in ('personal', 'household') or p_kind not in ('income', 'fixed') then raise exception 'invalid'; end if;
  if char_length(v_name) not between 1 and 80 or p_amount is null or p_amount <= 0 or p_amount > 100000000 then raise exception 'invalid'; end if;
  if p_scope = 'personal' then
    if not public.has_permission(p_household, 'income', 'create') then raise exception 'forbidden'; end if;
    v_owner := auth.uid();
  else
    if not public.has_permission(p_household, 'expenses', 'create') then raise exception 'forbidden'; end if;
    v_owner := case when p_kind = 'income' then p_owner else null end;
    if p_kind = 'income' and not exists (
      select 1 from public.household_members m where m.household_id = p_household and m.user_id = v_owner and m.status = 'active'
        and public.has_permission(p_household, 'expenses', 'view')) then raise exception 'invalid'; end if;
  end if;
  if p_id is null then
    insert into public.budget_items (household_id, scope, kind, owner_id, name, amount_cents)
    values (p_household, p_scope, p_kind, v_owner, v_name, p_amount) returning id into v_id;
  else
    update public.budget_items set name = v_name, amount_cents = p_amount, owner_id = v_owner, updated_at = now()
     where id = p_id and household_id = p_household and scope = p_scope and kind = p_kind
       and (scope = 'household' or owner_id = auth.uid())
    returning id into v_id;
    if v_id is null then raise exception 'forbidden'; end if;
  end if;
  perform public.log_audit(p_household, 'budget.item_saved', 'budget_item', v_id, jsonb_build_object('scope', p_scope, 'kind', p_kind));
  return v_id;
end $$;

create or replace function public.delete_budget_item(p_item uuid)
returns void language plpgsql security definer set search_path = public as $$
declare i public.budget_items;
begin
  select * into i from public.budget_items where id = p_item;
  if not found then raise exception 'forbidden'; end if;
  if i.scope = 'personal' then
    if i.owner_id is distinct from auth.uid() or not public.has_permission(i.household_id, 'income', 'create') then raise exception 'forbidden'; end if;
  elsif not public.has_permission(i.household_id, 'expenses', 'create') then raise exception 'forbidden'; end if;
  delete from public.budget_items where id = p_item;
  perform public.log_audit(i.household_id, 'budget.item_deleted', 'budget_item', p_item, jsonb_build_object('scope', i.scope));
end $$;

create or replace function public.save_budget_plan(
  p_household uuid, p_scope text, p_method text, p_needs integer, p_wants integer, p_savings integer, p_cushion integer,
  p_months integer, p_saved bigint, p_daily bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_key uuid;
begin
  if p_scope not in ('personal', 'household') or p_method not in ('classic', 'custom', 'manual') then raise exception 'invalid'; end if;
  if least(p_needs, p_wants, p_savings, p_cushion) < 0 or greatest(p_needs, p_wants, p_savings, p_cushion) > 100
     or p_months not between 1 and 24 or p_saved < 0 or p_saved > 100000000000 or p_daily < 0 or p_daily > 100000000 then raise exception 'invalid'; end if;
  if p_method = 'manual' and p_needs + p_wants + p_savings + p_cushion <> 100 then raise exception 'invalid'; end if;
  if p_scope = 'personal' then
    if not public.has_permission(p_household, 'income', 'create') then raise exception 'forbidden'; end if;
    v_key := auth.uid();
  else
    if not public.has_permission(p_household, 'expenses', 'create') then raise exception 'forbidden'; end if;
    v_key := p_household;
  end if;
  insert into public.budget_plans (household_id, scope, owner_key, method, needs_pct, wants_pct, savings_pct, cushion_pct, cushion_months, cushion_saved_cents, daily_cents, updated_at)
  values (p_household, p_scope, v_key, p_method, p_needs, p_wants, p_savings, p_cushion, p_months, p_saved, p_daily, now())
  on conflict (household_id, scope, owner_key) do update set method = excluded.method, needs_pct = excluded.needs_pct,
    wants_pct = excluded.wants_pct, savings_pct = excluded.savings_pct, cushion_pct = excluded.cushion_pct,
    cushion_months = excluded.cushion_months, cushion_saved_cents = excluded.cushion_saved_cents, daily_cents = excluded.daily_cents, updated_at = now();
  perform public.log_audit(p_household, 'budget.plan_saved', 'budget_plan', v_key, jsonb_build_object('scope', p_scope, 'method', p_method));
end $$;

revoke all on function public.save_budget_item(uuid, uuid, text, text, text, bigint, uuid) from public, anon;
revoke all on function public.delete_budget_item(uuid) from public, anon;
revoke all on function public.save_budget_plan(uuid, text, text, integer, integer, integer, integer, integer, bigint, bigint) from public, anon;
grant execute on function public.save_budget_item(uuid, uuid, text, text, text, bigint, uuid) to authenticated;
grant execute on function public.delete_budget_item(uuid) to authenticated;
grant execute on function public.save_budget_plan(uuid, text, text, integer, integer, integer, integer, integer, bigint, bigint) to authenticated;
