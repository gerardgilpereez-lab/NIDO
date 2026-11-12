-- Farmacias (directorio con horarios) y farmacias de guardia por fecha. Prototipo: ciudad piloto Reus.
-- Son datos públicos de referencia, iguales para todos los hogares: lectura para usuarios con sesión,
-- escritura solo con rol de servicio / editor SQL. No guardan nada de quien consulta ni de su ubicación.
create table public.pharmacies (
  id uuid primary key default gen_random_uuid(),
  city text not null check (char_length(city) between 1 and 60),
  name text not null check (char_length(name) between 1 and 120),
  address text not null check (char_length(address) between 1 and 200),
  postal_code text,
  phone text,
  -- Las coordenadas son opcionales: sin ellas la farmacia sale igualmente, solo que sin distancia.
  latitude numeric(9,6) check (latitude between -90 and 90),
  longitude numeric(9,6) check (longitude between -180 and 180),
  check ((latitude is null) = (longitude is null)),
  is_24h boolean not null default false,
  -- {"mon":[["09:00","13:30"],["16:30","20:00"]], "sat":[["09:00","13:30"]], ...}; día ausente = cerrada. Hora de Madrid.
  hours jsonb not null default '{}'::jsonb check (jsonb_typeof(hours) = 'object'),
  -- Si existe, sustituye a "hours" en julio y agosto.
  summer_hours jsonb check (summer_hours is null or jsonb_typeof(summer_hours) = 'object'),
  notes text,
  source_url text not null,
  last_verified_at timestamptz not null,
  unique (city, name)
);

create table public.pharmacies_on_duty (
  id uuid primary key default gen_random_uuid(),
  pharmacy_id uuid not null references public.pharmacies(id) on delete cascade,
  shift text not null check (shift in ('day', 'night')),
  date_from date not null,
  date_to date not null,
  check (date_to >= date_from),
  note text,
  source_url text not null,
  last_verified_at timestamptz not null
);
create index pharmacies_on_duty_dates_idx on public.pharmacies_on_duty (date_from, date_to);
create index pharmacies_on_duty_pharmacy_idx on public.pharmacies_on_duty (pharmacy_id);

alter table public.pharmacies enable row level security;
alter table public.pharmacies_on_duty enable row level security;
create policy pharmacies_select on public.pharmacies for select to authenticated using (true);
create policy pharmacies_on_duty_select on public.pharmacies_on_duty for select to authenticated using (true);
revoke all on public.pharmacies, public.pharmacies_on_duty from anon;
revoke insert, update, delete on public.pharmacies, public.pharmacies_on_duty from authenticated;
