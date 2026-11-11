'use client';

import { useState, useSyncExternalStore } from 'react';

export type QuickLabels = Record<'today' | 'tomorrow' | 'yesterday' | 'weekend' | 'nextWeek' | 'inMonth' | 'inSixMonths' | 'inYear' | 'clear' | 'time', string>;

const pad = (n: number) => String(n).padStart(2, '0');
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return keyOf(d); };
const inMonths = (n: number) => { const d = new Date(); d.setMonth(d.getMonth() + n); return keyOf(d); };
const nextSaturday = () => inDays((6 - new Date().getDay() + 7) % 7);

/**
 * Fecha (y hora opcional) con atajos de un toque. Envía un único valor con el mismo formato
 * que los campos nativos (`YYYY-MM-DD` o `YYYY-MM-DDTHH:mm`), así que el servidor no cambia.
 */
export default function QuickDate({
  name, label, labels, mode = 'date', direction = 'future', defaultValue = '', defaultTime = '09:00', required = false, max,
}: {
  name: string; label: string; labels: QuickLabels; mode?: 'date' | 'datetime'; direction?: 'future' | 'past' | 'expiry';
  defaultValue?: string; defaultTime?: string; required?: boolean; max?: string;
}) {
  const [date, setDate] = useState(defaultValue.slice(0, 10));
  const [time, setTime] = useState(mode === 'datetime' && defaultValue.length >= 16 ? defaultValue.slice(11, 16) : defaultTime);
  // false en el servidor y true en el navegador: evita diferencias de fecha entre ambos al pintar los botones.
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);

  const chips: Array<[string, string]> = direction === 'past'
    ? [[labels.today, inDays(0)], [labels.yesterday, inDays(-1)]]
    : direction === 'expiry'
    ? [[labels.nextWeek, inDays(7)], [labels.inMonth, inMonths(1)], [labels.inSixMonths, inMonths(6)], [labels.inYear, inMonths(12)]]
    : [[labels.today, inDays(0)], [labels.tomorrow, inDays(1)], [labels.weekend, nextSaturday()], [labels.nextWeek, inDays(7)]];
  const value = date ? (mode === 'datetime' ? `${date}T${time || defaultTime}` : date) : '';

  return (
    <fieldset className="quickdate">
      <legend>{label}</legend>
      <div className="chips-row">
        {chips.map(([text, d]) => (
          <button key={text} type="button" className="chip" aria-pressed={mounted && date === d} onClick={() => setDate(d)}>{text}</button>
        ))}
        {!required && date && <button type="button" className="chip clear" onClick={() => setDate('')}>{labels.clear}</button>}
      </div>
      <div className={mode === 'datetime' ? 'dt-row' : undefined}>
        <input type="date" aria-label={label} value={date} max={max} required={required} onChange={(e) => setDate(e.target.value)} />
        {mode === 'datetime' && (
          <input type="time" aria-label={labels.time} value={time} onChange={(e) => setTime(e.target.value)} />
        )}
      </div>
      <input type="hidden" name={name} value={value} />
    </fieldset>
  );
}
