-- Nido Economía · Fase 4 (2/2): funciones para guardar la conexión bancaria.
-- Las tablas de 0046 son de solo lectura para los usuarios; aquí van las únicas vías de escritura,
-- con permiso de gastos «create» (los cuidadores invitados nunca lo tienen).
-- «requisition_id» guarda el id de sesión de Enable Banking (mientras está pendiente, un marcador).

alter table public.bank_connections add column if not exists valid_until timestamptz;
alter table public.bank_connections add column if not exists country text not null default 'ES';

create or replace function public.bank_start(p_household uuid, p_bank text, p_country text, p_valid_until timestamptz)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid();
begin
  if not public.has_permission(p_household, 'expenses', 'create') then raise exception 'forbidden'; end if;
  if coalesce(trim(p_bank), '') = '' or char_length(p_bank) > 120 or char_length(coalesce(p_country, '')) <> 2 then
    raise exception 'invalid';
  end if;
  insert into public.bank_connections (id, household_id, requisition_id, institution_id, institution_name, status, created_by, valid_until, country)
  values (v_id, p_household, 'pending-' || v_id, p_bank, p_bank, 'pending', auth.uid(), p_valid_until, upper(p_country));
  perform public.log_audit(p_household, 'bank.connect_started', 'bank_connection', v_id, jsonb_build_object('bank', p_bank));
  return v_id;
end $$;

create or replace function public.bank_link(p_connection uuid, p_session text, p_accounts jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare c public.bank_connections; a jsonb;
begin
  select * into c from public.bank_connections where id = p_connection for update;
  if not found or c.status <> 'pending' or c.created_by is distinct from auth.uid()
     or not public.has_permission(c.household_id, 'expenses', 'create') then
    raise exception 'forbidden';
  end if;
  update public.bank_connections set status = 'linked', requisition_id = p_session, updated_at = now() where id = p_connection;
  for a in select * from jsonb_array_elements(coalesce(p_accounts, '[]'::jsonb)) loop
    insert into public.bank_accounts (household_id, connection_id, external_id, name, iban_masked, currency)
    values (c.household_id, p_connection, a->>'uid', left(a->>'name', 120),
            case when length(coalesce(a->>'iban', '')) >= 4 then '••••' || right(a->>'iban', 4) end,
            coalesce(nullif(upper(a->>'currency'), ''), 'EUR'))
    on conflict (household_id, external_id) do update
      set connection_id = excluded.connection_id, name = excluded.name, iban_masked = excluded.iban_masked;
  end loop;
  perform public.log_audit(c.household_id, 'bank.linked', 'bank_connection', p_connection, jsonb_build_object('bank', c.institution_name));
  return c.household_id;
end $$;

create or replace function public.bank_sync_account(p_account uuid, p_balance_cents bigint, p_transactions jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare acc public.bank_accounts; t jsonb; v_new int := 0; v_rows int;
begin
  select * into acc from public.bank_accounts where id = p_account for update;
  if not found or not public.has_permission(acc.household_id, 'expenses', 'create') then raise exception 'forbidden'; end if;
  update public.bank_accounts set balance_cents = p_balance_cents, balance_at = now(), last_synced_at = now() where id = p_account;
  for t in select * from jsonb_array_elements(coalesce(p_transactions, '[]'::jsonb)) loop
    insert into public.bank_transactions (household_id, account_id, external_id, booked_on, amount_cents, description, counterparty)
    values (acc.household_id, p_account, left(t->>'id', 200), (t->>'date')::date, (t->>'cents')::bigint,
            left(t->>'desc', 300), left(t->>'counterparty', 160))
    on conflict (account_id, external_id) do nothing;
    get diagnostics v_rows = row_count;
    v_new := v_new + v_rows;
  end loop;
  return v_new;
end $$;

create or replace function public.bank_disconnect(p_connection uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.bank_connections;
begin
  select * into c from public.bank_connections where id = p_connection for update;
  if not found or not public.has_permission(c.household_id, 'expenses', 'create') then raise exception 'forbidden'; end if;
  delete from public.bank_connections where id = p_connection;
  perform public.log_audit(c.household_id, 'bank.disconnected', 'bank_connection', p_connection, jsonb_build_object('bank', c.institution_name));
end $$;

revoke all on function public.bank_start(uuid, text, text, timestamptz), public.bank_link(uuid, text, jsonb),
  public.bank_sync_account(uuid, bigint, jsonb), public.bank_disconnect(uuid) from public, anon;
grant execute on function public.bank_start(uuid, text, text, timestamptz), public.bank_link(uuid, text, jsonb),
  public.bank_sync_account(uuid, bigint, jsonb), public.bank_disconnect(uuid) to authenticated;
