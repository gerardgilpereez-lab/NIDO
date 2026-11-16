-- Añade la categoría «Alquiler» a Gastos: el gasto compartido más habitual en un piso
-- compartido (y también en muchas familias), que hasta ahora solo cabía, mal, dentro de «Facturas».

alter table public.expenses drop constraint if exists expenses_category_check;
alter table public.expenses add constraint expenses_category_check
  check (category in ('food', 'home', 'bills', 'rent', 'health', 'leisure', 'transport', 'kids', 'other'));

create or replace function public.create_expense(
  p_household uuid, p_description text, p_amount_cents bigint, p_category text,
  p_spent_on date, p_paid_by uuid, p_participants uuid[]
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_desc text := trim(p_description); v_users uuid[]; v_n int; v_base bigint; v_rem int; v_i int := 0; u uuid;
begin
  if auth.uid() is null or not public.has_permission(p_household, 'expenses', 'create') then raise exception 'forbidden'; end if;
  if v_desc is null or char_length(v_desc) not between 1 and 120 then raise exception 'invalid text'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 100000000 then raise exception 'invalid amount'; end if;
  if p_category not in ('food', 'home', 'bills', 'rent', 'health', 'leisure', 'transport', 'kids', 'other') then raise exception 'invalid category'; end if;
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

create or replace function public.update_expense(
  p_expense uuid, p_description text, p_amount_cents bigint, p_category text,
  p_spent_on date, p_paid_by uuid, p_participants uuid[]
) returns void language plpgsql security definer set search_path = public as $$
declare
  e public.expenses; v_desc text := trim(p_description); v_users uuid[]; v_n int; v_base bigint; v_rem int; v_i int := 0; u uuid;
begin
  select * into e from public.expenses where id = p_expense for update;
  if not found or e.status <> 'active' or not public.has_permission(e.household_id, 'expenses', 'view')
     or not (e.created_by = auth.uid() or public.has_permission(e.household_id, 'expenses', 'edit')) then
    raise exception 'forbidden';
  end if;
  if v_desc is null or char_length(v_desc) not between 1 and 120 then raise exception 'invalid text'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 100000000 then raise exception 'invalid amount'; end if;
  if p_category not in ('food', 'home', 'bills', 'rent', 'health', 'leisure', 'transport', 'kids', 'other') then raise exception 'invalid category'; end if;
  if p_spent_on is null or p_spent_on > current_date + 1 then raise exception 'invalid dates'; end if;
  if not public.is_expense_member(e.household_id, p_paid_by) then raise exception 'invalid participants'; end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_users from unnest(coalesce(p_participants, '{}'::uuid[])) as x;
  v_n := coalesce(array_length(v_users, 1), 0);
  if v_n = 0 then raise exception 'invalid participants'; end if;
  foreach u in array v_users loop
    if not public.is_expense_member(e.household_id, u) then raise exception 'invalid participants'; end if;
  end loop;

  update public.expenses set description = v_desc, amount_cents = p_amount_cents, category = p_category,
    spent_on = p_spent_on, paid_by = p_paid_by where id = p_expense;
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
