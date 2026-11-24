# Nido

App familiar para organizar el hogar: calendario, tareas y rutinas, compra sin conexión,
Economía simple, salud, chat y avisos en el móvil. Web instalable (PWA) en español, catalán e inglés.

**Estado actual (20-11-2026):** en producción en <https://nidohub.app>. No hay una fase numerada
de funcionalidad en desarrollo: las fases 0–7 están implementadas (con Documentos desactivado y
Farmacías/Rutinas redirigidas), la Economía antigua se archivó en la etiqueta `economia-v1` y se
sustituyó por «Economía simple». La fase activa es de **consolidación**: PWA, push en el idioma de
cada persona, CSP, accesibilidad y cierre de detalles. La fase 8 (IA) no está empezada.

La identidad visual es **Nordic Slate & Soft Sky**: blanco roto cálido, azul pizarra (`#3B4D61`), azul
cielo pastel y acento activo `#2B6CB0`, con titulares serif **Newsreader** y UI **Jakarta**. La misma
paleta y tipografía se usan en la portada y en el interior de la app (saludo editorial, avatar, tira
semanal, checkboxes circulares y tarjetas muy aireadas). El símbolo sigue siendo el nido tejado.

La app incluye buscador global, resumen del día, estados vacíos con una acción clara, notificaciones con
enlace directo al módulo, exportación del historial de salud y auditoría completa para administradores.

## Qué necesitas

1. **Node.js 22 o superior** (versión LTS).
2. Una cuenta gratuita en **Supabase** con proyecto en región de la UE (p. ej. Frankfurt).
3. Para desplegar, un proyecto de Vercel conectado al repositorio de GitHub.

## Puesta en marcha (Windows, desde esta carpeta)

1. `npm install`
2. Copia `.env.example` a `.env.local` y rellena la URL y la clave *anon* de Supabase
   (Project Settings → API). La clave `service_role` **nunca** se pone en la web.
3. En Supabase → SQL Editor, ejecuta las migraciones de `supabase/migrations/` en orden
   (de `0001` a `0050`). Algunas son cambios de esquema y el editor pide confirmación manual.
4. En Supabase → Authentication → Providers, deja *Email* activo. En pruebas puedes desactivar
   la confirmación de correo; en producción debe estar activada.
5. `npm run dev` y abre <http://localhost:3000>.

En producción las migraciones no se aplican solas: se ejecutan a mano desde el SQL Editor.
Ya están aplicadas y verificadas `0040_push_locale.sql`, `0049_economia_simple.sql` y
`0050_set_my_locale.sql`. Queda revisar si proceden `0041`, `0042` y `0044` (son de la Economía
antigua, archivada).

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Compilación de producción |
| `npm run lint` | Revisión de estilo |
| `npm run typecheck` | Revisión de tipos |
| `npm run test:unit` | Pruebas rápidas (CSP, permisos, push, PWA, SEO, etc.); **135 pasan** |
| `npm run test:db` | Pruebas de autorización contra PostgreSQL real |
| `npm test` | Unitarias + de base de datos |
| `npm run test:e2e` | E2E con Playwright: páginas públicas, offline, login, flujos autenticados, accesibilidad y presupuesto de Web Vitals |
| `npm run gen:permissions` | Regenera el SQL de la matriz de permisos desde `src/lib/permissions.ts` |

Nota: en este Windows `npm test` no puede iniciar la base embebida porque falta el paquete
nativo `@embedded-postgres/windows-x64` (las 197 pruebas de base de datos quedan sin ejecutar
aquí). Las unitarias y la compilación sí pasan.

CI: `.github/workflows/ci.yml` ejecuta en cada push/PR a `main` tres trabajos: tipos, lint,
unitarias y build; pruebas de base de datos en Linux (donde sí se instala el binario nativo de
PostgreSQL embebido); y E2E de humo con Playwright en Chromium. La primera vez que se ejecutan
las E2E en local hace falta `npx playwright install chromium`.

## Estructura

- `src/app/[locale]/` — páginas y acciones de servidor (hogar, panel, login, registro, unirse, buscar).
- `src/app/[locale]/hogar/[id]/` — módulos del hogar: hoy, calendario, tareas, compra, gastos,
  salud, chat, miembros; documentos y farmacias conservan rutas de redirección/compatibilidad.
- `src/components/` — componentes compartidos. Los relevantes para la PWA son
  `RegisterServiceWorker.tsx` (registra `/sw.js` en toda la app), `PushToggle.tsx` (suscripción
  a push), `ConnectionNotice.tsx` (aviso al perder conexión) y `ClearOfflineQueue.tsx` (borra
  cola y caché al cerrar sesión o borrar cuenta).
