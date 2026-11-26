import createNextIntlPlugin from 'next-intl/plugin';
import type { NextConfig } from 'next';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const isProd = process.env.NODE_ENV === 'production';

// CSP only in production (dev tooling needs eval/websockets).
//
// script-src sin 'unsafe-inline': las páginas de la app reciben su CSP con nonce desde
// src/proxy.ts (Next inyecta el nonce en los scripts de hidratación automáticamente).
// Esta regla general queda como respaldo para archivos públicos sin nonce (offline.html,
// iconos, fuentes): no necesitan scripts inline. Las rutas /api y las páginas con hash
// (info.html, privacidad.html) tienen reglas propias más abajo.
//
// style-src: ya no hace falta 'unsafe-inline'. Los únicos 4 estilos inline que tenía la app
// (anchos de campo fijos y la barra de gasto) se pasaron a clases CSS (ver globals.css).
const appCsp = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://*.supabase.co",
  "script-src 'self'",
  "style-src 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
].join('; ');

// info.html y privacidad.html son HTML estático (sin React, sin next-intl): su único
// <script> y <style> inline son fijos en cada archivo, así que sí se pueden fijar por hash
// exacto y quitar 'unsafe-inline' del todo. Si se edita el contenido de esos archivos, estos
// hashes hay que recalcularlos (python3 -c con hashlib.sha256 sobre el contenido exacto entre
// las etiquetas) o el navegador bloqueará el script/estilo.
const infoHtmlCsp = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "script-src 'self' 'sha256-LjzMtXpe+okCVz8YIycQyZiJc0fieCJ2+5HwFXIh1M0='",
  "style-src 'self' 'sha256-SFRYf4FRXLMls6YYHuTvMa+kt0T9hjSeiVxUPbc1DDU='",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
].join('; ');

const privacidadHtmlCsp = [
  "default-src 'self'",
  "script-src 'self' 'sha256-1zDLgc8wTe5NmhhFySaWAbcqXGaFi+O+kRoHkd5sWcE='",
  "style-src 'self' 'sha256-eaqpd4RREgaZXHPF200gjH/qbLc1x8aXyCKGw++8Y9k='",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
].join('; ');

const condicionesHtmlCsp = [
  "default-src 'self'",
  "script-src 'self' 'sha256-amMiqHmlRjs9pCEQqXNfdcQLmFMUgYN9vV8l7vIAYJo='",
  "style-src 'self' 'sha256-eaqpd4RREgaZXHPF200gjH/qbLc1x8aXyCKGw++8Y9k='",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
].join('; ');

// Las rutas /api no sirven HTML: nada de script/style necesita ejecutarse en el navegador.
const apiCsp = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";

const baseSecurityHeaders = [
  // Nido no es público: ningún buscador debe listarlo. Solo entra quien tenga el enlace.
  { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  ...(isProd ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
];

const withCsp = (csp: string) => (isProd ? [...baseSecurityHeaders, { key: 'Content-Security-Policy', value: csp }] : baseSecurityHeaders);

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    const longCache = [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }];
    // Next aplica todas las reglas que encajen con la ruta, en orden, y la última gana si
    // repiten la misma cabecera — por eso la regla general va primero y las más concretas
    // (api, info.html, privacidad.html) después, para que sean las que manden ahí.
    return [
      { source: '/:path*', headers: withCsp(appCsp) },
      { source: '/api/:path*', headers: withCsp(apiCsp) },
      { source: '/info.html', headers: withCsp(infoHtmlCsp) },
      { source: '/privacidad.html', headers: withCsp(privacidadHtmlCsp) },
      { source: '/condiciones.html', headers: withCsp(condicionesHtmlCsp) },
      { source: '/fonts/:path*', headers: longCache },
    ];
  },
  experimental: {
    serverActions: { bodySizeLimit: '11mb' },
    // Una pestaña ya visitada se vuelve a mostrar al instante durante 30 s (luego se pide de nuevo).
    // Cualquier cambio (acciones con revalidatePath o router.refresh) vacía esta caché.
    // static: secciones precargadas enteras desde la barra inferior (prefetch); 30 s es el mínimo.
    staleTimes: { dynamic: 30, static: 30 },
  },
};

export default withNextIntl(nextConfig);
