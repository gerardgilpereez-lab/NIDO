-- Avisar al hogar de un evento nuevo, a elección de quien lo crea.
create function public.notify_event(p_event uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e public.events; u uuid;
begin
  select * into e from public.events where id = p_event;
  if not found or e.status <> 'active' or e.visibility <> 'household' or e.created_by is distinct from auth.uid()
     or not public.has_permission(e.household_id, 'calendar', 'create') then
    raise exception 'forbidden';
  end if;
  if exists (select 1 from public.notifications where ref_id = p_event and type = 'event.created') then return; end if;
  for u in select user_id from public.household_members
           where household_id = e.household_id and status = 'active' and user_id <> auth.uid() loop
    perform public.notify(e.household_id, u, 'event.created', p_event, jsonb_build_object('title', e.title));
  end loop;
end;
$$;
revoke all on function public.notify_event(uuid) from public, anon;
grant execute on function public.notify_event(uuid) to authenticated;

-- El aviso push lleva el título cuando existe.
create or replace function public.dispatch_push() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare v_url text; v_secret text; v_subs jsonb;
begin
  begin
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
