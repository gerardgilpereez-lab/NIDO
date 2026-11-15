'use client';

import { useEffect, useState } from 'react';

// Aviso flotante: se ve aunque el formulario sea largo, se cierra solo (los errores esperan a que se cierren)
// y limpia ?info= / ?error= de la dirección para que no reaparezca al recargar.
export default function Toast({ kind, text, close }: { kind: 'info' | 'error'; text: string; close: string }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    try {
      const u = new URL(window.location.href);
      if (u.searchParams.has('info') || u.searchParams.has('error')) {
        u.searchParams.delete('info'); u.searchParams.delete('error');
        window.history.replaceState(null, '', u.pathname + u.search + u.hash);
      }
    } catch { /* sin acceso a la dirección */ }
    if (kind !== 'info') return;
    const id = window.setTimeout(() => setOpen(false), 6000);
    return () => window.clearTimeout(id);
  }, [kind]);
  if (!open) return null;
  return (
    <div className={`toast ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span>{text}</span>
      <button type="button" className="toast-x" aria-label={close} onClick={() => setOpen(false)}>×</button>
    </div>
  );
}
