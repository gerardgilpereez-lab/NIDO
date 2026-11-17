-- Los avisos push siempre salían en español, aunque el usuario navegara en catalán o inglés:
-- el idioma nunca se guardaba en ningún sitio (el selector solo cambiaba la URL) y el trigger
-- que dispara el push no mandaba ningún idioma a la API. Ahora la app guarda en profiles.locale
-- el idioma con el que navega cada persona (ver src/app/[locale]/layout.tsx) y el trigger se lo
-- pasa a /api/push/dispatch, que ya sabe traducir (es/ca/en) con el mismo catálogo de textos que
-- usa la lista de avisos dentro de la app.

-- profiles.locale solo admitía 'es'/'en'; la app ya ofrece 'ca' en el selector de idioma.
alter table public.profiles drop constraint profiles_locale_check;
alter table public.profiles add constraint profiles_locale_check check (locale in ('es', 'ca', 'en'));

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
      body := jsonb_build_object(
        'type', new.type, 'household', new.household_id,
        'title', new.payload ->> 'title', 'detail', new.payload ->> 'detail',
        'lang', (select locale from public.profiles where id = new.user_id),
        'payload', new.payload, 'subs', v_subs));
  exception when others then
    null;
  end;
  return new;
end;
$$;

-- El resumen de la mañana componía su propio título en español («N eventos, N tareas, N tomas»);
-- se deja de guardar (nadie más lo usa: ni la lista de avisos ni ahora el push, que arman el
-- texto en el idioma de cada persona a partir de events/tasks/doses).
create or replace function public.send_morning_digest() returns int
language plpgsql security definer set search_path = public as $$
declare
  d record; v_now timestamp; v_day date; v_hh uuid; n_ev int; n_tk int; n_ds int; total int := 0;
begin
  for d in
    select pd.user_id, pd.hour, coalesce(p.timezone, 'Europe/Madrid') as tz
    from public.push_digest pd join public.profiles p on p.id = pd.user_id
    where pd.enabled
  loop
    begin
      v_now := now() at time zone d.tz;
    exception when others then
      v_now := now() at time zone 'Europe/Madrid';
    end;
    continue when extract(hour from v_now)::int <> d.hour;
    v_day := v_now::date;
    select m.household_id into v_hh from public.household_members m
      where m.user_id = d.user_id and m.status = 'active' order by m.household_id limit 1;
    continue when v_hh is null;

    select count(*) into n_ev
    from public.events e
    join public.event_participants pa on pa.event_id = e.id and pa.user_id = d.user_id and pa.response <> 'declined'
    join public.households h on h.id = e.household_id
    where e.status = 'active' and public.is_active_member(e.household_id, d.user_id)
      and public.event_index_on(e.start_at, e.recurrence, h.timezone, v_day) is not null
      and not exists (select 1 from public.event_exceptions x
                      where x.event_id = e.id and x.occurrence_index = public.event_index_on(e.start_at, e.recurrence, h.timezone, v_day));

    select count(*) into n_tk from public.tasks t
    where t.assignee_id = d.user_id and t.status in ('pending', 'accepted', 'in_progress')
      and public.is_active_member(t.household_id, d.user_id)
      and t.due_at is not null and (t.due_at at time zone d.tz)::date <= v_day;

    select coalesce(sum(cardinality(i.times)), 0) into n_ds from public.health_items i
    where i.subject_user_id = d.user_id and i.kind = 'medication' and i.status = 'active'
      and (i.start_date is null or i.start_date <= v_day) and (i.end_date is null or i.end_date >= v_day);

    continue when n_ev + n_tk + n_ds = 0;
    -- Una sola vez al día por persona.
    insert into public.reminders_sent (kind, ref_id, user_id, key) values ('digest.morning', d.user_id, d.user_id, v_day::text)
    on conflict do nothing;
    continue when not found;
    insert into public.notifications (user_id, household_id, type, ref_id, payload)
    values (d.user_id, v_hh, 'digest.morning', null,
            jsonb_build_object('events', n_ev, 'tasks', n_tk, 'doses', n_ds));
    total := total + 1;
  end loop;
  return total;
end;
$$;
