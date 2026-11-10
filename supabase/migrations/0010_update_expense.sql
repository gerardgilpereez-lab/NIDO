-- Editar un gasto activo: mismo permiso que borrarlo (quien lo creó, o quien tenga "editar gastos").
-- El reparto se recalcula con la misma regla que al crear (el resto, a los primeros por uuid).
create function public.update_expense(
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
  if p_category not in ('food', 'home', 'bills', 'health', 'leisure', 'transport', 'kids', 'other') then raise exception 'invalid category'; end if;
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

revoke all on function public.update_expense(uuid, text, bigint, text, date, uuid, uuid[]) from public, anon;
grant execute on function public.update_expense(uuid, text, bigint, text, date, uuid, uuid[]) to authenticated;
