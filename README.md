# Nido

App familiar para organizar hogar, tareas, compras, gastos y cuidados. Web instalable en el móvil (PWA), en español e inglés.
Estado: **Fase 1** (hogares y permisos): cuentas, hogares, invitaciones con caducidad, menores y dependientes gestionados, roles, permisos por módulo y acción, cuidadores con acceso temporal y auditoría.

## Qué necesitas
1. **Node.js 22 o superior** (https://nodejs.org, versión LTS).
2. Una cuenta gratuita en **Supabase** (https://supabase.com). Crea un proyecto y elige región de la UE (p. ej. Frankfurt).

## Puesta en marcha (Windows, desde esta carpeta)
1. `npm install`
2. Copia `.env.example` a `.env.local` y rellena la URL y la clave *anon* (Supabase → Project Settings → API).
3. En Supabase → SQL Editor, ejecuta en orden `supabase/migrations/0001_init.sql` y `supabase/migrations/0002_permissions_invitations.sql` (Supabase avisará de operaciones «destructivas» en la segunda: son dos `drop policy` de políticas de la Fase 0 que se sustituyen; es correcto).
4. En Supabase → Authentication → Providers, deja *Email* activo. Para probar rápido puedes desactivar "Confirm email"; para producción, déjalo activado.
5. `npm run dev` y abre http://localhost:3000

## Comandos
| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Compilación de producción |
| `npm run lint` | Revisión de estilo |
| `npm run typecheck` | Revisión de tipos |
| `npm test` | Todas las pruebas (incluye las de seguridad contra una base PostgreSQL real que se levanta sola) |
| `npm run test:unit` | Solo pruebas rápidas, sin base de datos |
| `npm run gen:permissions` | Regenera el SQL de la matriz de permisos desde `src/lib/permissions.ts` |

## Estructura
- `src/app/[locale]/` páginas (inicio, login, registro, panel) y acciones de servidor.
- `src/i18n/` y `src/messages/` español/inglés (toda la interfaz sale de aquí).
- `src/lib/` validación (zod), configuración y cliente Supabase.
- `src/proxy.ts` rutas por idioma y refresco de sesión.
- `src/lib/permissions.ts` matriz de permisos por rol (fuente de verdad; el SQL se genera y se comprueba con una prueba).
- `src/app/[locale]/hogar/` pantalla del hogar (miembros, invitaciones, perfiles gestionados, actividad) y sus acciones.
- `src/app/[locale]/unirse/` unirse con un código.
- `supabase/migrations/` base de datos con RLS (seguridad por filas).
- `tests/db/` pruebas de autorización contra PostgreSQL real.
- `docs/decisiones.md` decisiones de producto y limitaciones.

## Seguridad en esta fase
- Todas las tablas tienen RLS: un usuario solo ve los hogares de los que es miembro.
- Altas de hogares y miembros solo mediante funciones del servidor (`create_household`); el cliente no puede escribir roles ni auditoría.
- La clave *anon* es pública por diseño; **nunca** pongas la clave `service_role` en el código ni en `.env.local` de la web.

## Roles y permisos (Fase 1)
| Rol | Puede |
|---|---|
| Propietario | Todo. No se puede retirar ni abandonar el hogar. |
| Administrador | Todo salvo tocar al propietario, a otros administradores o nombrar administradores. |
| Adulto | Calendario, tareas, compras, gastos, documentos y chat; ver/crear/editar perfiles de menores. Salud: solo si se concede. |
| Adolescente | Calendario, tareas, compras (ver/crear/editar/confirmar), chat; ve a la familia. Sin gastos. |
| Solo lectura | Ver calendario, tareas, compras y miembros. |
| Cuidador invitado | Nada por defecto; se le concede lo necesario. **Nunca** gastos, miembros ni ajustes. Exige fecha de fin. |

Invitaciones: código de un solo uso (formato `XXXX-XXXX-XXXX`), caduca, se puede anular y solo se guarda su hash. Retirar a alguien o que caduque su acceso le quita el acceso al instante.

## Fase 2
Pantallas: Hoy, Calendario, Tareas, Responsabilidades (pestañas del hogar). Aplica `supabase/migrations/0003_planner.sql` (ya aplicada en el proyecto Nido).

## Fase 3
Pestaña Compra: listas y artículos (marcar, quitar, archivar). Migración `0004_shopping.sql` (aplicada en Nido). Los permisos usan el módulo `shopping` (adultos y adolescentes editan; lector solo ve; cuidadores no ven).

## Fase 4
Pestaña Gastos (solo adultos): reparto en céntimos exacto, saldos, pagos entre adultos. Migración `0005_expenses.sql` (aplicada en Nido).

## Fase 5
Pestaña Salud: medicación con registro de tomas, alergias, condiciones y notas; acceso por persona para cuidadores. Migración `0006_health.sql` (aplicada en Nido).

## Fase 6
Pestaña Documentos: subida de PDF/imágenes/Word (máx. 10 MB) a un bucket privado, descarga por enlace firmado de 60 s y avisos de caducidad en Hoy. Migración `0007_documents.sql` (aplicada en Nido).

## Fase 7
Pestaña Chat: un canal por hogar, con no leídos en la pestaña y recarga automática cada 8 s. Migración `0008_chat.sql` (aplicada en Nido).

## Publicar en producción
El proyecto de Vercel (`nido-6dbf/nido`) está conectado al repositorio de GitHub: cada
`git push origin main` despliega solo en https://nidohub.app (unos 30 s). Las claves de push
(VAPID y `PUSH_SECRET`) están en las variables de entorno de Vercel; la copia local vive fuera
del repositorio, en `../CLAVES-NIDO-PRIVADO/`. Nunca se suben a git.
