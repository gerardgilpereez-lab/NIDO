'use client';

import { useState } from 'react';

/** Copia un texto al portapapeles y avisa un momento. */
export default function CopyButton({ value, label, doneLabel, className = 'button small' }: { value: string; label: string; doneLabel: string; className?: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(value); } catch {
      const el = document.createElement('textarea'); el.value = value; document.body.appendChild(el); el.select();
      try { document.execCommand('copy'); } catch { /* sin portapapeles */ }
      el.remove();
    }
    setDone(true); setTimeout(() => setDone(false), 2000);
  }
  return <button type="button" className={className} onClick={copy}>{done ? doneLabel : label}</button>;
}
