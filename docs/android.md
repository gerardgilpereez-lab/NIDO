# Nido en Android (TWA)

Nido se publica en Play Store como **TWA** (Trusted Web Activity): la app abre https://nidohub.app a pantalla
completa, sin barra del navegador, y las notificaciones push siguen siendo las de la PWA (sin código nuevo).
Configuración: `android/twa-manifest.json`. **El paquete es `nidohub.app`** (el de la APK instalada y el que autoriza
`/.well-known/assetlinks.json`); no se puede cambiar nunca. Una versión anterior de este documento decía
`app.nidohub.twa`: era la configuración de partida y no se llegó a usar.

## Estado (26-11-2026)
- La APK actual (1.0.0, versionCode 1) se generó con **PWABuilder** y se firmó con `signing.keystore`, que venía en
  el paquete de PWABuilder junto a su contraseña (`signing-key-info.txt`). Ese paquete debe guardarse en
  `CLAVES-NIDO-PRIVADO` con copia de seguridad: sin esa clave no se puede actualizar la app nunca más.
- La huella SHA-256 de esa clave coincide con `assetlinks.json`, así que la app se abre sin barra del navegador.
- Pendiente de la siguiente versión: las barras de Android salen en azul fijo (#3b5f89) y el arranque es claro
  también en modo noche. Valores correctos (ya en `twa-manifest.json`): barra de estado y de navegación
  `#f8f9fc` (día) / `#101820` (noche), separador `#cfdbea` / `#31455e`, fondo de arranque `#f8f9fc`.
- Al regenerar en PWABuilder: mismo paquete `nidohub.app`, **usar la clave existente** (no generar una nueva),
  versionCode 2 y versión 1.1.0.

## Pasos
1. Cuenta de Google Play Console (pago único de 25 USD).
2. Instalar Bubblewrap en el PC: `npm i -g @bubblewrap/cli`; en `android/` ejecutar `bubblewrap init --manifest=https://nidohub.app/manifest.webmanifest` y luego `bubblewrap build` (descarga JDK 17 y Android SDK). Genera `app-release-bundle.aab`.
3. La clave de firma (`nido-android.keystore`) va en CLAVES-NIDO-PRIVADO, NUNCA al repositorio. Si se pierde, no se pueden publicar actualizaciones.
4. Con Play App Signing, copiar la huella SHA-256 que muestra Play Console y publicarla en `/.well-known/assetlinks.json` (si falta, la app muestra la barra del navegador).
5. Prueba interna en Play Console con Ainara y amigos antes de la producción. Play exige política de privacidad (ya existe `/privacidad.html`) e iconos/capturas.
