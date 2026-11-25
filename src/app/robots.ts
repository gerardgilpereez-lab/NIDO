import type { MetadataRoute } from 'next';

/**
 * La app privada no se indexa: solo la portada y la política de privacidad son
 * públicas. Las rutas de la app llevan el idioma delante (/es/panel, /ca/hogar/...),
 * de ahí los comodines.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/info.html', '/privacidad.html', '/condiciones.html'],
      disallow: [
        '/api/',
        '/*/panel',
        '/*/login',
        '/*/registro',
        '/*/olvide',
        '/*/restablecer',
        '/*/unirse',
        '/*/hogar/',
        '/*/auth/',
      ],
    },
    sitemap: 'https://nidohub.app/sitemap.xml',
  };
}
