-- Nido · Fase 0: usuarios, hogares, miembros y auditoría.
-- Todas las tablas tienen Row Level Security (RLS) activado.

create extension if not exists pgcrypto;

-- Roles de miembro de un hogar (los menores gestionados llegan en la Fase 1 como perfiles sin cuenta).
create type public.household_role as enum
  ('owner', 'administrator', 'adult', 'teen', 'viewer', 'caregiver_guest');

-- Perfil de la cuenta (1:1 con auth.users).
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  locale text not null default 'es' check (locale in ('es', 'en')),
  timezone text not null default 'Europe/Madrid',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  owner_id uuid not null references public.profiles (id),
  timezone text not null default 'Europe/Madrid',
  locale text not null default 'es' check (locale in ('es', 'en')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.household_role not null,
  status text not null default 'active' check (status in ('active', 'revoked')),
  joined_at timestamptz not null default now(),
  expires_at timestamptz,
  primary key (household_id, user_id)
);
create index household_members_user_idx on public.household_members (user_id);

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid references public.households (id) on delete set null,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  resource text not null,
  resource_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_events_household_idx on public.audit_events (household_id, created_at desc);

-- Funciones de apoyo (security definer para evitar recursión en las políticas RLS).
create function public.is_household_member(hid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = hid and m.user_id = auth.uid()
      and m.status = 'active' and (m.expires_at is null or m.expires_at > now())
  );
$$;

create function public.is_household_admin(hid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = hid and m.user_id = auth.uid()
      and m.status = 'active' and m.role in ('owner', 'administrator')
  );
$$;

-- Crea el perfil automáticamente al registrarse un usuario.
create function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, locale)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1)),
    case when new.raw_user_meta_data ->> 'locale' = 'en' then 'en' else 'es' end
  );
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Crea un hogar, añade al creador como propietario y deja constancia en la auditoría.
create function public.create_household(p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_name text := trim(p_name);
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if v_name is null or char_length(v_name) not between 1 and 80 then
    raise exception 'invalid name';
  end if;

  insert into public.households (name, owner_id) values (v_name, auth.uid()) returning id into v_id;
  insert into public.household_members (household_id, user_id, role) values (v_id, auth.uid(), 'owner');
  insert into public.audit_events (household_id, actor_id, action, resource, resource_id)
  values (v_id, auth.uid(), 'household.created', 'household', v_id);
  return v_id;
end;
$$;
revoke all on function public.create_household(text) from public, anon;
grant execute on function public.create_household(text) to authenticated;

-- RLS
alter table public.profiles enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.audit_events enable row level security;

create policy profiles_select_own on public.profiles for select using (id = auth.uid());
create policy profiles_update_own on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

create policy households_select_member on public.households for select
  using (public.is_household_member(id));
create policy households_update_admin on public.households for update
  using (public.is_household_admin(id)) with check (public.is_household_admin(id));

-- Los miembros solo se leen aquí; altas, cambios y bajas se harán con funciones (Fase 1).
create policy members_select_same_household on public.household_members for select
  using (public.is_household_member(household_id));

-- La auditoría solo la leen owner/administrator; solo se escribe desde funciones del servidor.
create policy audit_select_admin on public.audit_events for select
  using (household_id is not null and public.is_household_admin(household_id));
