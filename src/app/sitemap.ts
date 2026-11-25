import type { MetadataRoute } from 'next';

/** Solo las páginas públicas: la app en sí es privada y va con noindex. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = 'https://nidohub.app';
  return [
    { url: `${base}/info.html`, changeFrequency: 'monthly', priority: 1 },
    { url: `${base}/privacidad.html`, changeFrequency: 'yearly', priority: 0.4 },
    { url: `${base}/condiciones.html`, changeFrequency: 'yearly', priority: 0.4 },
  ];
}
