'use client';

import { useState } from 'react';

const PRESETS = ['08:00', '14:00', '21:00'];

/** Horas de toma: atajos de un toque y, si hace falta, escritura libre separada por comas (08:00, 20:00). */
export default function TimesPicker({ name, label, maxLength = 80 }: { name: string; label: string; maxLength?: number }) {
  const [text, setText] = useState('');
  const list = text.split(',').map((s) => s.trim()).filter(Boolean);
  const toggle = (time: string) => {
    const next = list.includes(time) ? list.filter((x) => x !== time) : [...list, time].sort();
    setText(next.join(', '));
  };
  return (
    <fieldset className="quickdate">
      <legend>{label}</legend>
      <div className="chips-row">
        {PRESETS.map((p) => (
          <button key={p} type="button" className="chip" aria-pressed={list.includes(p)} onClick={() => toggle(p)}>{p}</button>
        ))}
      </div>
      <input name={name} aria-label={label} value={text} onChange={(e) => setText(e.target.value)} maxLength={maxLength} placeholder="08:00, 20:00" />
    </fieldset>
  );
}
