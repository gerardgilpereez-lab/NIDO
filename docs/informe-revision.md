# Informe de revisión de Nido (11-11-2026)

## Lo que ya está top
- **Seguridad**: el cliente solo lee (RLS); toda escritura pasa por funciones SQL que comprueban permisos y dejan auditoría. 189 tests (incluye pruebas contra Postgres real).
- **Modelo de roles y permisos** (propietario, administrador, adulto, adolescente, observador, cuidador con caducidad, menores gestionados).
- **Calendario en vista mensual**, con creación de eventos en el propio día.
- **Formularios rápidos**: fechas con atajos (Hoy, Mañana, Fin de semana…) en todos los menús; opciones avanzadas plegadas.
- **Recuperar contraseña** completo (olvidé / restablecer, sin filtrar si el correo existe).
- **Confirmaciones** antes de acciones destructivas, páginas de error y 404 propias, build limpio.

## Mejorar (por orden de valor)
1. Notificaciones push y recordatorios (medicación, tareas, eventos).
2. Modo sin conexión para la lista de la compra (PWA offline).
3. Resumen mensual y por categoría en Gastos.
4. Botón flotante "+" para no tener formularios debajo de las listas.
5. Probar con un segundo usuario real (Ainara): hoy solo hay un miembro.
6. Campo de caducidad de invitación visible para todos los roles; solo tiene sentido para cuidadores.
7. Proveedor de correo propio (el límite gratuito de Supabase es bajo).

## Sorpresas preparadas (sin tocar producción)
- **Hogares enlazados**: migración `0014_linked_households.sql` + `tests/db/links.test.ts` (8 tests). Código de enlace de un solo uso, pausar/romper al instante desde cualquier lado, solo se ven eventos marcados como compartidos, nunca salud/gastos/documentos/miembros. **No aplicada** a Supabase. Falta la interfaz.

## Preguntas para la mañana
- ¿Aplico la migración 0014 y construyo la interfaz de hogares enlazados?
- ¿Volvemos a añadir localhost a las URLs de redirección de Supabase (para desarrollo)?
- ¿Activamos Deployment Protection en Vercel?
- ¿Reorganizamos la barra inferior de pestañas?
- ¿Qué proveedor de correo prefieres?
- ¿Empezamos por notificaciones push o por modo offline?

## Para publicar
Doble clic en `publicar3.bat` para subir el último lote de mejoras.
