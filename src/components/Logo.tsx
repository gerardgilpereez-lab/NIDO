/** Marca de Nido: un huevo (yema) en un nido de dos ramas. */
export default function Logo({ title }: { title?: string }) {
  return (
    <svg viewBox="0 0 48 48" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false">
      <ellipse cx="24" cy="18" rx="8" ry="10" fill="#f2b632" />
      <path d="M5 24c3 14 11 19 19 19s16-5 19-19" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <path d="M11 27c3 8 7 11 13 11s10-3 13-11" fill="none" stroke="#a9c9ee" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}
