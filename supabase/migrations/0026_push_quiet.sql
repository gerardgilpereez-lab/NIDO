-- Horas de silencio: dentro de la franja no suena el móvil (los avisos siguen en la app).
-- Los avisos de medicación se saltan el silencio a propósito.
create table public.push_quiet (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  enabled boolean not null default false,
  start_hour smallint not null default 22 check (start_hour between 0 and 23),
  end_hour smallint not null default 8 check (end_hour between 0 and 23)
);
alter table public.push_quiet enable row level security;

create function public.in_quiet_hours(p_user uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare q record; tz text; h int;
begin
  select * into q from public.push_quiet where user_id = p_user and enabled;
  if not found or q.start_hour = q.end_hour then return false; end if;
  select timezone into tz from public.profiles where id = p_user;
  begin
    h := extract(hour from (now() at time zone coalesce(tz, 'Europe/Madrid')));
  exception when others then
    h := extract(hour from (now() at time zone 'Europe/Madrid'));
  end;
  if q.start_hour < q.end_hour then return h >= q.start_hour and h < q.end_hour; end if;
  return h >= q.start_hour or h < q.end_hour;
end;
$$;

create or replace function public.push_wanted(p_user uuid, p_type text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select enabled from public.push_prefs where user_id = p_user and grp = public.push_group(p_type)),
    public.push_default(public.push_group(p_type)))
  and (public.push_group(p_type) = 'health' or not public.in_quiet_hours(p_user));
$$;

create function public.my_push_quiet() returns table (enabled boolean, start_hour smallint, end_hour smallint)
language sql stable security definer set search_path = public as $$
  select coalesce(q.enabled, false), coalesce(q.start_hour, 22::smallint), coalesce(q.end_hour, 8::smallint)
  from (select 1) d left join public.push_quiet q on q.user_id = auth.uid()
  where auth.uid() is not null;
$$;

create function public.set_push_quiet(p_enabled boolean, p_start int, p_end int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  if p_start not between 0 and 23 or p_end not between 0 and 23 then raise exception 'invalid hours'; end if;
  insert into public.push_quiet (user_id, enabled, start_hour, end_hour) values (auth.uid(), coalesce(p_enabled, false), p_start, p_end)
  on conflict (user_id) do update set enabled = excluded.enabled, start_hour = excluded.start_hour, end_hour = excluded.end_hour;
end;
$$;

revoke all on function public.in_quiet_hours(uuid), public.my_push_quiet(), public.set_push_quiet(boolean, int, int) from public, anon;
grant execute on function public.my_push_quiet(), public.set_push_quiet(boolean, int, int) to authenticated;
revoke execute on function public.in_quiet_hours(uuid) from authenticated;
