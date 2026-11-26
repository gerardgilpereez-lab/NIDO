'use client';

import { useEffect, useState } from 'react';

type Row = { key: string; name: string; dose: string; muscle: string; cue: string };

/**
 * Lista de ejercicios que se pueden marcar como hechos. Se recuerda solo en este dispositivo
 * (localStorage, por fecha), así que no guarda nada en el servidor ni lo ve el resto del hogar.
 */
export default function TrainingChecklist({ rows, storageKey, labels }: {
  rows: Row[];
  storageKey: string;
  labels: { progress: string; done: string; how: string; reset: string };
}) {
  const [done, setDone] = useState<string[]>([]);
  useEffect(() => {
    let saved: string[] = [];
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      if (Array.isArray(raw)) saved = raw.filter((k): k is string => typeof k === 'string');
    } catch { /* sin almacenamiento: empieza vacío */ }
    // Se lee una sola vez tras hidratar: el servidor no conoce lo que hay en este dispositivo.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDone(saved);
  }, [storageKey]);
  const save = (next: string[]) => {
    setDone(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* modo privado */ }
  };
  const toggle = (k: string) => save(done.includes(k) ? done.filter((x) => x !== k) : [...done, k]);
  const count = rows.filter((r) => done.includes(r.key)).length;
  const complete = count === rows.length;

  return (
    <>
      <div className="gym-progress">
        <progress max={rows.length} value={count} aria-hidden="true" />
        <p aria-live="polite">{complete ? <strong>{labels.done}</strong> : labels.progress.replace('{n}', String(count)).replace('{total}', String(rows.length))}</p>
      </div>
      <ol className="gym-list">
        {rows.map((r, i) => {
          const on = done.includes(r.key);
          return (
            <li key={r.key} className={on ? 'on' : undefined}>
              <label className="gym-row">
                <input type="checkbox" checked={on} onChange={() => toggle(r.key)} />
                <span className="gym-num" aria-hidden="true">{i + 1}</span>
                <span className="gym-name"><strong>{r.name}</strong><small>{r.muscle}</small></span>
                <span className="gym-dose">{r.dose}</span>
              </label>
              <details className="gym-how">
                <summary>{labels.how}</summary>
                <p>{r.cue}</p>
              </details>
            </li>
          );
        })}
      </ol>
      {count > 0 && <button type="button" className="button small ghost" onClick={() => save([])}>{labels.reset}</button>}
    </>
  );
}
