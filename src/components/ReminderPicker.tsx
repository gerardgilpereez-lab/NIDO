'use client';

import { useEffect, useId, useRef, useState } from 'react';

type Option = { value: number; label: string };

/**
 * Desplegable compacto para elegir cuándo avisar (se pueden marcar varias opciones).
 * Cerrado ocupa una sola línea con el resumen de lo elegido; envía los mismos campos `name` que antes.
 */
export default function ReminderPicker({
  name, label, options, noneLabel, defaultValues = [],
}: { name: string; label: string; options: Option[]; noneLabel: string; defaultValues?: number[] }) {
  const [selected, setSelected] = useState<number[]>(defaultValues);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key); };
  }, [open]);

  const toggle = (v: number) => setSelected((s) => (s.includes(v) ? s.filter((x) => x !== v) : [...s, v]));
  const chosen = options.filter((o) => selected.includes(o.value));

  return (
    <div className="dropdown" ref={ref}>
      <span className="dropdown-label" id={`${id}-l`}>{label}</span>
      <button type="button" className="dropdown-btn" aria-expanded={open} aria-controls={`${id}-p`} aria-labelledby={`${id}-l ${id}-v`} onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4" /></svg>
        <span className={`val${chosen.length ? '' : ' empty'}`} id={`${id}-v`}>{chosen.length ? chosen.map((o) => o.label).join(' · ') : noneLabel}</span>
        <svg className="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <div className="dropdown-panel" id={`${id}-p`} role="group" aria-labelledby={`${id}-l`} hidden={!open}>
        {options.map((o) => (
          <label key={o.value} className="check">
            <input type="checkbox" name={name} value={o.value} checked={selected.includes(o.value)} onChange={() => toggle(o.value)} />{o.label}
          </label>
        ))}
        <button type="button" className="dropdown-none" disabled={selected.length === 0} onClick={() => { setSelected([]); setOpen(false); }}>{noneLabel}</button>
      </div>
    </div>
  );
}
