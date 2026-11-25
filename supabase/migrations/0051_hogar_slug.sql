-- Direcciones legibles: /es/hogar/casa-gerard-y-ainara/calendario en vez de /es/hogar/<uuid>/calendario.
-- El identificador interno sigue siendo el uuid; el «slug» solo es el nombre que se ve en la barra
-- de direcciones. Las direcciones antiguas con uuid siguen funcionando (la app redirige al slug).
-- El slug se fija al crear el hogar y NO cambia si luego se renombra, para que los enlaces
-- compartidos no se rompan.

create or replace function public.slugify(p_text text)
returns text
language sql
immutable
set search_path = public
as $$
  select coalesce(nullif(
    regexp_replace(
      regexp_replace(
        lower(translate(coalesce(p_text, ''),
          'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
          'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc')),
        '[^a-z0-9]+', '-', 'g'),
      '(^-+|-+$)', '', 'g'),
    ''), 'hogar')
$$;

alter table public.households add column slug text;

create or replace function public.unique_household_slug(p_name text, p_id uuid)
returns text
language plpgsql
set search_path = public
as $$
declare
  v_base text := left(public.slugify(p_name), 40);
  v_slug text;
  n int := 1;
begin
  v_base := trim(both '-' from v_base);
  if v_base = '' then v_base := 'hogar'; end if;
  -- Nunca puede parecer un uuid: la app distingue las dos formas por su aspecto.
  if v_base ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_base := 'hogar-' || v_base; end if;
  v_slug := v_base;
  while exists (select 1 from public.households h where h.slug = v_slug and h.id <> p_id) loop
    n := n + 1;
    v_slug := v_base || '-' || n;
  end loop;
  return v_slug;
end;
$$;

do $$
declare r record;
begin
  for r in select id, name from public.households order by created_at, id loop
    update public.households set slug = public.unique_household_slug(r.name, r.id) where id = r.id;
  end loop;
end $$;

alter table public.households alter column slug set not null;
create unique index households_slug_key on public.households (slug);

create or replace function public.households_set_slug()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.slug is null or new.slug = '' then
    new.slug := public.unique_household_slug(new.name, new.id);
  end if;
  return new;
end;
$$;

create trigger households_set_slug before insert on public.households
  for each row execute function public.households_set_slug();

-- El slug no se cambia a mano desde la app: solo lo fija el trigger al crear el hogar.
create or replace function public.households_keep_slug()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.slug := old.slug;
  return new;
end;
$$;

create trigger households_keep_slug before update on public.households
  for each row execute function public.households_keep_slug();

revoke all on function public.slugify(text), public.unique_household_slug(text, uuid) from public, anon;
grant execute on function public.slugify(text), public.unique_household_slug(text, uuid) to authenticated;
