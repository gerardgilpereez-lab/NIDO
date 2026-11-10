-- Fase 4: gastos compartidos. Importes en céntimos (enteros). Solo lectura por RLS; escritura vía funciones.
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  description text not null check (char_length(description) between 1 and 120),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000),
  category text not null default 'other' check (category in ('food', 'home', 'bills', 'health', 'leisure', 'transport', 'kids', 'other')),
  spent_on date not null,
  paid_by uuid not null references public.profiles (id),
  status text not null default 'active' check (status in ('active', 'deleted')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index expenses_household_idx on public.expenses (household_id, spent_on desc);

create table public.expense_shares (
  expense_id uuid not null references public.expenses (id) on delete cascade,
  user_id uuid not null references public.profiles (id),
  share_cents bigint not null check (share_cents >= 0),
  primary key (expense_id, user_id)
);

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  from_user uuid not null references public.profiles (id),
  to_user uuid not null references public.profiles (id),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000),
  settled_on date not null default current_date,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (from_user <> to_user)
);
create index settlements_household_idx on public.settlements (household_id);

create function public.is_expense_member(hid uuid, uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = hid and m.user_id = uid and m.status = 'active'
      and (m.expires_at is null or m.expires_at > now())
      and m.role in ('owner', 'administrator', 'adult')
  );
$$;

create function public.create_expense(
  p_household uuid, p_description text, p_amount_cents bigint, p_category text,
  p_spent_on date, p_paid_by uuid, p_participants uuid[]
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_desc text := trim(p_description); v_users uuid[]; v_n int; v_base bigint; v_rem int; v_i int := 0; u uuid;
begin
  if auth.uid() is null or not public.has_permission(p_household, 'expenses', 'create') then raise exception 'forbidden'; end if;
  if v_desc is null or char_length(v_desc) not between 1 and 120 then raise exception 'invalid text'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 100000000 then raise exception 'invalid amount'; end if;
  if p_category not in ('food', 'home', 'bills', 'health', 'leisure', 'transport', 'kids', 'other') then raise exception 'invalid category'; end if;
  if p_spent_on is null or p_spent_on > current_date + 1 then raise exception 'invalid dates'; end if;
  if not public.is_expense_member(p_household, p_paid_by) then raise exception 'invalid participants'; end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_users from unnest(coalesce(p_participants, '{}'::uuid[])) as x;
  v_n := coalesce(array_length(v_users, 1), 0);
  if v_n = 0 then raise exception 'invalid participants'; end if;
  foreach u in array v_users loop
    if not public.is_expense_member(p_household, u) then raise exception 'invalid participants'; end if;
  end loop;

  insert into public.expenses (household_id, description, amount_cents, category, spent_on, paid_by, created_by)
  values (p_household, v_desc, p_amount_cents, p_category, p_spent_on, p_paid_by, auth.uid()) returning id into v_id;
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

create function public.delete_expense(p_expense uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e public.expenses;
begin
  select * into e from public.expenses where id = p_expense for update;
  if not found or e.status <> 'active' or not public.has_permission(e.household_id, 'expenses', 'view')
     or not (e.created_by = auth.uid() or public.has_permission(e.household_id, 'expenses', 'edit')) then
    raise exception 'forbidden';
  end if;
  update public.expenses set status = 'deleted' where id = p_expense;
  perform public.log_audit(e.household_id, 'expense.deleted', 'expense', p_expense);
end;
$$;

create function public.create_settlement(p_household uuid, p_from uuid, p_to uuid, p_amount_cents bigint)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null or not public.has_permission(p_household, 'expenses', 'create') then raise exception 'forbidden'; end if;
  if p_from = p_to or auth.uid() not in (p_from, p_to)
     or not public.is_expense_member(p_household, p_from) or not public.is_expense_member(p_household, p_to) then
    raise exception 'invalid participants';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 100000000 then raise exception 'invalid amount'; end if;
  insert into public.settlements (household_id, from_user, to_user, amount_cents, created_by)
  values (p_household, p_from, p_to, p_amount_cents, auth.uid()) returning id into v_id;
  perform public.log_audit(p_household, 'settlement.created', 'settlement', v_id);
  perform public.notify(p_household, case when auth.uid() = p_from then p_to else p_from end, 'settlement.created', v_id);
  return v_id;
end;
$$;

revoke all on function public.is_expense_member(uuid, uuid) from public, anon, authenticated;
revoke all on function
  public.create_expense(uuid, text, bigint, text, date, uuid, uuid[]), public.delete_expense(uuid),
  public.create_settlement(uuid, uuid, uuid, bigint)
from public, anon;
grant execute on function
  public.create_expense(uuid, text, bigint, text, date, uuid, uuid[]), public.delete_expense(uuid),
  public.create_settlement(uuid, uuid, uuid, bigint)
to authenticated;

alter table public.expenses enable row level security;
alter table public.expense_shares enable row level security;
alter table public.settlements enable row level security;
create policy expenses_select on public.expenses for select using (public.has_permission(household_id, 'expenses', 'view'));
create policy expense_shares_select on public.expense_shares for select
  using (exists (select 1 from public.expenses e where e.id = expense_id));
create policy settlements_select on public.settlements for select using (public.has_permission(household_id, 'expenses', 'view'));
