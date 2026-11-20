import createNextIntlPlugin from 'next-intl/plugin';
import type { NextConfig } from 'next';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const isProd = process.env.NODE_ENV === 'production';

// CSP only in production (dev tooling needs eval/websockets).
//
// script-src 'unsafe-inline': Next.js (App Router, con Turbopack) inyecta en cada página
// varios <script> inline con los datos de hidratación (self.__next_f.push(...)), que cambian
// en cada petición. No se pueden fijar con un hash (el contenido varía) y quitarlo sin más
// rompería toda la interactividad del cliente. La alternativa correcta es un nonce por
// petición generado en el middleware (src/proxy.ts) y propagado hasta el layout — se deja
// pendiente como mejora aparte porque antes hay que comprobar, con un despliegue de prueba,
// que ese nonce llega intacto a través del middleware de next-intl (que no es cosa nuestra)
// sin romper la detección de idioma en producción.
//
// style-src: ya no hace falta 'unsafe-inline'. Los únicos 4 estilos inline que tenía la app
// (anchos de campo fijos y la barra de gasto) se pasaron a clases CSS (ver globals.css).
const appCsp = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://*.supabase.co",
  "script-src 'self' 'unsafe-inline'",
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
  "script-src 'self' 'sha256-ma/RECEmYPqnprljNddn4xL32Uan/G0IzgDv70R0Bhk='",
  "style-src 'self' 'sha256-TEJmrA8HYKxclsOlIMf89gVLbh+Mm58h8tl/Bz9izT0='",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
].join('; ');

const privacidadHtmlCsp = [
  "default-src 'self'",
  "script-src 'self' 'sha256-+mwrlT5Q+MOP1H2aQ2eacHiYndTqIlnupxDWlvLXVf0='",
  "style-src 'self' 'sha256-N0qCKuyxyPKtiN9PRbE4/a47wLHhWecKpUJ4nZUY4CE='",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
].join('; ');

// Las rutas /api no sirven HTML: nada de script/style necesita ejecutarse en el navegador.
const apiCsp = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";

const baseSecurityHeaders = [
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
      { source: '/fonts/:path*', headers: longCache },
    ];
  },
  experimental: { serverActions: { bodySizeLimit: '11mb' } },
};

export default withNextIntl(nextConfig);
