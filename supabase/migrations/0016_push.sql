-- Notificaciones push (Web Push). Cada aviso interno nuevo dispara un envío al servidor web.
do $$ begin
  create extension if not exists pg_net with schema extensions;
exception when others then
  raise notice 'pg_net no disponible (entorno de pruebas)';
end $$;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
-- Sin políticas: el cliente nunca lee suscripciones; solo funciones.

create table public.app_settings (key text primary key, value text not null);
alter table public.app_settings enable row level security;

create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  if char_length(p_endpoint) not between 20 and 1000 or p_endpoint !~ '^https://'
     or char_length(p_p256dh) > 200 or char_length(p_auth) > 100 then raise exception 'invalid'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;

create function public.delete_push_subscription(p_endpoint text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
end;
$$;

create function public.dispatch_push() returns trigger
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
      body := jsonb_build_object('type', new.type, 'household', new.household_id, 'subs', v_subs));
  exception when others then
    null; -- un fallo de push nunca debe impedir guardar el aviso
  end;
  return new;
end;
$$;

create trigger notifications_push after insert on public.notifications
  for each row execute function public.dispatch_push();

revoke all on function public.save_push_subscription(text, text, text), public.delete_push_subscription(text),
  public.dispatch_push() from public, anon;
grant execute on function public.save_push_subscription(text, text, text), public.delete_push_subscription(text) to authenticated;
