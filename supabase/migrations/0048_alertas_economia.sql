-- Nido Economía · Fase 5: alertas inteligentes configurables y presupuesto mensual.
-- Una fila por hogar. Lectura con permiso de gastos «view»; la escritura solo por la función
-- (permiso de gastos «create»: adultos y administración; nunca cuidadores invitados).

create table if not exists public.expense_alert_settings (
  household_id uuid primary key references public.households (id) on delete cascade,
  monthly_budget_cents bigint check (monthly_budget_cents is null or monthly_budget_cents > 0),
  alert_deficit boolean not null default true,
  alert_category_pct integer check (alert_category_pct is null or alert_category_pct between 5 and 500),
  alert_budget_pct integer check (alert_budget_pct is null or alert_budget_pct between 10 and 100),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.expense_alert_settings enable row level security;
create policy expense_alert_settings_select on public.expense_alert_settings for select
  using (public.has_permission(household_id, 'expenses', 'view'));

create or replace function public.set_alert_settings(
  p_household uuid, p_budget_cents bigint, p_alert_deficit boolean, p_category_pct integer, p_budget_pct integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_permission(p_household, 'expenses', 'create') then raise exception 'forbidden'; end if;
  if (p_budget_cents is not null and (p_budget_cents <= 0 or p_budget_cents > 100000000000))
     or (p_category_pct is not null and p_category_pct not between 5 and 500)
     or (p_budget_pct is not null and p_budget_pct not between 10 and 100) then
    raise exception 'invalid';
  end if;
  insert into public.expense_alert_settings (household_id, monthly_budget_cents, alert_deficit, alert_category_pct, alert_budget_pct, updated_by, updated_at)
  values (p_household, p_budget_cents, coalesce(p_alert_deficit, true), p_category_pct, p_budget_pct, auth.uid(), now())
  on conflict (household_id) do update set monthly_budget_cents = excluded.monthly_budget_cents,
    alert_deficit = excluded.alert_deficit, alert_category_pct = excluded.alert_category_pct,
    alert_budget_pct = excluded.alert_budget_pct, updated_by = excluded.updated_by, updated_at = now();
  perform public.log_audit(p_household, 'expenses.alert_settings', 'expense_alert_settings', p_household,
    jsonb_build_object('budget', p_budget_cents is not null, 'deficit', p_alert_deficit));
end $$;
revoke all on function public.set_alert_settings(uuid, bigint, boolean, integer, integer) from public, anon;
grant execute on function public.set_alert_settings(uuid, bigint, boolean, integer, integer) to authenticated;
