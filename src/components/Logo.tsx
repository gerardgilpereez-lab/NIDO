/** Marca de Nido: casa de trazo limpio con un corazón dentro, símbolo de hogar compartido. */
export default function Logo({ title }: { title?: string }) {
  return (
    <svg viewBox="0 0 64 64" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 30 32 13l20 17" stroke="currentColor" strokeWidth="4.5" />
      <path d="M18 27v22h28V27" stroke="currentColor" strokeWidth="4.5" />
      <path d="M32 42s-7.2-4.7-7.2-9.4a4.1 4.1 0 0 1 7.2-2.6 4.1 4.1 0 0 1 7.2 2.6C39.2 37.3 32 42 32 42Z" stroke="#79a9cc" strokeWidth="3.2" />
    </svg>
  );
}
