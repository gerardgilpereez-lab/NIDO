'use client';

import { useEffect, useOptimistic, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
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
type Router = ReturnType<typeof useRouter>;
/** Pone al día la página en segundo plano 3 s después del último cambio (agrupa varios toques). */
function scheduleRefresh(router: Router) {
  if (shopRefresh) clearTimeout(shopRefresh);
  // El cambio ya se ve entero en pantalla (ver CSS de la compra): esto solo pone al día el
  // contador y la caché. Se espera a que dejes de tocar 3 s para no cargar el navegador mientras marcas.
  shopRefresh = setTimeout(() => { shopRefresh = null; router.refresh(); }, 3000);
}
async function postJson(url: string, body: unknown) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(String(r.status));
}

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
      await postJson('/api/shopping/check', { id, checked: next });
    } catch {
      // Reintento por la acción de servidor: renueva la sesión y, si tampoco puede, la página
      // vuelve al estado real y muestra el aviso de error de siempre.
      const fd = new FormData(form);
      fd.set('checked', next ? 'yes' : 'no');
      startTransition(async () => { await fallback(fd); });
      return;
    }
    scheduleRefresh(router);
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

/**
 * Fila para añadir a una lista de la compra. El artículo aparece en el momento (gris hasta que se
 * guarda), el campo se vacía y queda listo para escribir el siguiente sin perder el teclado.
 * `itemsKey` cambia cuando el servidor trae la lista nueva: entonces los ya guardados dejan de
 * mostrarse aquí porque ya salen en la lista de verdad.
 */
type PendingItem = { k: number; name: string; quantity: string; savedAt: string | null };

export function ShopAddForm({ list, itemsKey, labels, fallback, children }: {
  list: string;
  itemsKey: string;
  labels: { item: string; qty: string; add: string; saving: string };
  fallback: Action;
  children: ReactNode;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<PendingItem[]>([]);
  const [, startTransition] = useTransition();
  const nameRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const visible = pending.filter((p) => p.savedAt === null || p.savedAt === itemsKey);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const name = nameRef.current?.value.trim() ?? '';
    const quantity = qtyRef.current?.value.trim() ?? '';
    if (!name) return;
    const k = Date.now() + Math.random();
    setPending((p) => [...p, { k, name, quantity, savedAt: null }]);
    if (nameRef.current) { nameRef.current.value = ''; nameRef.current.focus(); }
    if (qtyRef.current) qtyRef.current.value = '';
    buzz();
    try {
      await postJson('/api/shopping/item', { op: 'add', list, name, quantity: quantity || null });
      // Guardado: se sigue viendo aquí hasta que la lista de verdad (itemsKey) lo incluya.
      setPending((p) => p.map((x) => (x.k === k ? { ...x, savedAt: itemsKey } : x)));
      scheduleRefresh(router);
    } catch {
      setPending((p) => p.filter((x) => x.k !== k));
      const fd = new FormData(form);
      fd.set('name', name);
      fd.set('quantity', quantity);
      startTransition(async () => { await fallback(fd); });
    }
  };

  return (
    <>
      {visible.length > 0 && (
        <ul className="list shop-list shop-pending" aria-live="polite">
          {visible.map((p) => (
            <li key={p.k}>
              <div className="shop-row">
                <span className="shop-tick" aria-hidden="true"><span className="shop-box" /></span>
                <span className="shop-name"><span>{p.name}</span>{p.savedAt === null && <small className="shop-by">{labels.saving}</small>}</span>
                {p.quantity && <span className="qty-pill">{p.quantity}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <form className="inline add-row" onSubmit={submit}>
        {children}<input type="hidden" name="list" value={list} />
        <input ref={nameRef} name="name" placeholder={labels.item} aria-label={labels.item} required maxLength={120} enterKeyHint="send" autoComplete="off" />
        <input ref={qtyRef} name="quantity" placeholder={labels.qty} aria-label={labels.qty} maxLength={40} size={8} autoComplete="off" />
        <button className="button small add-btn" type="submit" aria-label={labels.add}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </button>
      </form>
    </>
  );
}

/** Botón × de un artículo: la fila desaparece al momento y se borra detrás. */
export function ShopDelete({ id, label, fallback, children }: { id: string; label: string; fallback: Action; children: ReactNode }) {
  const router = useRouter();
  const [gone, setGone] = useState(false);
  const [, startTransition] = useTransition();
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setGone(true);
    buzz();
    try {
      await postJson('/api/shopping/item', { op: 'delete', id });
      scheduleRefresh(router);
    } catch {
      setGone(false);
      const fd = new FormData(form);
      startTransition(async () => { await fallback(fd); });
    }
  };
  return (
    <form onSubmit={submit} data-gone={gone ? '' : undefined}>
      {children}
      <button className="icon-btn shop-remove" type="submit" aria-label={label} title={label}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg>
      </button>
    </form>
  );
}

/**
 * Formulario de crear (tarea, evento…). Al pulsar «Crear», la hoja se cierra y el elemento
 * aparece al momento en la lista (`pendingInto`: id de un <ul> vacío que pinta la página) con
 * «Guardando…». Cuando el servidor contesta, la página trae el elemento de verdad y el provisional
 * desaparece solo; si hubo un error, desaparece y sale el aviso de siempre.
 */
export function InstantCreate({ action, pendingInto, titleField = 'title', savingLabel, className, variant = 'row', scrollTo, children }: {
  action: Action;
  pendingInto: string;
  titleField?: string;
  savingLabel: string;
  className?: string;
  /** row: fila de lista (tareas, eventos); bubble: burbuja de chat propia. */
  variant?: 'row' | 'bubble';
  /** id de un elemento al que desplazarse tras añadir (p. ej. el final del chat). */
  scrollTo?: string;
  children: ReactNode;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  // Cada envío conserva un identificador propio: dos títulos iguales no comparten clave de React.
  const seq = useRef(0);
  const [pending, addPending] = useOptimistic<Array<{ k: number; title: string }>, { k: number; title: string }>(
    [], (list, item) => [...list, item],
  );
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    // El contenedor lo pinta el servidor: se busca tras montar (no existe en el render del servidor).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTarget(document.getElementById(pendingInto));
  }, [pendingInto]);
  return (
    <>
      <form
        ref={formRef}
        className={className}
        action={async (fd) => {
          const title = String(fd.get(titleField) ?? '').trim();
          if (title) addPending({ k: ++seq.current, title });
          formRef.current?.closest('details')?.removeAttribute('open');
          if (scrollTo) requestAnimationFrame(() => document.getElementById(scrollTo)?.scrollIntoView({ block: 'end' }));
          buzz();
          await action(fd);
        }}
      >{children}</form>
      {target && pending.length > 0 && createPortal(
        pending.map((p) => (variant === 'bubble' ? (
          <li key={p.k} className="bubble mine pending-bubble" aria-live="polite">
            <p>{p.title}</p>
            <span className="chat-foot">{savingLabel}</span>
          </li>
        ) : (
          <li key={p.k} className="pending-row" aria-live="polite">
            <span className="pending-dot" aria-hidden="true" />
            <span><strong>{p.title}</strong><small>{savingLabel}</small></span>
          </li>
        ))),
        target,
      )}
    </>
  );
}
