-- Las «responsabilidades continuas» se migraron a tareas-rutina en 0029_routines_in_tasks.sql
-- ("La tabla `responsibilities` se conserva, sin uso."). Ya no queda ningún sitio en el código
-- (ni ningún cron activo: nido-responsibilities se desprogramó en esa misma migración) que la
-- use, así que se elimina del todo junto con sus funciones y su política.

drop function if exists public.remind_responsibilities();
drop function if exists public.set_responsibility_weekdays(uuid, int[]);
drop function if exists public.update_responsibility(uuid, uuid, uuid, date, boolean);
drop function if exists public.create_responsibility(uuid, text, text, uuid, uuid, text, date);

drop policy if exists responsibilities_select on public.responsibilities;
drop table if exists public.responsibilities;
