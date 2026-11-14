'use client';

import { useSyncExternalStore } from 'react';
import CopyButton from './CopyButton';

type Labels = { whatsapp: string; share: string; copy: string; copied: string };

/** Compartir una invitación con un toque: WhatsApp, hoja de compartir del móvil o copiar el enlace. */
export default function ShareInvite({ url, message, labels }: { url: string; message: string; labels: Labels }) {
  const canShare = useSyncExternalStore(() => () => {}, () => typeof navigator.share === 'function', () => false);
  const text = `${message} ${url}`;
  return (
    <p className="inline quick">
      <a className="button small" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">{labels.whatsapp}</a>
      {canShare && <button type="button" className="button small" onClick={() => navigator.share({ text: message, url }).catch(() => {})}>{labels.share}</button>}
      <CopyButton value={url} label={labels.copy} doneLabel={labels.copied} />
    </p>
  );
}
