'use client';

import type { FormEvent, ReactNode } from 'react';

/**
 * La lista de la compra guarda en localStorage (sin ligar al usuario) los
 * artículos marcados sin conexión aún por sincronizar (ver OfflineShopping), y
 * el service worker guarda además el HTML de /compra en Cache Storage.
 * Al cerrar sesión o borrar la cuenta, si queda algo pendiente, se perdería
 * silenciosamente al cambiar de persona en el mismo móvil o navegador.
 * Este envoltorio limpia ambos sitios justo antes de enviar el formulario.
 */
export default function ClearOfflineQueue({ action, className, children }: { action: (formData: FormData) => void; className?: string; children: ReactNode }) {
  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    try { localStorage.removeItem('nido-shop-queue'); } catch { /* sin almacenamiento */ }
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.filter((key) => key.startsWith('nido-offline-')).map((key) => caches.delete(key)));
      }
    } catch { /* sin Cache Storage */ }
    await action(new FormData(form));
  };
  return <form action={action} className={className} onSubmit={onSubmit}>{children}</form>;
}
