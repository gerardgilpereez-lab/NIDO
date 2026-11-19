-- Nido Economía · Fase 4: conexión bancaria (solo lectura, Open Banking AIS).
-- Proveedor: GoCardless Bank Account Data (plan gratuito, 50 conexiones/mes). Nido no es AISP:
-- el consentimiento y el acceso a la cuenta pasan siempre por GoCardless.
-- Las escrituras las hace solo el servidor con la clave de servicio; los usuarios solo leen,
-- y únicamente si tienen permiso de gastos para ver.

create table if not exists public.bank_connections (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  requisition_id text not null unique,
  institution_id text not null,
  institution_name text not null,
  status text not null default 'pending'
    check (status in ('pending', 'linked', 'expired', 'revoked', 'error')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  connection_id uuid not null references public.bank_connections (id) on delete cascade,
  external_id text not null,
  name text,
  iban_masked text,
  currency text not null default 'EUR' check (char_length(currency) = 3),
  balance_cents bigint,
  balance_at timestamptz,
  last_synced_at timestamptz,
  unique (household_id, external_id)
);

create table if not exists public.bank_transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  account_id uuid not null references public.bank_accounts (id) on delete cascade,
  external_id text not null,
  booked_on date not null,
  amount_cents bigint not null,
  description text,
  counterparty text,
  expense_id uuid references public.expenses (id) on delete set null,
  unique (account_id, external_id)
);

create index if not exists bank_transactions_household_date_idx
  on public.bank_transactions (household_id, booked_on desc);

alter table public.bank_connections enable row level security;
alter table public.bank_accounts enable row level security;
alter table public.bank_transactions enable row level security;

create policy bank_connections_select on public.bank_connections for select
  using (public.has_permission(household_id, 'expenses', 'view'));
create policy bank_accounts_select on public.bank_accounts for select
  using (public.has_permission(household_id, 'expenses', 'view'));
create policy bank_transactions_select on public.bank_transactions for select
  using (public.has_permission(household_id, 'expenses', 'view'));

revoke all on public.bank_connections, public.bank_accounts, public.bank_transactions from anon, authenticated;
grant select on public.bank_connections, public.bank_accounts, public.bank_transactions to authenticated;
