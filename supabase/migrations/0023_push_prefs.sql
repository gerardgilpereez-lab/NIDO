-- Qué avisos llegan al teléfono (push). Todo aviso sigue apareciendo dentro de la app; el push solo se envía
-- si el grupo está activado. Por defecto solo lo importante.
create table public.push_prefs (
  user_id uuid not null references public.profiles (id) on delete cascade,
  grp text not null check (grp in ('health', 'reminders', 'tasks', 'invites', 'other')),
  enabled boolean not null,
  primary key (user_id, grp)
);
alter table public.push_prefs enable row level security;

create function public.push_group(p_type text) returns text
language sql immutable as $$
  select case
    when p_type = 'health.dose_due' then 'health'
    when p_type = 'event.soon' then 'reminders'
    when p_type in ('task.assigned', 'task.due_soon', 'task.overdue', 'responsibility.today') then 'tasks'
    when p_type in ('event.invited', 'event.created', 'event.cancelled') then 'invites'
    else 'other'
  end;
$$;

create function public.push_default(p_group text) returns boolean
language sql immutable as $$ select p_group <> 'other'; $$;

create function public.push_wanted(p_user uuid, p_type text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select enabled from public.push_prefs where user_id = p_user and grp = public.push_group(p_type)),
    public.push_default(public.push_group(p_type)));
$$;

create function public.my_push_prefs() returns table (grp text, enabled boolean)
language sql stable security definer set search_path = public as $$
  select g, coalesce(p.enabled, public.push_default(g))
  from unnest(array['health', 'reminders', 'tasks', 'invites', 'other']) g
  left join public.push_prefs p on p.user_id = auth.uid() and p.grp = g
  where auth.uid() is not null;
$$;

create function public.set_push_pref(p_group text, p_enabled boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  if p_group not in ('health', 'reminders', 'tasks', 'invites', 'other') then raise exception 'invalid group'; end if;
  insert into public.push_prefs (user_id, grp, enabled) values (auth.uid(), p_group, coalesce(p_enabled, false))
  on conflict (user_id, grp) do update set enabled = excluded.enabled;
end;
$$;

create or replace function public.dispatch_push() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare v_url text; v_secret text; v_subs jsonb;
begin
  begin
    if not public.push_wanted(new.user_id, new.type) then return new; end if;
    select value into v_url from public.app_settings where key = 'push_url';
    select value into v_secret from public.app_settings where key = 'push_secret';
    if v_url is null or v_secret is null then return new; end if;
    select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth))
      into v_subs from public.push_subscriptions where user_id = new.user_id;
    if v_subs is null then return new; end if;
    perform net.http_post(
      url := v_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
      body := jsonb_build_object('type', new.type, 'household', new.household_id, 'title', new.payload ->> 'title', 'subs', v_subs));
  exception when others then
    null;
  end;
  return new;
end;
$$;

revoke all on function public.push_group(text), public.push_default(text), public.push_wanted(uuid, text),
  public.my_push_prefs(), public.set_push_pref(text, boolean) from public, anon;
grant execute on function public.my_push_prefs(), public.set_push_pref(text, boolean) to authenticated;
revoke execute on function public.push_wanted(uuid, text) from authenticated;
