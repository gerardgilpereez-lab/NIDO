'use client';

/** Alterna entre modo día y modo noche. Sin elección guardada, se sigue el sistema. El texto cambia por CSS. */
export default function ThemeToggle({ night, day }: { night: string; day: string }) {
  function toggle() {
    const root = document.documentElement;
    const t = root.getAttribute('data-theme');
    const isDark = t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    const next = isDark ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('nido-theme', next); } catch { /* sin almacenamiento: vale solo en esta visita */ }
  }
  return (
    <button type="button" className="theme-toggle" onClick={toggle}>
      <span className="to-night">{night}</span><span className="to-day">{day}</span>
    </button>
  );
}