- `src/i18n/` y `src/messages/` — español, catalán e inglés.
- `src/lib/permissions.ts` — matriz de permisos (fuente de verdad; el SQL se genera y se comprueba).
- `src/lib/budget.ts` — reparto recomendado de la Economía simple.
- `src/proxy.ts` — rutas por idioma y refresco de sesión.
- `public/info.html` y `public/privacidad.html` — portada y privacidad, con CSP por hash.
- `public/offline.html`, `public/sw.js`, `src/app/manifest.ts` — PWA, página sin conexión y compra offline.
- `supabase/migrations/` — esquema, RLS y funciones (`0001`–`0050`).
- `tests/`, `tests/db/`, `tests/e2e/` — pruebas unitarias, de base de datos y E2E (Supabase simulado en
  memoria, axe para accesibilidad y presupuesto de Web Vitals; no usan el proyecto real).
- `docs/decisiones.md` — decisiones de producto, limitaciones e historial de fases.

## Seguridad

- Todas las tablas tienen RLS: cada persona solo ve los hogares de los que es miembro.
- El cliente no escribe tablas protegidas: altas y cambios pasan por funciones del servidor.
  En concreto, el idioma se guarda con la RPC `set_my_locale(text)` (`SECURITY DEFINER`,
  ejecutable solo por `authenticated`), para que los push salgan en es/ca/en.
- CSP por tipo de ruta: hashes exactos en `info.html` y `privacidad.html`, `default-src 'none'`
  en `/api/*`. En el resto de la app `src/proxy.ts` genera un **nonce por petición** y Next lo
  aplica a sus scripts de hidratación; no hay `'unsafe-inline'` en `script-src` ni en `style-src`.
- La clave *anon* es pública por diseño; la `service_role` no aparece en el código ni en
  `.env.local`. Los secretos de push viven en variables de Vercel y su copia local fuera del repo.

## Roles y permisos

| Rol | Puede |
|---|---|
| Propietario | Todo. No se puede retirar ni abandonar el hogar. |
| Administrador | Todo salvo tocar al propietario, a otros administradores o nombrar administradores. |
| Adulto | Calendario, tareas, compras, Economía, chat y su plan personal; salud según permisos. |
| Adolescente | Calendario, tareas, compras y chat; sin Economía. |
| Solo lectura | Ver calendario, tareas, compra y miembros. |
| Cuidador invitado | Nada por defecto; se le concede lo necesario. Nunca Economía, miembros ni ajustes. Exige fecha de fin. |

Invitaciones: código de un solo uso (`XXXX-XXXX-XXXX`), con caducidad, anulable y guardado solo
como hash. Se comparte con un enlace (`/unirse?codigo=…`) que pasa por login o registro y conserva
el código aunque la cuenta se confirme por correo desde otro dispositivo. Retirar a alguien o
caducar su acceso le quita el acceso al instante.

## Funcionalidad por fases

| Fase | Estado |
|---|---|
| 0–1 — Hogares, roles, permisos e invitaciones | Hecha |
| 2 — Hoy, calendario, tareas y rutinas | Hecha (Rutinas vive dentro de Tareas) |
| 3 — Compra, incluida sin conexión | Hecha |
| 4 — Gastos | Sustituida por Economía simple |
| 5 — Salud, cuidadores y personas sin cuenta | Hecha |
| 6 — Documentos | Código y tablas conservados, pero desactivados (`FEATURES.documents = false`) |
| 7 — Chat | Hecha |
| 8 — IA | No empezada |
| Economía v1 (fases 1–5: reparto, contratos, banca, previsión, CSV) | Archivada en la etiqueta `economia-v1`; tablas antiguas intactas |
| Economía simple | Sueldo, fijos y reparto recomendado; planes «Mi plan» y «Hogar»; migración `0049` |
| Consolidación actual | Primer uso guiado, PWA sin conexión, push localizado, CSP con nonce, E2E autenticados y arreglos de producción (20-11-2026) |

Farmacias de guardia está desactivado y su URL lleva a Hoy; Responsabilidades redirige a
`/tareas#rutinas`. Banca sigue oculta (`FEATURES.banking = false`).

## Despliegue y dominio

El proyecto de Vercel (`nido-6dbf/nido`) está conectado a
`github.com/gerardgilpereez-lab/NIDO`: cada `git push origin main` despliega
<https://nidohub.app> en ~30 s. Las variables de entorno (incluidas VAPID y `PUSH_SECRET`) están
en Vercel; la copia local vive fuera del repositorio. Para publicar, haz el push y confirma en
Deployments que el despliegue esté en **Ready** antes de comprobar la web.

## Pendientes conocidos (revisión del 20-11-2026)

- Las E2E cubren las páginas públicas, el login, la página sin conexión, crear hogar e invitar/unirse;
  faltan los flujos de compra, salud y push.
- No hay monitorización de errores ni analítica; un fallo en producción se detecta por aviso de
  una persona, no por una alerta. Sentry y el uptime quedan pendientes de cuenta externa.
- En este Windows `npm test` no puede levantar PostgreSQL embebido; el CI en Linux sí lo hace.
- Queda revisar si proceden las migraciones antiguas `0041`, `0042` y `0044`.
