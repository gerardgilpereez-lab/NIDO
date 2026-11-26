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
