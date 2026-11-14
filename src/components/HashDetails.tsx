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
    check();
    window.addEventListener('hashchange', check);
    return () => window.removeEventListener('hashchange', check);
  }, [hash, openKey]);
  return <details ref={ref} id={id} className={className}>{children}</details>;
}
