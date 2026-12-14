/** Cursor de fecha (`?antes=...`) repetido en la URL para «cargar más» sin recargar la página. */
export function cursorList(value: string | string[] | undefined): string[] {
  const values = Array.isArray(value) ? value : value ? [value] : [];
  return [...new Set(values.filter((v) => typeof v === 'string' && v.length > 0))];
}

/** Cursor ISO válido (se descarta cualquier valor manipulado). */
export function isIsoCursor(value: string): boolean {
  return !Number.isNaN(Date.parse(value));
}

/** Quita duplicados conservando el orden (las páginas por cursor pueden solaparse en el borde). */
export function uniqueBy<T>(rows: T[], key: (row: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const k = key(row);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
