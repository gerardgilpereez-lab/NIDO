'use client';

import { useEffect, useState } from 'react';

type Labels = { enable: string; disable: string; on: string; unsupported: string; denied: string; iosHint: string };

function b64ToBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export default function PushToggle({ publicKey, labels }: { publicKey: string; labels: Labels }) {
  const [state, setState] = useState<'loading' | 'unsupported' | 'denied' | 'off' | 'on'>('loading');

  useEffect(() => {
    (async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !publicKey) return setState('unsupported');
      if (Notification.permission === 'denied') return setState('denied');
      const reg = await navigator.serviceWorker.register('/sw.js');
      const sub = await reg.pushManager.getSubscription();
      setState(sub ? 'on' : 'off');
    })().catch(() => setState('unsupported'));
  }, [publicKey]);

  async function enable() {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return setState(perm === 'denied' ? 'denied' : 'off');
    const reg = await navigator.serviceWorker.register('/sw.js');
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
    const res = await fetch('/api/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
    if (res.ok) setState('on'); else { await sub.unsubscribe(); setState('off'); }
  }

  async function disable() {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await fetch('/api/push/subscribe', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe();
    }
    setState('off');
  }

  if (state === 'loading') return null;
  if (state === 'unsupported') return <p><small>{labels.unsupported} {labels.iosHint}</small></p>;
  if (state === 'denied') return <p><small>{labels.denied}</small></p>;
  return state === 'on'
    ? <p><span className="badge">{labels.on}</span> <button type="button" className="button small" onClick={disable}>{labels.disable}</button></p>
    : <p><button type="button" className="button small" onClick={enable}>{labels.enable}</button></p>;
}
