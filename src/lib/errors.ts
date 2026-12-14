/** Traduce los errores de las funciones SQL a códigos de interfaz (nunca se muestra el texto crudo). */
export function errorCode(message?: string | null): string {
  const m = message ?? '';
  if (/forbidden/.test(m)) return 'forbidden';
  if (/already linked/.test(m)) return 'already_linked';
  if (/too many attempts/.test(m)) return 'too_many_attempts';
  if (/invalid code/.test(m)) return 'invalid_invitation';
  if (/invalid invitation/.test(m)) return 'invalid_invitation';
  if (/already member/.test(m)) return 'already_member';
  if (/expiry/.test(m)) return 'expiry_required';
  if (/not delegable|not allowed/.test(m)) return 'not_allowed';
  if (/rate limit/.test(m)) return 'rate_limit';
  if (/duplicate name/.test(m)) return 'duplicate_household';
  if (/duplicate category/.test(m)) return 'duplicate_category';
  if (/not due yet/.test(m)) return 'not_due';
  if (/quota exceeded/.test(m)) return 'quota';
  if (/invalid file/.test(m)) return 'invalid_file';
  if (/invalid/.test(m)) return 'invalid';
  return 'generic';
}
