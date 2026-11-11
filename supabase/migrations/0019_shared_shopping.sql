-- Compra compartida con hogares enlazados (solo lectura para el otro hogar).
alter table public.shopping_lists add column shared boolean not null default false;

create function public.can_see_shared_module(p_household uuid, p_module text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.household_links l
    where l.status = 'active'
      and ((l.household_a = p_household and public.has_permission(l.household_b, p_module, 'view'))
        or (l.household_b = p_household and public.has_permission(l.household_a, p_module, 'view')))
  );
$$;

create function public.set_list_shared(p_list uuid, p_shared boolean)
returns void language plpgsql security definer set search_path = public as $$
declare l public.shopping_lists;
begin
  select * into l from public.shopping_lists where id = p_list for update;
  if not found or l.status <> 'active' or not public.has_permission(l.household_id, 'shopping', 'edit') then
    raise exception 'forbidden';
  end if;
  update public.shopping_lists set shared = coalesce(p_shared, false) where id = p_list;
  perform public.log_audit(l.household_id, case when p_shared then 'list.shared' else 'list.unshared' end, 'shopping_list', p_list);
end;
$$;

create policy shopping_lists_select_linked on public.shopping_lists for select
  using (shared and status = 'active' and public.can_see_shared_module(household_id, 'shopping'));
create policy shopping_items_select_linked on public.shopping_items for select
  using (exists (select 1 from public.shopping_lists sl where sl.id = list_id and sl.shared and sl.status = 'active'
                 and public.can_see_shared_module(sl.household_id, 'shopping')));

revoke all on function public.can_see_shared_module(uuid, text), public.set_list_shared(uuid, boolean) from public, anon;
grant execute on function public.can_see_shared_module(uuid, text), public.set_list_shared(uuid, boolean) to authenticated;
