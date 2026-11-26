'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Al volver a la app tras un rato fuera (otra app, pantalla bloqueada), refresca los datos en
 * segundo plano: con las secciones en caché, sin esto podrían verse cambios de otros miembros
 * con retraso. Lo que ya está en pantalla se queda mientras llega lo nuevo.
 */
export default function FreshOnReturn({ afterSeconds = 30 }: { afterSeconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    let hiddenAt = 0;
    const onChange = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > afterSeconds * 1000) router.refresh();
      hiddenAt = 0;
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, [router, afterSeconds]);
  return null;
}
