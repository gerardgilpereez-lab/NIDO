'use client';

import { useState } from 'react';

const PRESETS = ['08:00', '14:00', '21:00'];
const MAX = 8;

/** Horas de toma: atajos de un toque y un selector de hora para añadir cualquier otra. Envía "08:00, 20:00" como antes. */
export default function TimesPicker({ name, label, addLabel }: { name: string; label: string; addLabel: string }) {
  const [list, setList] = useState<string[]>([]);
  const [custom, setCustom] = useState('');
  const toggle = (time: string) => setList((l) => (l.includes(time) ? l.filter((x) => x !== time) : l.length < MAX ? [...l, time].sort() : l));
  const add = () => {
    if (/^\d{2}:\d{2}$/.test(custom) && !list.includes(custom) && list.length < MAX) setList((l) => [...l, custom].sort());
    setCustom('');
  };
  const shown = [...new Set([...PRESETS, ...list])].sort();
  return (
    <fieldset className="quickdate">
      <legend>{label}</legend>
      <div className="chips-row">
        {shown.map((p) => (
          <button key={p} type="button" className="chip" aria-pressed={list.includes(p)} onClick={() => toggle(p)}>{p}</button>
        ))}
        <span className="time-add">
          <input type="time" aria-label={addLabel} value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
          <button type="button" className="chip" disabled={!custom || list.length >= MAX} onClick={add}>+ {addLabel}</button>
        </span>
      </div>
      <input type="hidden" name={name} value={list.join(', ')} />
    </fieldset>
  );
}
