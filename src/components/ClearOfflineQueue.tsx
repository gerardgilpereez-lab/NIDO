'use client';

import type { FormEvent, ReactNode } from 'react';

/**
 * La lista de la compra guarda en localStorage (sin ligar al usuario) los
 * artículos marcados sin conexión aún por sincronizar (ver OfflineShopping).
 * Al cerrar sesión o borrar la cuenta, si queda algo pendiente, se perdería
 * silenciosamente al cambiar de persona en el mismo móvil o navegador.
 * Este envoltorio limpia esa cola justo antes de enviar el formulario.
 */
export default function ClearOfflineQueue({ action, className, children }: { action: (formData: FormData) => void; className?: string; children: ReactNode }) {
  const onSubmit = (_e: FormEvent<HTMLFormElement>) => {
    try { localStorage.removeItem('nido-shop-queue'); } catch { /* sin almacenamiento */ }
  };
  return <form action={action} className={className} onSubmit={onSubmit}>{children}</form>;
}
