import { headers } from 'next/headers';

/**
 * Origen (protocolo + dominio) del sitio, usado para construir enlaces que se
 * envían fuera de la app: correos (confirmación, restablecer contraseña),
 * invitaciones a un hogar y el feed de calendario (.ics / webcal).
 *
 * Usa NEXT_PUBLIC_SITE_URL si está definida (fijada en Vercel solo en
 * Producción) para no depender de la cabecera Host de la petición, que puede
 * variar según el dominio con el que se acceda. Si no está definida
 * (desarrollo local, vistas previas de Vercel), cae en la cabecera Host.
 */
export async function siteOrigin(): Promise<string | null> {
  const envUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (envUrl) return envUrl.replace(/\/$/, '');

  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  if (!host) return null;
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}
