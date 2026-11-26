'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Chat casi en tiempo real sin coste: cada 3 s (solo con la pantalla visible) pregunta por la firma
 * del último mensaje, una consulta mínima. Solo si ha cambiado vuelve a pintar el chat. Antes se
 * repintaba el chat entero cada 8 s, hubiera o no mensajes nuevos.
 */
export default function ChatLive({ household, sig, seconds = 3 }: { household: string; sig: string; seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    let busy = false;
    const tick = async () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const r = await fetch(`/api/chat/latest?household=${household}`, { cache: 'no-store' });
        const { sig: now } = (await r.json()) as { sig: string | null };
        if (r.ok && now !== null && now !== sig) router.refresh();
      } catch { /* sin conexión: se reintenta en el siguiente ciclo */ }
      busy = false;
    };
    const id = setInterval(tick, seconds * 1000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [household, sig, seconds, router]);
  return null;
}
