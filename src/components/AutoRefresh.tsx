'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Recarga los datos de la página cada pocos segundos mientras la pestaña está visible (sin websockets, coste cero). */
export default function AutoRefresh({ seconds = 8 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') router.refresh(); };
    const id = setInterval(tick, seconds * 1000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [router, seconds]);
  return null;
}
