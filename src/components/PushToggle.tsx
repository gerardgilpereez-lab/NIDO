'use client';

import { useEffect, useState } from 'react';

type Labels = {
  enable: string; disable: string; on: string; unsupported: string; denied: string; iosHint: string;
  test: string; testOk: string; testNone: string; testFail: string;
  primingTitle: string; primingText: string; primingOk: string; primingCancel: string;
};

function b64ToBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export default function PushToggle({ publicKey, labels }: { publicKey: string; labels: Labels }) {
  const [state, setState] = useState<'loading' | 'unsupported' | 'denied' | 'off' | 'on'>('loading');
  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [priming, setPriming] = useState(false);

  useEffect(() => {
    (async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !publicKey) return setState('unsupported');
      if (Notification.permission === 'denied') return setState('denied');
      // El registro lo hace RegisterServiceWorker en toda la app; aquí solo esperamos a que esté listo.
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setState(sub ? 'on' : 'off');
      // Reenvía la suscripción en silencio: si el servidor la perdió o caducó, así se repara sola.
      if (sub) fetch('/api/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sub.toJSON()) }).catch(() => {});
    })().catch(() => setState('unsupported'));
  }, [publicKey]);

  async function confirmPriming() {
    setPriming(false);
    await enable();
  }

  async function enable() {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return setState(perm === 'denied' ? 'denied' : 'off');
    const reg = await navigator.serviceWorker.ready;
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

  async function sendTest() {
    setTesting(true); setTestMsg(null);
    try {
      const res = await fetch('/api/push/test', { method: 'POST' });
      const j = (await res.json().catch(() => null)) as { sent?: number; failed?: number } | null;
      setTestMsg(!res.ok || !j ? labels.testFail : j.sent ? labels.testOk : j.failed ? labels.testFail : labels.testNone);
    } catch { setTestMsg(labels.testFail); }
    setTesting(false);
  }

  if (state === 'loading') return null;
  if (state === 'unsupported') return <p><small>{labels.unsupported} {labels.iosHint}</small></p>;
  if (state === 'denied') return <p><small>{labels.denied}</small></p>;
  return state === 'on'
    ? (
      <div>
        <p>
          <span className="badge">{labels.on}</span>{' '}
          <button type="button" className="button small" onClick={sendTest} disabled={testing}>{labels.test}</button>{' '}
          <button type="button" className="link" onClick={disable}>{labels.disable}</button>
        </p>
        {testMsg && <p role="status"><small>{testMsg}</small></p>}
      </div>
    )
    : priming ? (
      <div className="priming">
        <strong>{labels.primingTitle}</strong>
        <p><small>{labels.primingText}</small></p>
        <p className="inline">
          <button type="button" className="button small" onClick={confirmPriming}>{labels.primingOk}</button>
          <button type="button" className="link" onClick={() => setPriming(false)}>{labels.primingCancel}</button>
        </p>
      </div>
    ) : <p><button type="button" className="button small" onClick={() => setPriming(true)}>{labels.enable}</button></p>;
}
