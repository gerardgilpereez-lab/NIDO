'use client';

import { useFormStatus } from 'react-dom';

/** Botón de envío que se desactiva mientras el formulario se procesa (evita dobles envíos). */
export default function SubmitButton({ children, className = 'button' }: { children: React.ReactNode; className?: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" className={className} disabled={pending} aria-busy={pending}>{children}</button>;
}
