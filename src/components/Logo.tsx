/** Marca de Nido: casa con corazón, la misma que la web informativa. Toma el color del texto. */
export default function Logo({ title }: { title?: string }) {
  return (
    <svg viewBox="0 0 48 48" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 21 24 6l18 15v19a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3z" />
      <path d="M24 35s-8-4.6-8-10a4.2 4.2 0 0 1 8-2 4.2 4.2 0 0 1 8 2c0 5.4-8 10-8 10z" />
    </svg>
  );
}
