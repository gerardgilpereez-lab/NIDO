-- Nido Economía · Fase 3 (MVP): reparto proporcional/personalizado en gastos compartidos.
-- Las vistas personal/hogar/global de la Fase 3 se resuelven en la pantalla (filtran lo que
-- ya trae `scope`, sin tocar la base de datos) — ver docs/decisiones.md.

create or replace function public.create_expense(
  p_household uuid, p_description text, p_amount_cents bigint, p_category text,
  p_spent_on date, p_paid_by uuid, p_participants uuid[], p_scope text default 'shared', p_kind text default 'one_off',
  p_split_mode text default 'equal', p_shares_cents bigint[] default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_desc text := trim(p_description); v_users uuid[]; v_n int; v_base bigint; v_rem int; v_i int := 0; u uuid;
  v_scope text := coalesce(p_scope, 'shared'); v_kind text := coalesce(p_kind, 'one_off'); v_paid_by uuid := p_paid_by;
  v_mode text := coalesce(p_split_mode, 'equal'); v_sum bigint;
begin
  if auth.uid() is null or not public.has_permission(p_household, 'expenses', 'create') then raise exception 'forbidden'; end if;
  if v_desc is null or char_length(v_desc) not between 1 and 120 then raise exception 'invalid text'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 100000000 then raise exception 'invalid amount'; end if;
  if p_category not in ('food', 'home', 'bills', 'rent', 'health', 'leisure', 'transport', 'kids', 'other') then raise exception 'invalid category'; end if;
  if v_scope not in ('shared', 'personal') or v_kind not in ('one_off', 'fixed') then raise exception 'invalid input'; end if;
  if v_mode not in ('equal', 'custom') then raise exception 'invalid input'; end if;
  if p_spent_on is null or p_spent_on > current_date + 1 then raise exception 'invalid dates'; end if;
  if v_scope = 'personal' then v_paid_by := auth.uid(); end if;
  if not public.is_expense_member(p_household, v_paid_by) then raise exception 'invalid participants'; end if;

  if v_scope = 'personal' then
    v_users := array[auth.uid()];
  elsif v_mode = 'custom' then
    -- El reparto personalizado llega en el mismo orden que los importes (p_shares_cents),
    -- así que aquí NO se reordena ni se deduplica por igualdad de conjunto: se exige que no
    -- haya repetidos, en vez de fusionarlos silenciosamente como hace el reparto igual.
    v_users := coalesce(p_participants, '{}'::uuid[]);
    v_n := coalesce(array_length(v_users, 1), 0);
    if v_n = 0 or v_n <> (select count(distinct x) from unnest(v_users) as x) then raise exception 'invalid participants'; end if;
  else
    select coalesce(array_agg(distinct x order by x), '{}') into v_users from unnest(coalesce(p_participants, '{}'::uuid[])) as x;
  end if;
  v_n := coalesce(array_length(v_users, 1), 0);
  if v_n = 0 then raise exception 'invalid participants'; end if;
  foreach u in array v_users loop
    if not public.is_expense_member(p_household, u) then raise exception 'invalid participants'; end if;
  end loop;
  -- El reparto personalizado exige un importe por participante (mismo orden que v_users)
  -- que sume exactamente el total.
  if v_mode = 'custom' and v_scope = 'shared' then
    if p_shares_cents is null or array_length(p_shares_cents, 1) <> v_n then raise exception 'invalid participants'; end if;
    select sum(x) into v_sum from unnest(p_shares_cents) as x;
    if v_sum is distinct from p_amount_cents or exists (select 1 from unnest(p_shares_cents) as x where x <= 0) then
      raise exception 'invalid amount';
    end if;
  end if;

  insert into public.expenses (household_id, description, amount_cents, category, spent_on, paid_by, created_by, scope, kind)
  values (p_household, v_desc, p_amount_cents, p_category, p_spent_on, v_paid_by, auth.uid(), v_scope, v_kind) returning id into v_id;

  if v_mode = 'custom' and v_scope = 'shared' then
    for v_i in 1..v_n loop
      insert into public.expense_shares (expense_id, user_id, share_cents) values (v_id, v_users[v_i], p_shares_cents[v_i]);
    end loop;
  else
    v_base := p_amount_cents / v_n; v_rem := (p_amount_cents % v_n)::int;
    foreach u in array v_users loop
      v_i := v_i + 1;
      insert into public.expense_shares (expense_id, user_id, share_cents)
      values (v_id, u, v_base + case when v_i <= v_rem then 1 else 0 end);
    end loop;
  end if;
  perform public.log_audit(p_household, 'expense.created', 'expense', v_id);
  return v_id;
end;
$$;

create or replace function public.update_expense(
  p_expense uuid, p_description text, p_amount_cents bigint, p_category text,
  p_spent_on date, p_paid_by uuid, p_participants uuid[], p_scope text default 'shared', p_kind text default 'one_off',
  p_split_mode text default 'equal', p_shares_cents bigint[] default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  e public.expenses; v_desc text := trim(p_description); v_users uuid[]; v_n int; v_base bigint; v_rem int; v_i int := 0; u uuid;
  v_scope text := coalesce(p_scope, 'shared'); v_kind text := coalesce(p_kind, 'one_off'); v_paid_by uuid := p_paid_by;
  v_mode text := coalesce(p_split_mode, 'equal'); v_sum bigint;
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
  if v_mode not in ('equal', 'custom') then raise exception 'invalid input'; end if;
  if p_spent_on is null or p_spent_on > current_date + 1 then raise exception 'invalid dates'; end if;
  if v_scope = 'personal' then v_paid_by := e.created_by; end if;
  if not public.is_expense_member(e.household_id, v_paid_by) then raise exception 'invalid participants'; end if;

  if v_scope = 'personal' then
    v_users := array[e.created_by];
  elsif v_mode = 'custom' then
    v_users := coalesce(p_participants, '{}'::uuid[]);
    v_n := coalesce(array_length(v_users, 1), 0);
    if v_n = 0 or v_n <> (select count(distinct x) from unnest(v_users) as x) then raise exception 'invalid participants'; end if;
  else
    select coalesce(array_agg(distinct x order by x), '{}') into v_users from unnest(coalesce(p_participants, '{}'::uuid[])) as x;
  end if;
  v_n := coalesce(array_length(v_users, 1), 0);
  if v_n = 0 then raise exception 'invalid participants'; end if;
  foreach u in array v_users loop
    if not public.is_expense_member(e.household_id, u) then raise exception 'invalid participants'; end if;
  end loop;
  if v_mode = 'custom' and v_scope = 'shared' then
    if p_shares_cents is null or array_length(p_shares_cents, 1) <> v_n then raise exception 'invalid participants'; end if;
    select sum(x) into v_sum from unnest(p_shares_cents) as x;
    if v_sum is distinct from p_amount_cents or exists (select 1 from unnest(p_shares_cents) as x where x <= 0) then
      raise exception 'invalid amount';
    end if;
  end if;

  update public.expenses set description = v_desc, amount_cents = p_amount_cents, category = p_category,
    spent_on = p_spent_on, paid_by = v_paid_by, scope = v_scope, kind = v_kind where id = p_expense;
  delete from public.expense_shares where expense_id = p_expense;

  if v_mode = 'custom' and v_scope = 'shared' then
    for v_i in 1..v_n loop
      insert into public.expense_shares (expense_id, user_id, share_cents) values (p_expense, v_users[v_i], p_shares_cents[v_i]);
    end loop;
  else
    v_base := p_amount_cents / v_n; v_rem := (p_amount_cents % v_n)::int;
    foreach u in array v_users loop
      v_i := v_i + 1;
      insert into public.expense_shares (expense_id, user_id, share_cents)
      values (p_expense, u, v_base + case when v_i <= v_rem then 1 else 0 end);
    end loop;
  end if;
  perform public.log_audit(e.household_id, 'expense.updated', 'expense', p_expense);
end;
$$;
