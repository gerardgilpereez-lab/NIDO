import type { ReactNode } from 'react';

// Pantalla vacía: una frase útil y, si procede, el botón del siguiente paso.
export default function EmptyState({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p>{text}</p>
      {children}
    </div>
  );
}
