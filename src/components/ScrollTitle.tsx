'use client';

import { useEffect, useState } from 'react';
import { usePathname } from '@/i18n/navigation';

/**
 * Título compacto en la barra superior (como en las apps del móvil): aparece cuando el título
 * grande de la pantalla (el primer <h1> de <main>) sale de la vista al desplazarse.
 */
function Title() {
  const [state, setState] = useState({ text: '', show: false });
  useEffect(() => {
    const h = document.querySelector('main h1');
    if (!h) return;
    const io = new IntersectionObserver(([e]) => {
      setState({ text: (h.textContent ?? '').trim(), show: !e.isIntersecting && e.boundingClientRect.top < 0 });
    });
    io.observe(h);
    return () => io.disconnect();
  }, []);
  return <span className={`bar-title${state.show ? ' on' : ''}`} aria-hidden="true">{state.text}</span>;
}

export default function ScrollTitle() {
  const pathname = usePathname();
  return <Title key={pathname} />;
}
