-- Lista de enlaces de un hogar con el nombre del otro hogar (solo propietario/administrador).
create function public.my_links(p_household uuid)
returns table (link_id uuid, status text, other_name text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_permission(p_household, 'members', 'admin') then raise exception 'forbidden'; end if;
  return query
    select l.id, l.status, h.name, l.created_at
    from public.household_links l
    join public.households h on h.id = case when l.household_a = p_household then l.household_b else l.household_a end
    where (l.household_a = p_household or l.household_b = p_household) and l.status <> 'ended'
    order by l.created_at;
end;
$$;
revoke all on function public.my_links(uuid) from public, anon;
grant execute on function public.my_links(uuid) to authenticated;
