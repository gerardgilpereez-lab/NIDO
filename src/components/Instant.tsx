'use client';

import { useOptimistic, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';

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

/**
 * Casilla de un artículo de la compra. Va directa a /api/shopping/check (una sola llamada a la
 * base de datos): sin redirección, sin repintar la página entera y sin aviso «Artículo
 * actualizado». Un segundo después del último toque, la página se refresca en segundo plano
 * para poner al día el contador y el orden. Sin conexión, OfflineShopping intercepta el envío
 * (data-shop-check) antes que React y lo guarda en cola, como siempre.
 */
let shopRefresh: ReturnType<typeof setTimeout> | null = null;

export function InstantShopTick({ id, checked, label, fallback, children }: {
  id: string; checked: boolean; label: string;
  /** Acción de servidor de siempre: se usa si la llamada directa falla (p. ej. sesión caducada, que la acción sí renueva). */
  fallback: Action;
  children: ReactNode;
}) {
  const router = useRouter();
  const [on, setOn] = useState(checked);
  const [, startTransition] = useTransition();
  const toggle = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const next = !on;
    setOn(next);
    buzz();
    try {
      const r = await fetch('/api/shopping/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, checked: next }) });
      if (!r.ok) throw new Error(String(r.status));
    } catch {
      // Reintento por la acción de servidor: renueva la sesión y, si tampoco puede, la página
      // vuelve al estado real y muestra el aviso de error de siempre.
      const fd = new FormData(form);
      fd.set('checked', next ? 'yes' : 'no');
      startTransition(async () => { await fallback(fd); });
      return;
    }
    if (shopRefresh) clearTimeout(shopRefresh);
    shopRefresh = setTimeout(() => { shopRefresh = null; router.refresh(); }, 1200);
  };
  return (
    <form data-shop-check="" onSubmit={toggle}>
      {/* Hogar, id y sección (para la acción de reserva y para OfflineShopping sin conexión). */}
      {children}
      <input type="hidden" name="checked" value={on ? 'no' : 'yes'} />
      <button className="shop-tick" type="submit" role="checkbox" aria-checked={on} aria-label={label}>
        <span className="shop-box" aria-hidden="true">{on ? '✓' : ''}</span>
      </button>
    </form>
  );
}
