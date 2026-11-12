-- Tipos de evento propios por hogar (nombre + color) y posibilidad de ocultar los tipos por defecto.
create table public.event_categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  color text not null check (color in ('c1','c2','c3','c4','c5','c6','c7','c8')),
  created_at timestamptz not null default now(),
  unique (household_id, name)
);
alter table public.event_categories enable row level security;
create policy event_categories_select on public.event_categories for select
  using (public.has_permission(household_id, 'calendar', 'view'));

alter table public.households add column hidden_categories text[] not null default '{}';

-- events.category: tipo por defecto o "c:<uuid>" de un tipo propio del hogar
alter table public.events drop constraint events_category_check;
alter table public.events add constraint events_category_check
  check (category in ('medical','school','family','work','party','sport','other') or category ~ '^c:[0-9a-f-]{36}$');

create or replace function public.set_event_category(p_event uuid, p_category text)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event for update;
  if not found or e.status <> 'active'
     or not (e.created_by = auth.uid() or public.has_permission(e.household_id, 'calendar', 'edit'))
     or not public.has_permission(e.household_id, 'calendar', 'view') then
    raise exception 'forbidden';
  end if;
  if p_category like 'c:%' then
    if not exists (select 1 from public.event_categories c
                   where c.id::text = substr(p_category, 3) and c.household_id = e.household_id) then
      raise exception 'invalid category';
    end if;
  elsif p_category not in ('medical', 'school', 'family', 'work', 'party', 'sport', 'other') then
    raise exception 'invalid category';
  end if;
  update public.events set category = p_category where id = p_event;
end;
$$;

create function public.create_event_category(p_household uuid, p_name text, p_color text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text := btrim(coalesce(p_name, ''));
begin
  if not public.has_permission(p_household, 'calendar', 'edit') then raise exception 'forbidden'; end if;
  if char_length(v_name) not between 1 and 30 then raise exception 'invalid name'; end if;
  if (select count(*) from public.event_categories where household_id = p_household) >= 20 then
    raise exception 'quota exceeded';
  end if;
  insert into public.event_categories (household_id, name, color) values (p_household, v_name, p_color)
    returning id into v_id;
  perform public.log_audit(p_household, 'event_category.created', 'event_category', v_id);
  return v_id;
exception when unique_violation then raise exception 'duplicate category';
end;
$$;

create function public.delete_event_category(p_category uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.event_categories;
begin
  select * into c from public.event_categories where id = p_category;
  if not found or not public.has_permission(c.household_id, 'calendar', 'edit') then raise exception 'forbidden'; end if;
  update public.events set category = 'other' where household_id = c.household_id and category = 'c:' || c.id::text;
  delete from public.event_categories where id = c.id;
  perform public.log_audit(c.household_id, 'event_category.deleted', 'event_category', c.id);
end;
$$;

create function public.set_hidden_categories(p_household uuid, p_hidden text[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_permission(p_household, 'calendar', 'edit') then raise exception 'forbidden'; end if;
  if exists (select 1 from unnest(coalesce(p_hidden, '{}')) h
             where h not in ('medical','school','family','work','party','sport')) then
    raise exception 'invalid category';
  end if;
  update public.households set hidden_categories = coalesce(p_hidden, '{}') where id = p_household;
end;
$$;

revoke all on function public.create_event_category(uuid, text, text), public.delete_event_category(uuid),
  public.set_hidden_categories(uuid, text[]) from public, anon;
grant execute on function public.create_event_category(uuid, text, text), public.delete_event_category(uuid),
  public.set_hidden_categories(uuid, text[]) to authenticated;
