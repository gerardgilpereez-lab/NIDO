'use client';

import { useEffect, useRef } from 'react';

/** Al elegir un archivo, rellena el título con su nombre (sin extensión) si el título sigue vacío. */
export default function DocTitleFill() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest('form');
    const file = form?.querySelector<HTMLInputElement>('input[type="file"]');
    const title = form?.querySelector<HTMLInputElement>('input[name="title"]');
    if (!file || !title) return;
    const onChange = () => {
      const name = file.files?.[0]?.name;
      if (name && !title.value) title.value = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 120);
    };
    file.addEventListener('change', onChange);
    return () => file.removeEventListener('change', onChange);
  }, []);
  return <span ref={ref} hidden />;
}
