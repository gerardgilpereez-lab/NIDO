import createMiddleware from 'next-intl/middleware';
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { routing } from './i18n/routing';

const handleI18n = createMiddleware(routing);

// Direcciones legibles: /es/hogar/casa-gerard-y-ainara/calendario. Por dentro la app sigue
// trabajando con el uuid del hogar: aquí se traduce uno a otro. Las direcciones antiguas con
// uuid (enlaces guardados, avisos push) saltan solas a la versión con nombre.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOGAR = new RegExp(`^/(${routing.locales.join('|')})/hogar/([^/]+)(/.*)?$`);
const TTL_MS = 10 * 60 * 1000;
const seen = new Map<string, { value: string; at: number }>();

type Db = ReturnType<typeof createServerClient>;

/** uuid -> slug (by 'id') o slug -> uuid (by 'slug'). Null si no existe o no es visible para esa persona. */
async function lookupHousehold(db: Db, uid: string | null, by: 'id' | 'slug', key: string): Promise<string | null> {
  // La caché es por persona: lo que una puede ver nunca se sirve a otra (RLS decide la visibilidad).
  // Sin identidad verificada no se usa caché.
  const k = `${uid}:${by}:${key}`;
  const hit = uid ? seen.get(k) : undefined;
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const { data } = await db.from('households').select('id, slug').eq(by, key).limit(1).maybeSingle();
  const value = data ? (by === 'id' ? (data.slug as string | null) : (data.id as string)) : null;
  if (uid && value && data) {
    seen.set(`${uid}:id:${data.id}`, { value: data.slug as string, at: Date.now() });
    seen.set(`${uid}:slug:${data.slug}`, { value: data.id as string, at: Date.now() });
    if (seen.size > 500) seen.clear();
  }
  return value;
}

export async function proxy(request: NextRequest) {
  // Un nonce nuevo por petición: Next lo coloca automáticamente en sus scripts y estilos
  // inline cuando ve este header, así que la app no necesita 'unsafe-inline' en script-src.
  const nonce = Buffer.from(globalThis.crypto.randomUUID()).toString('base64');
  const isDev = process.env.NODE_ENV === 'development';
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data: blob:",
    "connect-src 'self' https://*.supabase.co",
    "font-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'self'",
  ].join('; ');

  // El middleware de next-intl debe ver los mismos headers que el renderizado.
  request.headers.set('x-nonce', nonce);
  request.headers.set('Content-Security-Policy', csp);

  const response = handleI18n(request);
  response.headers.set('Content-Security-Policy', csp);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const route = HOGAR.exec(request.nextUrl.pathname);
  const slugRoute = route && !UUID.test(route[2]) ? route : null;
  const toPanel = () => NextResponse.redirect(new URL(`/${route?.[1] ?? routing.defaultLocale}/panel`, request.url));
  // Visitas sin sesión (portada, entrar, registro): no hay nada que refrescar.
  if (!url || !anonKey || !request.cookies.getAll().some((c) => c.name.startsWith('sb-'))) {
    return slugRoute ? toPanel() : response;
  }

  // Refresca la sesión de Supabase y devuelve las cookies actualizadas.
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value, options }) => {
          request.cookies.set(name, value);
          response.cookies.set(name, value, options);
        });
      },
    },
  });
  // getClaims refresca la sesión si ha caducado (igual que getUser) pero verifica el token aquí
  // mismo con la clave pública ES256 (en caché), sin una llamada a Supabase Auth en cada página.
  const { data: claimsData } = await supabase.auth.getClaims();
  const uid = typeof claimsData?.claims?.sub === 'string' ? claimsData.claims.sub : null;
  if (!route) return response;

  // Devuelve otra respuesta conservando las cookies de sesión recién refrescadas y la CSP.
  const carry = (next: NextResponse) => {
    response.cookies.getAll().forEach((c) => next.cookies.set(c));
    next.headers.set('Content-Security-Policy', csp);
    return next;
  };
  const [, locale, seg, rest = ''] = route;
  if (slugRoute) {
    const id = await lookupHousehold(supabase, uid, 'slug', seg).catch(() => null);
    if (!id) return carry(toPanel());
    const target = request.nextUrl.clone();
    target.pathname = `/${locale}/hogar/${id}${rest}`;
    return carry(NextResponse.rewrite(target, { request: { headers: request.headers } }));
  }
  // Navegaciones y precargas dentro de la app (cabecera RSC): sin redirección, que costaba un
  // viaje de ida y vuelta más en cada toque. La barra de direcciones la pone bonita PrettyUrl.
  const inApp = request.headers.has('rsc') || request.headers.has('next-router-prefetch');
  if ((request.method === 'GET' || request.method === 'HEAD') && !inApp) {
    const slug = await lookupHousehold(supabase, uid, 'id', seg).catch(() => null);
    if (slug) {
      const target = request.nextUrl.clone();
      target.pathname = `/${locale}/hogar/${slug}${rest}`;
      return carry(NextResponse.redirect(target, 307));
    }
  }
  return response;
}

export const config = {
  matcher: ['/((?!api|_next|_vercel|.*\\..*).*)'],
};
