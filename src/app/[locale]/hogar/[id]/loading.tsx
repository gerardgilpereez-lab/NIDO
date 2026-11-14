/** Esqueleto instantáneo mientras se carga una sección del hogar: la navegación responde al tocar. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <section className="card skeleton" aria-hidden="true">
        <span className="sk sk-title" /><span className="sk sk-line" /><span className="sk sk-line short" />
      </section>
      <section className="card skeleton" aria-hidden="true">
        <span className="sk sk-line" /><span className="sk sk-line" /><span className="sk sk-line short" />
      </section>
    </div>
  );
}
