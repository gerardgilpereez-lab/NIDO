-- Fase 3: listas de la compra. Escritura solo vía funciones; el cliente solo lee (RLS).
create table public.shopping_lists (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index shopping_lists_household_idx on public.shopping_lists (household_id, status);

create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shopping_lists (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  quantity text check (char_length(quantity) <= 40),
  checked boolean not null default false,
  checked_by uuid references public.profiles (id) on delete set null,
  checked_at timestamptz,
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index shopping_items_list_idx on public.shopping_items (list_id, checked, created_at);

create function public.create_shopping_list(p_household uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text := trim(p_name);
begin
  if auth.uid() is null or not public.has_permission(p_household, 'shopping', 'create') then raise exception 'forbidden'; end if;
  if v_name is null or char_length(v_name) not between 1 and 80 then raise exception 'invalid text'; end if;
  insert into public.shopping_lists (household_id, name, created_by) values (p_household, v_name, auth.uid()) returning id into v_id;
  return v_id;
end;
$$;

create function public.archive_shopping_list(p_list uuid, p_archived boolean)
returns void language plpgsql security definer set search_path = public as $$
declare l public.shopping_lists;
begin
  select * into l from public.shopping_lists where id = p_list for update;
  if not found or not public.has_permission(l.household_id, 'shopping', 'edit') then raise exception 'forbidden'; end if;
  update public.shopping_lists set status = case when p_archived then 'archived' else 'active' end where id = p_list;
end;
$$;

create function public.add_shopping_item(p_list uuid, p_name text, p_quantity text)
returns uuid language plpgsql security definer set search_path = public as $$
declare l public.shopping_lists; v_id uuid; v_name text := trim(p_name);
begin
  select * into l from public.shopping_lists where id = p_list;
  if not found or l.status <> 'active' or not public.has_permission(l.household_id, 'shopping', 'create') then
    raise exception 'forbidden';
  end if;
  if v_name is null or char_length(v_name) not between 1 and 120 or char_length(coalesce(p_quantity, '')) > 40 then
    raise exception 'invalid text';
  end if;
  insert into public.shopping_items (list_id, household_id, name, quantity, added_by)
  values (p_list, l.household_id, v_name, nullif(trim(p_quantity), ''), auth.uid()) returning id into v_id;
  return v_id;
end;
$$;

create function public.set_shopping_item_checked(p_item uuid, p_checked boolean)
returns void language plpgsql security definer set search_path = public as $$
declare i public.shopping_items;
begin
  select * into i from public.shopping_items where id = p_item for update;
  if not found or not public.has_permission(i.household_id, 'shopping', 'confirm') then raise exception 'forbidden'; end if;
  update public.shopping_items set checked = p_checked,
    checked_by = case when p_checked then auth.uid() else null end,
    checked_at = case when p_checked then now() else null end
  where id = p_item;
end;
$$;

create function public.delete_shopping_item(p_item uuid)
returns void language plpgsql security definer set search_path = public as $$
declare i public.shopping_items;
begin
  select * into i from public.shopping_items where id = p_item for update;
  if not found or not (i.added_by = auth.uid() or public.has_permission(i.household_id, 'shopping', 'edit'))
     or not public.has_permission(i.household_id, 'shopping', 'view') then
    raise exception 'forbidden';
  end if;
  delete from public.shopping_items where id = p_item;
end;
$$;

create function public.clear_checked_items(p_list uuid)
returns void language plpgsql security definer set search_path = public as $$
declare l public.shopping_lists;
begin
  select * into l from public.shopping_lists where id = p_list;
  if not found or not public.has_permission(l.household_id, 'shopping', 'edit') then raise exception 'forbidden'; end if;
  delete from public.shopping_items where list_id = p_list and checked;
end;
$$;

revoke all on function
  public.create_shopping_list(uuid, text), public.archive_shopping_list(uuid, boolean),
  public.add_shopping_item(uuid, text, text), public.set_shopping_item_checked(uuid, boolean),
  public.delete_shopping_item(uuid), public.clear_checked_items(uuid)
from public, anon;
grant execute on function
  public.create_shopping_list(uuid, text), public.archive_shopping_list(uuid, boolean),
  public.add_shopping_item(uuid, text, text), public.set_shopping_item_checked(uuid, boolean),
  public.delete_shopping_item(uuid), public.clear_checked_items(uuid)
to authenticated;

alter table public.shopping_lists enable row level security;
alter table public.shopping_items enable row level security;
create policy shopping_lists_select on public.shopping_lists for select
  using (public.has_permission(household_id, 'shopping', 'view'));
create policy shopping_items_select on public.shopping_items for select
  using (public.has_permission(household_id, 'shopping', 'view'));
