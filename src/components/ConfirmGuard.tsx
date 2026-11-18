'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Pide confirmación antes de cualquier botón marcado con `data-confirm="texto"` (borrar, cancelar,
 * retirar...). Usa un <dialog> propio en vez de window.confirm(): en algunos navegadores y apps
 * instaladas el diálogo nativo no respondía y el borrado se cancelaba sin avisar.
 */
export default function ConfirmGuard({ okLabel, cancelLabel }: { okLabel: string; cancelLabel: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<HTMLElement | null>(null);
  const approved = useRef<HTMLElement | null>(null);
  const [text, setText] = useState('');

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-confirm]');
      if (!el) return;
      if (approved.current === el) { approved.current = null; return; }
      e.preventDefault();
      e.stopPropagation();
      pending.current = el;
      setText(el.dataset.confirm ?? '');
      dialog.current?.showModal();
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  const confirm = () => {
    const el = pending.current;
    pending.current = null;
    dialog.current?.close();
    if (el) { approved.current = el; el.click(); }
  };

  return (
    <dialog ref={dialog} className="confirm-dialog" aria-labelledby="confirm-dialog-text" onClose={() => { pending.current = null; }}>
      <p id="confirm-dialog-text">{text}</p>
      <div className="confirm-actions">
        <button type="button" className="button secondary" autoFocus onClick={() => dialog.current?.close()}>{cancelLabel}</button>
        <button type="button" className="button danger" onClick={confirm}>{okLabel}</button>
      </div>
    </dialog>
  );
}
