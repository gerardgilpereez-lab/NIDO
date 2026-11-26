'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** `<details>` que se abre solo cuando la dirección lleva su ancla (#id) o `openOn`, y se reabre al cambiar `openKey` (p. ej. el día elegido). */
export default function HashDetails({ id, openOn, openKey, className, children }: {
  id: string; openOn?: string; openKey?: string; className?: string; children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const hash = openOn ?? id;
  useEffect(() => {
    const check = () => { if (ref.current && window.location.hash === `#${hash}`) ref.current.open = true; };
    // Un enlace a la misma ancla que ya está en la dirección no dispara hashchange (p. ej. pulsar
    // otra vez «Tarea» en el botón + tras cerrar la hoja): se abre también al tocarlo.
    const onClick = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest('a') : null;
      if (!a || !ref.current) return;
      const url = new URL(a.href, window.location.href);
      if (url.hash === `#${hash}` && url.pathname === window.location.pathname && url.hash === window.location.hash) ref.current.open = true;
    };
    check();
    window.addEventListener('hashchange', check);
    document.addEventListener('click', onClick);
    return () => { window.removeEventListener('hashchange', check); document.removeEventListener('click', onClick); };
  }, [hash, openKey]);
  return <details ref={ref} id={id} className={className}>{children}</details>;
}
