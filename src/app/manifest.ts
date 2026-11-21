import type { MetadataRoute } from 'next';

/**
 * Manifest de la PWA. `id` y `scope` fijan la identidad de la app instalada; las
 * categorías y la orientación libre evitan que el sistema la trate como una web suelta.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Nido',
    short_name: 'Nido',
    description: 'Toda la familia, organizada en un solo lugar.',
    lang: 'es',
    dir: 'ltr',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#eaf0f7',
    theme_color: '#2c5282',
    categories: ['productivity', 'lifestyle'],
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
