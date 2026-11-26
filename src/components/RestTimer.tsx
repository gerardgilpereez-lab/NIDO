'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Cuenta atrás de descanso entre series. Guarda la hora de fin (no un contador), así sigue
 * siendo exacta aunque el móvil bloquee la pantalla. Al terminar vibra si el aparato puede.
 * El lector de pantalla oye el inicio y el final, no cada segundo.
 */
export default function RestTimer({ options, labels }: {
  options: readonly number[];
  labels: { title: string; stop: string; finished: string; started: string; seconds: string };
}) {
  const [run, setRun] = useState<number | null>(null); // segundos del descanso en marcha
  const [left, setLeft] = useState(0);
  const [said, setSaid] = useState('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const clear = () => { if (timer.current) clearInterval(timer.current); timer.current = null; };
  useEffect(() => clear, []);
  useEffect(() => {
    if (run === null) return;
    const end = Date.now() + run * 1000;
    const tick = () => {
      const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) {
        clear();
        setRun(null);
        setSaid(labels.finished);
        try { navigator.vibrate?.([200, 100, 200]); } catch { /* sin vibración */ }
      }
    };
    tick();
    timer.current = setInterval(tick, 250);
    return clear;
  }, [run, labels.finished]);

  const start = (s: number) => { setSaid(labels.started.replace('{n}', String(s))); setLeft(s); setRun(s); };
  const stop = () => { clear(); setRun(null); setSaid(''); };
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

  return (
    <div className={`gym-timer${run !== null ? ' running' : ''}`}>
      <p className="sr-only" aria-live="polite">{said}</p>
      {run !== null ? (
        <>
          <span className="gym-clock" role="timer" aria-label={labels.title}>{mmss}</span>
          <button type="button" className="button small ghost" onClick={stop}>{labels.stop}</button>
        </>
      ) : (
        <>
          <span className="gym-timer-title">{said === labels.finished ? <strong>{labels.finished}</strong> : labels.title}</span>
          <span className="gym-timer-opts">
            {options.map((s) => (
              <button key={s} type="button" className="chip" onClick={() => start(s)}>
                {s % 60 === 0 ? `${s / 60}:00` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}
                <span className="sr-only"> {labels.seconds.replace('{n}', String(s))}</span>
              </button>
            ))}
          </span>
        </>
      )}
    </div>
  );
}
