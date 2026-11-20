-- Desde 0033_hardening.sql no existe profiles_update_own: nadie escribe profiles
-- directamente. Pero src/app/[locale]/layout.tsx hacía un UPDATE a profiles.locale
-- desde el cliente, que RLS rechaza sin aviso. Como los avisos push leen ese campo
-- (0040_push_locale.sql), seguían saliendo siempre en español.
-- Esta función lo guarda solo para la persona autenticada, sin reabrir UPDATE a profiles.

create or replace function public.set_my_locale(p_locale text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'forbidden';
  end if;
  if p_locale not in ('es', 'ca', 'en') then
    raise exception 'invalid locale';
  end if;
  update public.profiles
     set locale = p_locale, updated_at = now()
   where id = auth.uid()
     and locale is distinct from p_locale;
end;
$$;

revoke all on function public.set_my_locale(text) from public, anon;
grant execute on function public.set_my_locale(text) to authenticated;
