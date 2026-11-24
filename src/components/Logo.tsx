/** Marca de Nido: una «n» que abraza un nido, con el terracota como detalle cálido. */
export default function Logo({ title }: { title?: string }) {
  return (
    <svg viewBox="0 0 64 64" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false">
      <path d="M18 46V29a14 14 0 0 1 28 0v17" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
      <path d="M18 46c4.5-6.5 8.5-9.5 14-9.5s9.5 3 14 9.5" fill="none" stroke="#c9794f" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}
