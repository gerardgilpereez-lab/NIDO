-- Auditoría: las escrituras bancarias son solo del servidor (clave de servicio), como declara 0046.
-- Estaban concedidas a `authenticated`: cualquier miembro con permiso de gastos podía escribir saldos y
-- transacciones por RPC sin pasar por el servidor.
-- NOTA para cuando se conecte la banca: estas funciones comprueban permisos con auth.uid(), que con la
-- clave de servicio es NULL. La ruta de servidor deberá validar el permiso del usuario ella misma y llamar
-- a variantes que reciban el usuario por parámetro (hoy ningún código de src/ las invoca).
revoke execute on function public.bank_start(uuid, text, text, timestamptz), public.bank_link(uuid, text, jsonb),
  public.bank_sync_account(uuid, bigint, jsonb), public.bank_disconnect(uuid) from public, anon, authenticated;
grant execute on function public.bank_start(uuid, text, text, timestamptz), public.bank_link(uuid, text, jsonb),
  public.bank_sync_account(uuid, bigint, jsonb), public.bank_disconnect(uuid) to service_role;
