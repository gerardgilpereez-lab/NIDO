'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { keepInQueue, parseQueue, type Queued } from '@/lib/offline-queue';

type Labels = { offline: string; pending: string; syncing: string };
const KEY = 'nido-shop-queue';

function read(): Queued[] { return parseQueue(localStorage.getItem(KEY)); }
function write(q: Queued[]) {
  try { localStorage.setItem(KEY, JSON.stringify(q)); } catch { /* sin almacenamiento */ }
}

/** Sin conexión permite marcar artículos en el móvil y los sincroniza al volver. */
export default function OfflineShopping({ labels }: { labels: Labels }) {
  const online = useSyncExternalStore(
    (cb) => { window.addEventListener('online', cb); window.addEventListener('offline', cb); return () => { window.removeEventListener('online', cb); window.removeEventListener('offline', cb); }; },
    () => navigator.onLine,
    () => true,
  );
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    const sync = async () => {
      const q = read();
      if (q.length === 0) return;
      setSyncing(true);
      const left: Queued[] = [];
      for (const item of q) {
        try {
          const r = await fetch('/api/shopping/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(item) });
          if (keepInQueue(r.status, r.ok)) left.push(item); // 401 (sesión caducada) y 5xx se conservan para reintentar
        } catch { left.push(item); }
      }
      write(left); setPending(left.length); setSyncing(false);
      if (left.length === 0) location.reload();
    };
    const goOnline = () => { void sync(); };
    const start = setTimeout(() => { setPending(read().length); if (navigator.onLine) void sync(); }, 0);
    window.addEventListener('online', goOnline);

    const onSubmit = (e: Event) => {
      const form = e.target as HTMLFormElement;
      if (navigator.onLine || !form.matches?.('form[data-shop-check]')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const fd = new FormData(form);
      const id = String(fd.get('id') ?? ''); const checked = fd.get('checked') === 'yes';
      const q = read().filter((x) => x.id !== id); q.push({ id, checked }); write(q); setPending(q.length);
      const li = form.closest('li'); const btn = form.querySelector('button');
      li?.classList.toggle('done', checked);
      li?.querySelector('.shop-name > span:first-child')?.classList.toggle('struck', checked);
      btn?.setAttribute('aria-checked', String(checked));
      const box = form.querySelector('.shop-box');
      if (box) box.textContent = checked ? '✓' : '';
      const hidden = form.querySelector('input[name="checked"]') as HTMLInputElement | null;
      if (hidden) hidden.value = checked ? 'no' : 'yes';
    };
    document.addEventListener('submit', onSubmit, true);
    return () => {
      clearTimeout(start); window.removeEventListener('online', goOnline);
      document.removeEventListener('submit', onSubmit, true);
    };
  }, []);

  if (online && pending === 0 && !syncing) return null;
  return (
    <p role="status" className="info">
      {!online ? labels.offline : syncing ? labels.syncing : ''}
      {pending > 0 ? ` ${labels.pending.replace('{n}', String(pending))}` : ''}
    </p>
  );
}
