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
    // La app instalada (PWA o Google Play) abre directamente el panel; sin sesión, /panel lleva al login.
    start_url: '/panel',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#f8f9fc',
    theme_color: '#3b5f89',
    categories: ['productivity', 'lifestyle'],
    prefer_related_applications: false,
    shortcuts: [
      { name: 'Mis hogares', short_name: 'Hogares', url: '/panel', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] },
      { name: 'Buscar', short_name: 'Buscar', url: '/buscar', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] },
    ],
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
