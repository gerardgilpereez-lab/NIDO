import type { MetadataRoute } from 'next';

/**
 * Nido no está listado en buscadores: es accesible solo para quien tenga el enlace.
 * No se bloquea el rastreo (Disallow) a propósito: así los buscadores pueden leer el
 * noindex (cabecera X-Robots-Tag y meta) y retirar lo que ya tuvieran guardado.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/' } };
}
