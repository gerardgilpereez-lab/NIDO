/** Marca de Nido: nido tejado con tejadillo y los puntos de la familia, tal como en la identidad. */
export default function Logo({ title }: { title?: string }) {
  return (
    <svg viewBox="0 0 64 64" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false" fill="none">
      <g stroke="var(--logo-orange, #c2762f)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 30 32 17l14 13" />
        <path d="M43 15.5v8" />
        <path d="M14 34c2 14 9 20 18 20s16-6 18-20" />
        <path d="M18 31c4 10 9 15 14 15s10-5 14-15" />
        <path d="M14 40c8 5 28 5 36 0" />
        <path d="M20 30c6 6 18 6 24 0" />
      </g>
      <g fill="var(--logo-teal, #1d6b78)">
        <circle cx="32" cy="26" r="2.5" />
        <circle cx="25" cy="32" r="2.5" />
        <circle cx="39" cy="33" r="2.5" />
        <circle cx="32" cy="36" r="2.5" />
      </g>
      <g fill="var(--logo-orange, #c2762f)">
        <circle cx="14" cy="34" r="2.6" />
        <circle cx="50" cy="34" r="2.6" />
        <circle cx="20" cy="48" r="2.6" />
        <circle cx="44" cy="48" r="2.6" />
        <circle cx="32" cy="54" r="2.6" />
      </g>
    </svg>
  );
}
