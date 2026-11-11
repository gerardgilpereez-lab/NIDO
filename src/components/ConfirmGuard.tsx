'use client';

import { useEffect } from 'react';

/** Pide confirmación antes de cualquier botón marcado con `data-confirm="texto"` (borrar, cancelar, retirar...). */
export default function ConfirmGuard() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-confirm]');
      if (el && !window.confirm(el.dataset.confirm ?? '')) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
  return null;
}
