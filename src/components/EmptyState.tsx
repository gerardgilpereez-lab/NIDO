import type { ReactNode } from 'react';

type Kind = 'shopping' | 'tasks' | 'health' | 'chat' | 'calendar' | 'nest';

/** Ilustraciones sencillas, en el color de la marca, para los estados vacíos. */
const art: Record<Kind, ReactNode> = {
  shopping: <><path d="M6 7h2l3 12h10l3-9H9" /><circle cx="11" cy="22" r="1.6" /><circle cx="20" cy="22" r="1.6" /></>,
  tasks: <><rect x="6" y="5" width="20" height="22" rx="5" /><path d="m11 16 3 3 6-7" /></>,
  health: <><path d="M16 26s-9-5.6-9-12.3A5.3 5.3 0 0 1 16 9.4a5.3 5.3 0 0 1 9 4.3C25 20.4 16 26 16 26Z" /><path d="M16 14v7M12.5 17.5h7" /></>,
  chat: <><path d="M6 7h20v14H14l-8 5z" /><path d="M11 13h10M11 17h6" /></>,
  calendar: <><rect x="5" y="7" width="22" height="20" rx="5" /><path d="M10 4v6M22 4v6M5 13h22" /><path d="M11 18h3M18 18h3" /></>,
  nest: <><path d="m8 15 8-7 8 7" /><path d="M10 14v11h12V14" /><path d="M8 22c3 4 6 6 8 6s5-2 8-6" /></>,
};

/**
 * Pantalla vacía: ilustración, una frase útil y, si procede, un único botón para empezar.
 */
export default function EmptyState({ text, kind = 'nest', children }: { text: string; kind?: Kind; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-art" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{art[kind]}</svg>
      </span>
      <p>{text}</p>
      {children}
    </div>
  );
}
