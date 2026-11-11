/** Traduce los errores de las funciones SQL a códigos de interfaz (nunca se muestra el texto crudo). */
export function errorCode(message?: string | null): string {
  const m = message ?? '';
  if (/forbidden/.test(m)) return 'forbidden';
  if (/already linked/.test(m)) return 'already_linked';
  if (/invalid code/.test(m)) return 'invalid_invitation';
  if (/invalid invitation/.test(m)) return 'invalid_invitation';
  if (/already member/.test(m)) return 'already_member';
  if (/expiry/.test(m)) return 'expiry_required';
  if (/not delegable|not allowed/.test(m)) return 'not_allowed';
  if (/rate limit/.test(m)) return 'rate_limit';
  if (/invalid file/.test(m)) return 'invalid_file';
  if (/invalid/.test(m)) return 'invalid';
  return 'generic';
}
