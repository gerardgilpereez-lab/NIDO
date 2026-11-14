'use client';

import { useState } from 'react';

// Contraseña con botón de mostrar: evita tener que escribirla dos veces.
// `mirror` envía el mismo valor como password2 para la comprobación del servidor.
export default function PasswordField({ label, show, hide, mirror = false }: { label: string; show: string; hide: string; mirror?: boolean }) {
  const [value, setValue] = useState('');
  const [visible, setVisible] = useState(false);
  return (
    <div className="pwfield">
      <label htmlFor="pw-main">{label}</label>
      <div className="pwrow">
        <input id="pw-main" name="password" type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={10} maxLength={72} value={value} onChange={(e) => setValue(e.target.value)} aria-describedby="pw-hint" />
        <button type="button" className="pwtoggle" aria-pressed={visible} onClick={() => setVisible((v) => !v)}>{visible ? hide : show}</button>
      </div>
      {mirror && <input type="hidden" name="password2" value={value} />}
    </div>
  );
}
