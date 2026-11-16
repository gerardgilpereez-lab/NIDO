'use client';

import { useRef, type ReactNode } from 'react';
import { useRouter } from '@/i18n/navigation';

// Deslizar a izquierda/derecha cambia de periodo. Solo con gestos claramente horizontales,
// para no estorbar al scroll vertical; las flechas de siempre siguen ahí.
export default function SwipeNav({ prev, next, className, children }: { prev: string; next: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <section
      className={className}
      onTouchStart={(e) => { const t = e.touches[0]; start.current = { x: t.clientX, y: t.clientY }; }}
      onTouchEnd={(e) => {
        const s = start.current; start.current = null;
        if (!s) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - s.x; const dy = t.clientY - s.y;
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2) router.push(dx < 0 ? next : prev);
      }}
    >
      {children}
    </section>
  );
}
