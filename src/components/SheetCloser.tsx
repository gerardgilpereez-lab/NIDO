'use client';

import { useEffect } from 'react';
import { usePathname } from '@/i18n/navigation';

const SHEETS = 'details.section[open], details.plan-add[open], details.addday[open]';
const mobile = () => window.matchMedia('(max-width: 959.98px)').matches;

/**
 * En el móvil, los desplegables de crear/editar se muestran como hojas que suben desde abajo
 * (ver «Hojas» en globals.css). Este componente las cierra al tocar el fondo oscuro, con
 * Escape o al cambiar de página. El fondo es un ::before del propio <details>, así que el toque
 * no llega a lo que hay debajo.
 */
export default function SheetCloser() {
  const pathname = usePathname();

  useEffect(() => {
    document.querySelectorAll<HTMLDetailsElement>(SHEETS).forEach((d) => { d.open = false; });
  }, [pathname]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!mobile()) return;
      const sheet = e.target instanceof HTMLDetailsElement && e.target.matches(SHEETS) ? e.target : null;
      if (!sheet) return;
      // El toque cae en el propio <details> (no en su contenido): si es por encima de la hoja, es el fondo.
      if (e.clientY < sheet.getBoundingClientRect().top) {
        e.preventDefault();
        sheet.open = false;
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !mobile()) return;
      document.querySelectorAll<HTMLDetailsElement>(SHEETS).forEach((d) => { d.open = false; });
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('click', onClick); document.removeEventListener('keydown', onKey); };
  }, []);

  return null;
}
