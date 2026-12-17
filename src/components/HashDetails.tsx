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
    // Un enlace a esta ancla en la misma sección (p. ej. «Tarea» en el botón +) abre el desplegable
    // sin navegar. Antes navegaba a la dirección con el uuid del hogar y, como la página no cambia,
    // el desplegable no llegaba a abrirse. Se compara solo lo que va detrás de /hogar/<hogar>,
    // porque los enlaces llevan el uuid y la barra de direcciones el nombre del hogar.
    const tail = (p: string) => p.replace(/^\/[a-z]{2}\/hogar\/[^/]+/, '').replace(/\/$/, '');
    const onClick = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest('a') : null;
      if (!a || !ref.current || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const url = new URL(a.href, window.location.href);
      if (url.hash !== `#${hash}` || url.origin !== window.location.origin || tail(url.pathname) !== tail(window.location.pathname)) return;
      // Si el enlace cambia la consulta (p. ej. otro día del calendario: ?fecha=…), es una navegación de verdad:
      // se deja pasar para que la página cargue ese día y el formulario salga con su fecha.
      if (url.search !== window.location.search) return;
      e.preventDefault();
      e.stopPropagation();
      a.closest('details')?.removeAttribute('open'); // cierra el menú del botón + si venía de ahí
      window.history.replaceState(window.history.state, '', `#${hash}`);
      ref.current.open = true;
    };
    check();
    window.addEventListener('hashchange', check);
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('hashchange', check); document.removeEventListener('click', onClick, true); };
  }, [hash, openKey]);
  return <details ref={ref} id={id} className={className}>{children}</details>;
}
