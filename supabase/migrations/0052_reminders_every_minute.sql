-- Recordatorios a su hora (26-11-2026). Las tareas programadas corrían cada 15 minutos, así que un
-- aviso «30 min antes» podía llegar hasta 15 minutos tarde. Ahora las que avisan de algo con hora
-- corren cada minuto. No hay avisos repetidos: cada aviso se apunta en reminders_sent (por clave)
-- y no se vuelve a enviar. El resumen de la mañana va por horas: basta con cada 5 minutos.
-- cron.schedule con un nombre que ya existe solo cambia su horario.
do $$ begin
  perform cron.schedule('nido-reminders', '* * * * *', 'select public.send_reminders()');
  perform cron.schedule('nido-recurring', '* * * * *', 'select public.remind_recurring_events()');
  perform cron.schedule('nido-managed-doses', '* * * * *', 'select public.remind_managed_doses()');
  perform cron.schedule('nido-digest', '*/5 * * * *', 'select public.send_morning_digest()');
exception when others then
  raise notice 'pg_cron no disponible (entorno de pruebas)';
end $$;

-- Servidor siempre despierto: tras unos minutos sin visitas, Vercel duerme la app y la primera
-- apertura tardaba ~1,5 s más. Cada 3 minutos se visita la página de entrar (sin sesión, no toca
-- datos). La dirección sale de push_url (app_settings), la misma que usan los avisos.
create or replace function public.keep_warm() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_url text;
begin
  select replace(value, '/api/push/dispatch', '/es/login') into v_url from public.app_settings where key = 'push_url';
  if v_url is null then return; end if;
  perform net.http_get(url := v_url);
exception when others then
  null; -- nunca debe fallar por esto
end;
$$;
revoke all on function public.keep_warm() from public, anon, authenticated;

do $$ begin
  perform cron.schedule('nido-keep-warm', '*/3 * * * *', 'select public.keep_warm()');
exception when others then
  raise notice 'pg_cron no disponible (entorno de pruebas)';
end $$;
