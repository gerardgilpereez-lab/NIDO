# Nido en Android (TWA)

Nido se publica en Play Store como **TWA** (Trusted Web Activity): la app abre https://nidohub.app a pantalla
completa, sin barra del navegador, y las notificaciones push siguen siendo las de la PWA (sin código nuevo).
Configuración de partida: `android/twa-manifest.json` (packageId `app.nidohub.twa`, no se puede cambiar tras publicar).

## Pasos
1. Cuenta de Google Play Console (pago único de 25 USD).
2. Instalar Bubblewrap en el PC: `npm i -g @bubblewrap/cli`; en `android/` ejecutar `bubblewrap init --manifest=https://nidohub.app/manifest.webmanifest` y luego `bubblewrap build` (descarga JDK 17 y Android SDK). Genera `app-release-bundle.aab`.
3. La clave de firma (`nido-android.keystore`) va en CLAVES-NIDO-PRIVADO, NUNCA al repositorio. Si se pierde, no se pueden publicar actualizaciones.
4. Con Play App Signing, copiar la huella SHA-256 que muestra Play Console y publicarla en `/.well-known/assetlinks.json` (si falta, la app muestra la barra del navegador).
5. Prueba interna en Play Console con Ainara y amigos antes de la producción. Play exige política de privacidad (ya existe `/privacidad.html`) e iconos/capturas.
