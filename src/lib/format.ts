/**
 * Formateadores de fecha centralizados. Las fechas con hora deben formatearse
 * siempre con la zona horaria del hogar (no con la del servidor, que en
 * producción es UTC).
 */
export function dateTimeFormat(locale: string, timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });
}

/** Solo fecha, en la zona horaria indicada. */
export function dateFormat(locale: string, timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone });
}

/** Fecha de calendario sin hora (por ejemplo, una fecha de nacimiento). */
export function calendarDateFormat(locale: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
}
