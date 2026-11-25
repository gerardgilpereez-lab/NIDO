'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Las direcciones de un hogar llevan su nombre (/es/hogar/casa-gerard-y-ainara/calendario) y no
 * el uuid. El proxy ya redirige los enlaces con uuid al cargar la página, pero tras una acción
 * (crear el hogar, guardar algo) la app navega sin pasar por ahí. Este componente cambia la
 * barra de direcciones al nombre sin recargar nada ni añadir una entrada al historial.
 */
export default function PrettyUrl({ id, slug }: { id: string; slug: string }) {
  const pathname = usePathname();
  useEffect(() => {
    if (!slug || !pathname.includes(`/hogar/${id}`)) return;
    const next = pathname.replace(`/hogar/${id}`, `/hogar/${slug}`) + window.location.search + window.location.hash;
    window.history.replaceState(window.history.state, '', next);
  }, [id, slug, pathname]);
  return null;
}
