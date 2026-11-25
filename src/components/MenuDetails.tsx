'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from '@/i18n/navigation';

/** Menú desplegable (<details>) que se cierra solo: al tocar fuera, con Escape, al elegir un enlace o al cambiar de página. */
export default function MenuDetails({
  className, summaryClassName, summaryLabel, summary, children,
}: { className?: string; summaryClassName?: string; summaryLabel?: string; summary?: React.ReactNode; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();

  useEffect(() => { if (ref.current) ref.current.open = false; }, [pathname]);
  useEffect(() => {
    const outside = (e: Event) => {
      const el = ref.current;
      if (el?.open && !el.contains(e.target as Node)) el.open = false;
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && ref.current) ref.current.open = false; };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key); };
  }, []);

  return (
    <details
      ref={ref}
      className={className}
      onClick={(e) => {
        if (!ref.current) return;
        // Tocar un enlace del menú, o el fondo oscuro de la hoja (un ::before del propio <details>), lo cierra.
        if ((e.target as HTMLElement).closest('a') || e.target === ref.current) { if (e.target === ref.current) e.preventDefault(); ref.current.open = false; }
      }}
    >
      <summary className={summaryClassName} aria-label={summaryLabel}>{summary}</summary>
      {children}
    </details>
  );
}
