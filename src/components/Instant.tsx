'use client';

import { useOptimistic, type ReactNode } from 'react';

/**
 * Respuesta instantánea al tocar. El cambio se ve en el momento (useOptimistic) y la acción del
 * servidor se ejecuta detrás. Cuando el servidor responde, la página trae el estado real: si la
 * acción falló, el cambio se deshace solo y aparece el aviso de error de siempre.
 */
type Action = (fd: FormData) => Promise<unknown>;
const TICK = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 12.5 3.2 3.2L17 9" /></svg>;

function buzz() {
  try { navigator.vibrate?.(12); } catch { /* sin vibración */ }
}

/** Círculo de «hecha» de una tarea. Los campos ocultos (hogar, id…) llegan como children. */
export function InstantTick({ action, label, children }: { action: Action; label: string; children: ReactNode }) {
  const [done, setDone] = useOptimistic(false);
  return (
    <form className="tick-form" action={async (fd) => { setDone(true); buzz(); fd.set('status', 'done'); await action(fd); }}>
      {children}
      <button className={`tick${done ? ' on' : ''}`} type="submit" aria-label={label} aria-pressed={done} disabled={done}>{TICK}</button>
    </form>
  );
}

/**
 * Uno o varios botones excluyentes (p. ej. «Dada» / «Omitida»). Al tocar uno, los botones se
 * sustituyen por una etiqueta con lo elegido.
 */
export function InstantChoice({ action, name, choices, children }: {
  action: Action;
  name: string;
  choices: Array<{ value: string; label: string; done: string; className?: string }>;
  children: ReactNode;
}) {
  const [picked, setPicked] = useOptimistic<string | null>(null);
  const chosen = choices.find((c) => c.value === picked);
  return (
    <form className="inline instant-choice">
      {children}
      {chosen ? (
        <span className="badge instant-done" role="status">✓ {chosen.done}</span>
      ) : choices.map((c) => (
        <button
          key={c.value}
          className={c.className ?? 'button small'}
          type="submit"
          formAction={async (fd) => { setPicked(c.value); buzz(); fd.set(name, c.value); await action(fd); }}
        >{c.label}</button>
      ))}
    </form>
  );
}

/** Casilla de un artículo de la compra. Mantiene data-shop-check para la compra sin conexión. */
export function InstantShopTick({ action, checked, label, children }: { action: Action; checked: boolean; label: string; children: ReactNode }) {
  const [on, setOn] = useOptimistic(checked);
  return (
    <form data-shop-check="" action={async (fd) => { setOn(!on); buzz(); fd.set('checked', on ? 'no' : 'yes'); await action(fd); }}>
      {children}
      {/* Lo lee OfflineShopping cuando no hay conexión. */}
      <input type="hidden" name="checked" value={on ? 'no' : 'yes'} />
      <button className="shop-tick" type="submit" role="checkbox" aria-checked={on} aria-label={label}>
        <span className="shop-box" aria-hidden="true">{on ? '✓' : ''}</span>
      </button>
    </form>
  );
}
